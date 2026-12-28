'use strict';
{
const $ = id => document.getElementById(id);
const LIB = ['./lib/mediabunny.min.mjs', 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.7/dist/bundles/mediabunny.min.mjs', 'https://unpkg.com/mediabunny@1.66.7/dist/bundles/mediabunny.min.mjs'];
const video = $('video'), over = $('over'), live = $('live'), octx = over.getContext('2d');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clock = t => { t = Math.max(0, t); const s = Math.floor(t * 10 + 1e-6) / 10; return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0'); };

/* ---------- The project ----------
   proj.items holds every object; doc is the selected one. kind = text | pixelate | blur | block.
   x, y are the object's middle as a share of the picture (0 to 1), so they work at any size.
   pts is its path: {t, x, y, s}. dense = one point per frame (followed or dragged);
   otherwise pts are the few hand-set points and the movement between them is filled in.
   seen is where the followed thing was: {t, x, y, s}. box is the orange tracking frame;
   for covers (everything but text) box.w and box.h are also the size of the cover itself. */
const FONTS = [['Clean', 'Onest', 700], ['Heavy', 'Rubik', 800], ['Tall', 'Anton', 400], ['Comic', 'Bangers', 400], ['Handwritten', 'Caveat', 700], ['Classic', 'Lora', 700]];
const LOOKS = [['#ffffff', 'box', '#10142b'], ['#10142b', 'box', '#ffffff'], ['#ffffff', 'edge', '#000000'], ['#ffe14a', 'edge', '#000000'], ['#220f00', 'box', '#ff7d1f'], ['#ffffff', 'box', '#d3202f']];
const NAMES = { text: 'Text', pixelate: 'Pixelate', blur: 'Blur', block: 'Block' };
const fresh = (kind, to) => ({ kind, text: 'Your text', font: 0, size: 0.09, color: '#ffffff', behind: 'box', back: '#10142b', level: 7, shape: 'oval', fill: '#000000',
  x: 0.5, y: kind === 'text' ? 0.3 : 0.5, from: 0, to, mode: 'follow', pts: [], dense: true, seen: [], box: { x: 0.5, y: kind === 'text' ? 0.55 : 0.5, w: 0.16, h: 0.16 },
  grow: kind !== 'text', aim: kind !== 'text', lost: null, halt: false, still: false, rot: 0, smooth: 0.25, speed: 0.5 });
let proj = { items: [], sel: -1 }, doc = fresh('none', 1), past = [], future = [], lastKey = '', lastAt = 0;
const cover = (d = doc) => d.kind !== 'text' && d.kind !== 'none';
function pick(i) { tool = pen = null; proj.sel = clamp(i, -1, proj.items.length - 1); doc = proj.items[proj.sel] || fresh('none', dur); fixing = false; if (phase === 'armed') phase = 'idle'; }
function restore(json) {
  const p = JSON.parse(json);
  proj = p.items ? p : { items: [{ ...fresh('text', dur), aim: true, ...p }], sel: 0 }; // projects from before there were several objects
  proj.items.forEach((d, i) => { d.aim ??= true; d.n ??= i + 1; d.rot ??= 0; });
  pick(proj.sel);
}
const title = d => (d.kind === 'text' ? d.text.trim().replace(/\s+/g, ' ') || 'Text' : `${NAMES[d.kind]} ${d.n}`);
const status = d => (d.lost != null ? (d.halt ? 'Stopped at ' : 'Lost at ') + clock(d.lost) : d.seen.length ? 'Tracked' : d.pts.length > 1 ? (d.dense ? 'Moved by hand' : d.pts.length + ' points') : d.mode === 'follow' && (cover(d) || d.aim) ? 'Not tracked yet' : 'Stays still');

let fileName = '';
let W = 16, H = 9, dur = 1, fps = 30, T = 0;      // T = time of the frame on screen
let file = null, isSample = false, media = null;  // media = {MB, input, track} once the file is opened for frame reading
let phase = 'idle';                               // idle | armed | recording | following
let tool = null, pen = null; // tool = the kind being placed; pen = the click or box being drawn on the video
let fixing = false, job = null, progress = 0, ready = false, loadId = 0;

const snap = () => JSON.stringify(proj);
function commit(key = '') { // call before a change; quick repeats of the same change count as one
  const now = Date.now();
  if (key && key === lastKey && now - lastAt < 1200) { lastAt = now; return; }
  lastKey = key; lastAt = now;
  past.push(snap()); if (past.length > 60) past.shift();
  future = [];
}
function travel(a, b) {
  if (phase === 'armed') phase = 'idle';
  if (!a.length || phase !== 'idle' || hold) return;
  b.push(snap()); restore(a.pop()); lastKey = '';
  touched(); ui();
}

/* ---------- Where is an object at time t? ---------- */
let smoothed = new WeakMap();
function touched() { smoothed.delete(doc); saveSoon(); }
function smoothPath(d = doc) {
  const kept = smoothed.get(d); if (kept) return kept;
  const done = v => { smoothed.set(d, v); return v; };
  const p = d.pts, sig = d.smooth * d.smooth * 0.6;
  if (!d.dense || sig < 0.004 || p.length < 3) return done(p);
  const t0 = p[0].t, t1 = p[p.length - 1].t;
  return done(p.map((q, i) => {
    const r = Math.min(sig * 2.5, q.t - t0, t1 - q.t); // even on both sides, so the ends stay put
    let x = 0, y = 0, s = 0, w = 0;
    const add = o => { const g = Math.exp(-((o.t - q.t) ** 2) / (2 * sig * sig)); x += o.x * g; y += o.y * g; s += o.s * g; w += g; };
    for (let j = i; j >= 0 && q.t - p[j].t <= r + 1e-6; j--) add(p[j]);
    for (let j = i + 1; j < p.length && p[j].t - q.t <= r + 1e-6; j++) add(p[j]);
    return { t: q.t, x: x / w, y: y / w, s: s / w };
  }));
}
function between(p, t, curve) {
  if (t <= p[0].t) return p[0];
  const n = p.length - 1;
  if (t >= p[n].t) return p[n];
  let a = 0, b = n;
  while (b - a > 1) { const m = (a + b) >> 1; p[m].t <= t ? (a = m) : (b = m); }
  const A = p[a], B = p[b], d = B.t - A.t || 1e-6, u = (t - A.t) / d;
  if (!curve) return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, s: A.s + (B.s - A.s) * u };
  // Smooth curve through the set points that never overshoots them.
  const slope = (k, i) => {
    if (i <= 0 || i >= n) return 0;
    const l = (p[i][k] - p[i - 1][k]) / (p[i].t - p[i - 1].t), r = (p[i + 1][k] - p[i][k]) / (p[i + 1].t - p[i].t);
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r);
  };
  const go = k => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * A[k] + (u3 - 2 * u2 + u) * d * slope(k, a) + (3 * u2 - 2 * u3) * B[k] + (u3 - u2) * d * slope(k, b); };
  return { x: go('x'), y: go('y'), s: A.s + (B.s - A.s) * u };
}
function textAt(t, d = doc) { return d.pts.length ? between(smoothPath(d), t, !d.dense) : { x: d.x, y: d.y, s: 1 }; }
const shown = (t, d = doc) => t >= d.from - 1e-3 && t <= d.to + 1e-3;
const near = () => doc.pts.findIndex(p => Math.abs(p.t - T) < 0.6 / fps);

function densify() { // turn set points into one point per frame, keeping the movement
  if (doc.dense || doc.pts.length < 2) { doc.dense = true; return; }
  const a = doc.pts[0].t, b = doc.pts[doc.pts.length - 1].t, out = [];
  for (let t = a; t < b; t += 1 / fps) out.push({ t, ...between(doc.pts, t, true) });
  out.push({ ...doc.pts[doc.pts.length - 1] });
  doc.pts = out; doc.dense = true;
}
function simplify() { // keep only the points that shape the path
  const p = smoothPath(), keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(); let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const u = (p[i].t - p[a].t) / (p[b].t - p[a].t);
      const e = Math.hypot((p[i].x - p[a].x - (p[b].x - p[a].x) * u) * W / H, p[i].y - p[a].y - (p[b].y - p[a].y) * u);
      if (e > far) { far = e; at = i; }
    }
    if (far > 0.018) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  doc.pts = [...keep].sort((a, b) => a - b).map(i => ({ ...p[i] })); doc.dense = false;
}

/* ---------- Drawing (the preview and the saved video share drawAll) ---------- */
// Covers go under text. src is the plain frame that covers are made from. Returns each object's outline.
function drawAll(g, w, h, t, src, sw, sh, place) {
  const out = new Map();
  for (const text of [false, true]) for (const d of proj.items) {
    if ((d.kind === 'text') !== text || !shown(t, d)) continue;
    const p = place?.(d) || textAt(t, d);
    out.set(d, text ? drawText(g, w, h, p, d, !!place) : drawCover(g, w, h, p, d, src, sw, sh));
  }
  return out;
}
const pads = [0, 1].map(() => { const c = document.createElement('canvas'); return { c, g: c.getContext('2d', { willReadFrequently: true }) }; });
// Average part of a picture (x, y, w, h) down to nx by ny pixels, halving in steps so nothing is skipped.
function shrink(src, sw, sh, x, y, w, h, nx, ny) {
  let [a, b] = pads, k = 8;
  a.c.width = nx * k; a.c.height = ny * k; a.g.imageSmoothingQuality = 'high';
  const x0 = clamp(x, 0, sw - 1), y0 = clamp(y, 0, sh - 1), x1 = clamp(x + w, x0 + 1, sw), y1 = clamp(y + h, y0 + 1, sh);
  a.g.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, nx * k, ny * k); // fills any part that hangs over the edge
  a.g.drawImage(src, x0, y0, x1 - x0, y1 - y0, (x0 - x) / w * nx * k, (y0 - y) / h * ny * k, (x1 - x0) / w * nx * k, (y1 - y0) / h * ny * k);
  for (; k > 1; k /= 2) {
    b.c.width = nx * k / 2; b.c.height = ny * k / 2; b.g.imageSmoothingQuality = 'high';
    b.g.drawImage(a.c, 0, 0, nx * k, ny * k, 0, 0, nx * k / 2, ny * k / 2); [a, b] = [b, a];
  }
  return a;
}
const BELL = Array.from({ length: 17 }, (_, i) => Math.exp(-((i - 8) ** 2) / 12.5)), BELLSUM = BELL.reduce((a, b) => a + b);
function soften(o, w, h) { // Gaussian blur in plain code, because Safari's canvas has no blur filter
  const im = o.g.getImageData(0, 0, w, h), d = im.data, tmp = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let v = 0; for (let k = -8; k <= 8; k++) v += BELL[k + 8] * d[(y * w + clamp(x + k, 0, w - 1)) * 4 + c]; tmp[(y * w + x) * 3 + c] = v / BELLSUM;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) { let v = 0; for (let k = -8; k <= 8; k++) v += BELL[k + 8] * tmp[(clamp(y + k, 0, h - 1) * w + x) * 3 + c]; d[(y * w + x) * 4 + c] = v / BELLSUM; }
    d[(y * w + x) * 4 + 3] = 255;
  }
  o.g.putImageData(im, 0, 0);
}
// Turning. rot is in degrees, clockwise.
const rad = a => a * Math.PI / 180;
function turn(g, x, y, a) { if (a) { g.translate(x, y); g.rotate(rad(a)); g.translate(-x, -y); } }
function around(o) { const c = Math.abs(Math.cos(rad(o.rot || 0))), n = Math.abs(Math.sin(rad(o.rot || 0))); return { x: o.x, y: o.y, w: o.w * c + o.h * n, h: o.w * n + o.h * c }; } // the upright box around it
const from = (o, dx, dy) => { const c = Math.cos(rad(o.rot || 0)), n = Math.sin(rad(o.rot || 0)); return { x: o.x + dx * c - dy * n, y: o.y + dx * n + dy * c }; }; // a spot measured from the object's own middle
const into = (o, px, py) => { const c = Math.cos(rad(o.rot || 0)), n = Math.sin(rad(o.rot || 0)), x = px - o.x, y = py - o.y; return { x: x * c + y * n, y: y * c - x * n }; }; // and the other way round
function drawCover(g, w, h, p, d, src, sw, sh) {
  const s = d.grow ? p.s : 1, cx = p.x * w, cy = p.y * h;
  let bw = d.box.w * w * s, bh = d.box.h * h * s, x = cx - bw / 2, y = cy - bh / 2;
  g.save(); turn(g, cx, cy, d.rot); g.beginPath();
  if (d.shape === 'oval') g.ellipse(cx, cy, bw / 2, bh / 2, 0, 0, Math.PI * 2); else g.roundRect(x, y, bw, bh, Math.min(bw, bh) * 0.06);
  turn(g, cx, cy, -d.rot); g.clip();
  const long = Math.max(bw, bh), fx = sw / w, fy = sh / h, full = { x: cx, y: cy, w: bw, h: bh, rot: d.rot };
  ({ w: bw, h: bh } = around(full)); x = cx - bw / 2; y = cy - bh / 2; // a turned shape is filled from the upright area around it
  if (d.kind === 'block' || !src) { g.fillStyle = d.kind === 'block' ? d.fill : '#777'; g.fillRect(x, y, bw, bh); }
  else if (d.kind === 'pixelate') {
    const n = 30 - 2.7 * (d.level - 1), nx = Math.max(2, Math.round(bw / long * n)), ny = Math.max(2, Math.round(bh / long * n)); // 30 squares across at level 1, 6 at level 10
    const o = shrink(src, sw, sh, x * fx, y * fy, bw * fx, bh * fy, nx, ny);
    g.imageSmoothingEnabled = false; g.drawImage(o.c, 0, 0, nx, ny, x, y, bw, bh);
  } else {
    const n = 2.5 / (0.012 + 0.0165 * (d.level - 1)), nx = Math.max(3, Math.round(bw / long * n)), ny = Math.max(3, Math.round(bh / long * n)), m = 8; // m = margin, so the edges blur into what's around
    const ex = bw * m / nx, ey = bh * m / ny, o = shrink(src, sw, sh, (x - ex) * fx, (y - ey) * fy, (bw + ex * 2) * fx, (bh + ey * 2) * fy, nx + m * 2, ny + m * 2);
    soften(o, nx + m * 2, ny + m * 2);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(o.c, 0, 0, nx + m * 2, ny + m * 2, x - ex, y - ey, bw + ex * 2, bh + ey * 2);
  }
  g.restore();
  return full;
}
// Break lines that are wider than the picture, inside a word if there's no other way.
function wrap(g, text, max) {
  const out = [];
  for (const line of text.replace(/\s+$/, '').split('\n')) {
    let cur = '';
    for (const word of line.split(/(?<=\s)/)) {
      if (g.measureText((cur + word).trimEnd()).width <= max) { cur += word; continue; }
      if (cur) out.push(cur.trimEnd());
      cur = '';
      for (const ch of word) { if (cur && g.measureText(cur + ch).width > max) { out.push(cur); cur = ''; } cur += ch; }
    }
    out.push(cur.trimEnd());
  }
  return out;
}
function drawText(g, w, h, p, d, preview) {
  const blank = !d.text.trim();
  if (blank && !preview) return null;
  const px = d.size * Math.min(w, h) * (d.grow ? p.s : 1), [, fam, wt] = FONTS[d.font];
  const lh = px * 1.16;
  g.save(); if (blank) g.globalAlpha = 0.55;
  g.font = `${wt} ${px}px "${fam}", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const lines = wrap(g, blank ? 'Type your text' : d.text, w * 0.9 * (d.grow ? Math.max(p.s, 0.05) : 1) - px * 0.75);
  const m = g.measureText('Hx'), up = m.actualBoundingBoxAscent || px * 0.72, tw = Math.max(...lines.map(l => g.measureText(l).width));
  const pad = d.behind === 'box' ? px * 0.34 : px * 0.08, bw = tw + pad * 2.2, bh = up + lh * (lines.length - 1) + pad * 2 + px * 0.06;
  const x = p.x * w, y = p.y * h, top = y - bh / 2;
  turn(g, x, y, d.rot);
  if (d.behind === 'box') { g.fillStyle = d.back; g.beginPath(); g.roundRect(x - bw / 2, top, bw, bh, px * 0.18); g.fill(); }
  lines.forEach((l, i) => {
    const by = top + pad + up + px * 0.03 + i * lh;
    if (d.behind === 'edge') { g.strokeStyle = d.back; g.lineWidth = px * 0.17; g.strokeText(l, x, by); }
    g.fillStyle = d.color; g.fillText(l, x, by);
  });
  g.restore();
  return { x, y, w: bw, h: bh, rot: d.rot };
}
let box = null, outlines = new Map(); // where things are on screen, for grabbing them
const armedBox = () => doc.kind !== 'none' && doc.mode === 'follow' && phase === 'idle' && !tool && (cover() || doc.aim) && (!doc.seen.length || fixing || doc.lost != null);
// A new text first needs to be shown what to track.
const aiming = () => doc.kind === 'text' && doc.mode === 'follow' && !doc.aim && !doc.still && !doc.seen.length && phase === 'idle' && !tool && shown(T);
// The picture to make covers from. The player gives nothing while it jumps to a new moment,
// so the last still frame is kept: a cover must never blink off.
const still0 = document.createElement('canvas');
function plainFrame() {
  if (phase === 'following' && !live.hidden) return live;
  if (video.readyState < 2) return still0.width > 1 ? still0 : null;
  if (video.paused && proj.items.some(d => cover(d))) { const k = Math.min(1, 960 / Math.max(W, H)); still0.width = W * k; still0.height = H * k; still0.getContext('2d').drawImage(video, 0, 0, still0.width, still0.height); }
  return video;
}
// The tracking frame is sized for when following first started; later the thing may look bigger or smaller.
const zoom = () => (doc.seen.length && (!cover() || doc.grow) ? between(doc.seen, T).s : 1);
const frameBox = () => { const z = zoom(), b = doc.box; return { x: b.x, y: b.y, w: b.w * z, h: b.h * z, z }; };
function draw() {
  const r = devicePixelRatio || 1, w = over.clientWidth, h = over.clientHeight;
  if (!w || !ready) return;
  if (over.width !== Math.round(w * r)) over.width = Math.round(w * r);
  if (over.height !== Math.round(h * r)) over.height = Math.round(h * r);
  octx.setTransform(r, 0, 0, r, 0, 0); octx.clearRect(0, 0, w, h);
  const still = video.paused && phase !== 'following' && phase !== 'recording';
  if (still && doc.pts.length > 1) trail(w, h);
  const armed = armedBox(), src = plainFrame();
  // While a cover's frame is being placed, show the cover inside the frame.
  outlines = drawAll(octx, w, h, T, src, src?.videoWidth || src?.width, src?.videoHeight || src?.height, d => (armed && cover() && d === doc ? { x: doc.box.x, y: doc.box.y, s: zoom() } : null));
  box = outlines.get(doc) || null;
  if (box && still && !tool && !(armed && cover())) {
    outline(box);
    const c = from(box, box.w / 2 + 4, box.h / 2 + 4); knob(c.x, c.y, '#fff');
  }
  if (box && still && !tool && phase === 'idle') spinner(box, w, h);
  let b = null;
  if (armed) b = frameBox();
  else if (doc.mode === 'follow' && doc.seen.length && (phase === 'following' || (still && !cover())) && T <= doc.seen[doc.seen.length - 1].t + 0.05) { const s = between(doc.seen, T); b = { x: s.x, y: s.y, w: doc.box.w * s.s, h: doc.box.h * s.s }; }
  if (b && shown(T)) target(b, w, h, armed);
  if (hovered && hovered !== doc && outlines.get(hovered) && !tool && !hold && still) { const o = outlines.get(hovered); octx.save(); octx.setLineDash([5, 4]); outline(o); octx.restore(); }
  if (pen && (tool || aiming())) ghost(w, h);
  placeBin(box && around(box), still && phase === 'idle' && !tool && !hold, w);
}
const plainBox = () => { const h = clamp(0.16 * W / H, 0.1, 0.3); return { w: h * H / W, h }; };
function penBox() { // a drag gives its own size, a click gives the usual one
  const w = Math.abs(pen.x1 - pen.x0), h = Math.abs(pen.y1 - pen.y0), big = tool !== 'text' && pen.down && w * over.clientWidth > 14 && h * over.clientHeight > 14;
  return big ? { x: (pen.x0 + pen.x1) / 2, y: (pen.y0 + pen.y1) / 2, w, h } : { x: pen.x1, y: pen.y1, ...plainBox() };
}
function ghost(w, h) { // what you'd get if you clicked here
  const b = penBox();
  if (tool === 'text') { octx.save(); octx.globalAlpha = 0.75; drawText(octx, w, h, { x: b.x, y: b.y, s: 1 }, fresh('text', dur)); octx.restore(); }
  else target(b, w, h, false);
}
// The delete button sits beside the selected object, on whichever side has room.
function placeBin(o, on, w) {
  const f = $('fit'), el = $('bin'); el.hidden = !on || !o; if (el.hidden) return;
  const l = f.offsetLeft, sw = $('stage').clientWidth, sh = $('stage').clientHeight, r = l + o.x + o.w / 2 + 14, y = f.offsetTop + o.y - o.h / 2 - 4;
  let x = r, top = y;
  if (r + 40 > sw) { x = l + o.x - o.w / 2 - 54; if (x < 4) { x = l + o.x + o.w / 2 - 40; top = y - 46; } }
  el.style.left = clamp(x, 4, sw - 44) + 'px'; el.style.top = clamp(top, 4, sh - 44) + 'px';
}
function outline(o) {
  const x = o.x - o.w / 2 - 4, y = o.y - o.h / 2 - 4, w = o.w + 8, h = o.h + 8;
  octx.save(); turn(octx, o.x, o.y, o.rot);
  octx.lineWidth = 3.5; octx.strokeStyle = '#17191e80'; octx.strokeRect(x, y, w, h);
  octx.lineWidth = 1.5; octx.strokeStyle = '#fff'; octx.strokeRect(x, y, w, h);
  octx.restore();
}
// The turning handle hangs below the object, or wherever there's room on the picture.
function spinSpot(o, w, h) {
  const f = armedBox() && !cover() ? frameBox() : null, clear = q => !f || Math.abs(q.x - f.x * w) > f.w * w / 2 + 14 || Math.abs(q.y - f.y * h) > f.h * h / 2 + 14; // keep off the tracking frame
  const ok = q => q.x > 14 && q.x < w - 14 && q.y > 14 && q.y < h - 14 && clear(q), d = o.h / 2 + 30, e = o.w / 2 + 30;
  return [from(o, 0, d), from(o, 0, -d), from(o, -e, 0), from(o, e, 0), from(o, 0, o.h / 2 - 16)].find(ok) || { x: clamp(o.x, 16, w - 16), y: clamp(o.y, 16, h - 16) };
}
function spinner(o, w, h) {
  const q = spinSpot(o, w, h), a = into(o, q.x, q.y), k = Math.min(1, (Math.abs(a.x) > Math.abs(a.y) ? o.w : o.h) / 2 / (Math.hypot(a.x, a.y) || 1)), e = from(o, a.x * k, a.y * k);
  octx.save();
  octx.beginPath(); octx.moveTo(e.x, e.y); octx.lineTo(q.x, q.y); octx.lineWidth = 1.5; octx.strokeStyle = '#fff'; octx.stroke();
  octx.beginPath(); octx.arc(q.x, q.y, 12, 0, 7); octx.fillStyle = hold?.what === 'turn' ? '#ff7d1f' : '#fff'; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = '#10142b'; octx.stroke();
  octx.beginPath(); octx.arc(q.x, q.y, 5.5, -2.4, 2.2); octx.lineWidth = 1.8; octx.lineCap = 'round'; octx.stroke();
  octx.beginPath(); octx.moveTo(q.x - 7.6, q.y - 5.6); octx.lineTo(q.x - 3.4, q.y - 6.6); octx.lineTo(q.x - 3.6, q.y - 1.6); octx.closePath(); octx.fillStyle = '#10142b'; octx.fill();
  if (hold?.what === 'turn') { octx.font = '600 14px Onest, system-ui, sans-serif'; octx.textAlign = 'center'; const t = Math.round(doc.rot) + '°', ty = q.y > 48 ? q.y - 24 : q.y + 32; octx.fillStyle = '#17191ee6'; octx.beginPath(); octx.roundRect(q.x - 26, ty - 15, 52, 22, 11); octx.fill(); octx.fillStyle = '#fff'; octx.fillText(t, q.x, ty + 1); }
  octx.restore();
}
function knob(x, y, c) { octx.beginPath(); octx.arc(x, y, 7, 0, 7); octx.fillStyle = c; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = '#10142b'; octx.stroke(); }
function target(b, w, h, active) {
  octx.save(); if (cover() && !tool) turn(octx, b.x * w, b.y * h, doc.rot);
  const bw = b.w * w, bh = b.h * h, x = b.x * w - bw / 2, y = b.y * h - bh / 2, k = Math.min(bw, bh) * 0.28;
  const path = () => { octx.beginPath(); for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + bw, y, -1, 1], [x, y + bh, 1, -1], [x + bw, y + bh, -1, -1]]) { octx.moveTo(cx + sx * k, cy); octx.lineTo(cx, cy); octx.lineTo(cx, cy + sy * k); } };
  if (active && !cover()) { octx.fillStyle = '#ff7d1f2e'; octx.fillRect(x, y, bw, bh); }
  octx.lineCap = 'square';
  path(); octx.lineWidth = 5; octx.strokeStyle = '#17191e80'; octx.stroke();
  path(); octx.lineWidth = 3; octx.strokeStyle = '#ff7d1f'; octx.stroke();
  if (active) knob(x + bw, y + bh, '#ff7d1f');
  octx.restore();
}
function trail(w, h) {
  if (tool) return;
  const p = smoothPath(), step = 1 / Math.min(fps, 30), a = p[0].t, b = p[p.length - 1].t, n = Math.min(900, Math.ceil((b - a) / step));
  octx.beginPath();
  for (let i = 0; i <= n; i++) { const q = between(p, a + ((b - a) * i) / n, !doc.dense); octx.lineTo(q.x * w, q.y * h); }
  octx.lineJoin = 'round'; octx.setLineDash([]); octx.lineWidth = 4; octx.strokeStyle = '#10142b88'; octx.stroke();
  octx.lineWidth = 2; octx.strokeStyle = '#ff7d1f'; octx.stroke();
  if (!doc.dense) for (const q of p) { octx.save(); octx.translate(q.x * w, q.y * h); octx.rotate(Math.PI / 4); octx.fillStyle = '#fff'; octx.fillRect(-5, -5, 10, 10); octx.lineWidth = 2; octx.strokeStyle = '#10142b'; octx.strokeRect(-5, -5, 10, 10); octx.restore(); }
}

/* ---------- Time ---------- */
const hasFrames = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
let want = null;
function seek(t) {
  t = clamp(t, 0, Math.max(0, dur - 0.5 / fps));
  T = t; showTime(); draw();
  if (video.seeking) want = t; else video.currentTime = t;
}
video.addEventListener('seeked', () => { if (want !== null) { const t = want; want = null; video.currentTime = t; } else draw(); });
video.addEventListener('canplay', () => draw());
function tick(t) {
  if (!video.paused || (!video.seeking && want === null && Math.abs(t - T) < 1.5 / fps)) T = t;
  if (phase === 'recording') record();
  showTime(); draw();
}
if (hasFrames) { const f = (_, m) => { if (phase !== 'following') tick(m.mediaTime); video.requestVideoFrameCallback(f); }; video.requestVideoFrameCallback(f); }
else { const f = () => { if (!video.paused) tick(video.currentTime); requestAnimationFrame(f); }; requestAnimationFrame(f); }
function play() {
  if (phase !== 'idle' || !ready) return;
  if (!video.paused) return video.pause();
  if (T >= dur - 1.5 / fps) seek(0);
  video.playbackRate = 1; video.muted = false;
  video.play().catch(() => {});
}
for (const e of ['play', 'pause', 'ended']) video.addEventListener(e, () => { if (e === 'ended' && phase === 'recording') stopRecording(); ui(); });
const frame = n => { if (phase !== 'idle' && phase !== 'armed') return; video.pause(); seek(T + n / fps + (n > 0 ? 0.001 : 0.0005)); ui(); };

/* ---------- Moving things on the picture ---------- */
let hold = null, finger = null, hovered = null;
function at(e) { const r = over.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, px: e.clientX - r.left, py: e.clientY - r.top }; }
function hit(p) {
  const reach = 20, w = over.clientWidth, h = over.clientHeight;
  if (phase === 'following') return null;
  if (tool) return 'pen';
  const armed = armedBox() && shown(T), b = frameBox(), near = (q, r = reach) => Math.hypot(p.px - q.x, p.py - q.y) < r;
  const inside = o => { if (!o) return false; const q = into(o, p.px, p.py); return Math.abs(q.x) < Math.max(18, o.w / 2 + 5) && Math.abs(q.y) < Math.max(18, o.h / 2 + 5); };
  if (phase === 'idle' && box && near(spinSpot(box, w, h), 17)) return 'turn';
  const f = { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: cover() ? doc.rot : 0 };
  if (armed && near(from(f, f.w / 2, f.h / 2))) return 'boxsize';
  if (box && !(armed && cover())) {
    if (phase === 'idle' && near(from(box, box.w / 2 + 4, box.h / 2 + 4))) return 'size';
    if (inside(box)) return 'item';
  }
  if (armed && inside(f)) return 'box';
  if (aiming()) return 'pen';
  if (phase === 'idle') for (const [d, o] of [...outlines].reverse()) if (d !== doc && inside(o)) return d; // another object: select it
  return null;
}
function moveText(x, y, key) { // x, y = where the object's middle should be right now
  x = clamp(x, 0, 1); y = clamp(y, 0, 1); // never let it get lost off the edge
  if (key !== undefined) commit(key);
  if (doc.mode === 'points') {
    const i = near(), p = { t: T, x, y, s: 1 };
    if (i >= 0) Object.assign(doc.pts[i], { x, y });
    else if (doc.pts.length) { p.s = textAt(T).s; doc.pts.push(p); doc.pts.sort((a, b) => a.t - b.t); }
    else { doc.x = x; doc.y = y; doc.pts = [p]; doc.dense = false; }
  } else if (doc.pts.length) {
    const now = textAt(T), dx = x - now.x, dy = y - now.y;
    for (const p of doc.pts) { p.x += dx; p.y += dy; }
  } else { doc.x = x; doc.y = y; }
  if (cover() && !doc.seen.length) { doc.box.x = x; doc.box.y = y; }
  touched();
}
// Until a cover has a path, the cover and its tracking frame are the same thing.
function follower() { if (cover() && !doc.pts.length) { doc.x = doc.box.x; doc.y = doc.box.y; } }
over.addEventListener('pointerdown', e => {
  if (e.button || !ready || hold) return; // one finger at a time
  const p = at(e); let what = hit(p);
  over.focus({ preventScroll: true });
  if (!what) { if (phase === 'idle' && doc.kind !== 'none') { pick(-1); ui(); } return; } // a click on nothing deselects
  if (typeof what === 'object') { video.pause(); pick(proj.items.indexOf(what)); ui(); what = hit(p); if (what !== 'item' && what !== 'box') return; }
  e.preventDefault(); over.setPointerCapture(e.pointerId);
  if (what === 'pen') { video.pause(); pen = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, down: true }; hold = { what, id: e.pointerId }; return draw(); }
  const cur = textAt(T);
  hold = { what, id: e.pointerId, dx: cur.x - p.x, dy: cur.y - p.y, moved: false, x: p.px, y: p.py };
  if (what === 'box') { hold.dx = doc.box.x - p.x; hold.dy = doc.box.y - p.y; }
  if (what === 'turn') { hold.rot = doc.rot; hold.a = Math.atan2(p.py - box.y, p.px - box.x); }
  if (what === 'size') { hold.size = doc.size; hold.d = Math.hypot(p.px - box.x, p.py - box.y); }
  if (phase === 'armed' && what === 'item') { finger = { x: cur.x, y: cur.y }; startRecording(); }
  else video.pause();
  draw();
});
over.addEventListener('pointermove', e => {
  if (hold && e.pointerId !== hold.id) return;
  const p = at(e);
  if (hold?.what === 'pen') { pen.x1 = clamp(p.x, 0, 1); pen.y1 = clamp(p.y, 0, 1); return draw(); }
  if (!hold) {
    const h = ready && hit(p), was = hovered; hovered = h && typeof h === 'object' ? h : null;
    if (h === 'pen' && e.pointerType !== 'touch') { pen = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; draw(); } else if (pen || was !== hovered) { pen = null; draw(); }
    over.style.cursor = !h ? '' : h === 'pen' ? 'crosshair' : typeof h === 'object' ? 'pointer' : h === 'turn' ? 'grab' : h.endsWith('size') ? 'nwse-resize' : phase === 'armed' ? 'grab' : 'move'; return;
  }
  if (phase === 'recording') { finger = { x: p.x + hold.dx, y: p.y + hold.dy }; return; }
  if (phase === 'armed') return;
  if (!hold.moved) { if (Math.hypot(p.px - hold.x, p.py - hold.y) < 3) return; hold.moved = true; lastKey = ''; commit(); }
  const b = doc.box, w = over.clientWidth, h = over.clientHeight;
  if (hold.what === 'item') moveText(p.x + hold.dx, p.y + hold.dy);
  if (hold.what === 'box') { b.x = clamp(p.x + hold.dx, 0, 1); b.y = clamp(p.y + hold.dy, 0, 1); follower(); }
  const resize = (cx, cy, z) => { const q = into({ x: cx * w, y: cy * h, rot: doc.rot }, p.px, p.py); b.w = clamp(Math.abs(q.x) * 2 / w / z, 16 / w, 1.2); b.h = clamp(Math.abs(q.y) * 2 / h / z, 16 / h, 1.2); };
  if (hold.what === 'turn') { let a = hold.rot + (Math.atan2(p.py - box.y, p.px - box.x) - hold.a) * 180 / Math.PI; a = ((a + 180) % 360 + 360) % 360 - 180; const k = Math.round(a / 45) * 45; doc.rot = Math.abs(a - k) < 4 ? (k === -180 ? 180 : k) : Math.round(a); showTurn(); }
  if (hold.what === 'boxsize') { if (cover()) resize(b.x, b.y, zoom()); else { const z = zoom(); b.w = clamp(Math.abs(p.x - b.x) * 2 / z, 16 / w, 1.2); b.h = clamp(Math.abs(p.y - b.y) * 2 / z, 16 / h, 1.2); } }
  if (hold.what === 'size' && cover()) { const q = textAt(T); resize(q.x, q.y, doc.grow ? q.s : 1); }
  if (hold.what === 'size' && !cover()) { doc.size = clamp(hold.size * Math.hypot(p.px - box.x, p.py - box.y) / hold.d, 0.02, 0.3); $('size').value = doc.size; }
  touched(); draw(); if (doc.mode === 'points') marks();
});
over.addEventListener('pointerleave', () => { if (!hold && (pen || hovered)) { pen = hovered = null; draw(); } });
function letGo(e) {
  if (!hold || (e?.pointerId !== undefined && e.pointerId !== hold.id)) return;
  if (hold.what === 'pen') {
    hold = null; if (!pen || e?.type === 'pointercancel') { pen = null; return draw(); }
    const b = penBox();
    if (tool) return place(tool, b);
    commit(); pen = null; Object.assign(doc.box, b); doc.aim = true; touched(); return ui();
  }
  hold = null; if (phase === 'recording') stopRecording(); ui(); }
over.addEventListener('pointerup', letGo); over.addEventListener('pointercancel', letGo);

/* ---------- Drag it myself ---------- */
function arm() { commit(); if (doc.dense === false) densify(); if (T >= doc.to - 0.15 || !shown(T)) seek(doc.from); phase = 'armed'; video.pause(); ui(); }
function startRecording() {
  if (T >= doc.to - 1.5 / fps) return;
  phase = 'recording'; record.from = T;
  if (!doc.pts.length) { doc.pts = [{ t: T, x: finger.x, y: finger.y, s: 1 }]; doc.dense = true; }
  doc.seen = [];
  video.playbackRate = doc.speed; video.muted = true; video.play().catch(() => {}); ui();
}
function record() {
  const a = record.from;
  if (T > a && T <= doc.to) {
    const p = { t: T, x: finger.x, y: finger.y, s: 1 };
    let i = doc.pts.length; while (i && doc.pts[i - 1].t >= T - 1e-4) i--;
    let j = i; while (j && doc.pts[j - 1].t > a + 1e-4 && doc.pts[j - 1].t > (record.last ?? a) + 1e-4) j--;
    while (i < doc.pts.length && doc.pts[i].t <= T + 1e-4) i++;
    doc.pts.splice(j, i - j, p); record.last = T; touched();
  }
  if (T >= doc.to - 1 / fps) { hold = null; stopRecording(); }
}
function stopRecording() { video.pause(); video.playbackRate = 1; video.muted = false; phase = T >= doc.to - 2 / fps ? 'idle' : 'armed'; record.last = undefined; ui(); }

/* ---------- Follow something ---------- */
async function openMedia() {
  if (media) return media;
  let MB, err;
  for (const u of LIB) try { MB = await import(u); break; } catch (e) { err = e; }
  if (!MB) throw Object.assign(new Error('The video reader could not load. Check your connection and try again.'), { cause: err });
  const input = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS }), track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('No picture was found in this file.');
  return (media = { MB, input, track });
}
// Frames in order from a to b. Falls back to stepping the player if the file can't be read directly.
async function* frames(a, b, k, canvas) {
  const w = Math.round(W * k), h = Math.round(H * k), g = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = w; canvas.height = h;
  let m = null;
  try { m = await openMedia(); if (!(await m.track.canDecode())) m = null; } catch { m = null; }
  if (m) {
    const it = new m.MB.VideoSampleSink(m.track).samples(a, b);
    try { for await (const s of it) { const t = s.timestamp; s.draw(g, 0, 0, w, h); s.close(); yield { t, img: g.getImageData(0, 0, w, h) }; } }
    finally { await it.return?.(); }
  } else {
    for (let t = a; t < b; t += 1 / fps) {
      await new Promise(r => { video.addEventListener('seeked', r, { once: true }); video.currentTime = t + 0.001; setTimeout(r, 2500); });
      g.drawImage(video, 0, 0, w, h); yield { t, img: g.getImageData(0, 0, w, h) };
    }
  }
}
async function* backwards(a, b, k, canvas) { // newest first, a second or so at a time to spare memory
  for (let end = b; end > a + 1e-3;) {
    const start = Math.max(a, end - 1.2), part = [];
    for await (const f of frames(start, end, k, canvas)) if (f.t < end - 1e-4) part.push(f);
    for (const f of part.reverse()) yield f;
    end = start;
  }
}
// Let the screen update. Timers crawl in a hidden tab, so there a message is used instead.
const breathe = () => new Promise(r => { if (!document.hidden) return setTimeout(r); const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
async function follow() {
  if (phase !== 'idle') return;
  video.pause(); if (!shown(T)) seek(doc.from);
  const onward = fixing || doc.lost != null, before = snap(), start = T, me = (job = { stop: false }), id = loadId;
  const text = textAt(start), b = frameBox(), dx = text.x - b.x, dy = text.y - b.y;
  if (onward && doc.seen.length) { // when picking it up again, keep the text sitting where it sat before
    const s = between(doc.seen, start); me.dx = text.x - s.x; me.dy = text.y - s.y;
  }
  const ox = cover() ? 0 : me.dx ?? dx, oy = cover() ? 0 : me.dy ?? dy; // a cover sits exactly on what it follows
  const back = !onward && start > doc.from + 1.5 / fps, total = doc.to - start + (back ? start - doc.from : 0);
  const k = Math.min(1, Tracker.SIZE / Math.max(b.w * W, b.h * H), 960 / Math.max(W, H));
  const canvas = document.createElement('canvas'), show = live.getContext('2d');
  phase = 'following'; progress = 0; doc.lost = null; doc.halt = false; ui();
  densify();
  const s0 = onward && doc.seen.length ? between(doc.seen, start).s : 1; // size compared with the first time
  const keepP = onward ? doc.pts.filter(p => p.t < start - 1e-4) : [], keepS = onward ? doc.seen.filter(p => p.t < start - 1e-4) : [];
  let seen = [], gone = null, plain = false, fail = null, lastPaint = 0;
  const publish = () => {
    doc.seen = [...keepS, ...seen]; doc.pts = [...keepP, ...seen.map(p => ({ t: p.t, x: p.x + ox, y: p.y + oy, s: p.s }))]; doc.dense = true; smoothed.delete(doc);
  };
  const run = async (source, done, add) => {
    let tr = null, missT = null, last = start;
    for await (const f of source) {
      if (me.stop) return null;
      let r = null;
      if (!tr) {
        tr = new Tracker(f.img, { x: b.x * W * k, y: b.y * H * k, w: b.w * W * k, h: b.h * H * k, a: cover() ? rad(doc.rot) : 0 });
        if (tr.detail < 5) { plain = true; return null; }
        r = { x: tr.x, y: tr.y, s: 1, ok: true };
        if (seen.length) { last = f.t; continue; }
      } else r = tr.next(f.img);
      if (r.ok) { add({ t: f.t, x: r.x / k / W, y: r.y / k / H, s: r.s * s0 }); last = f.t; missT = null; }
      else if (Math.abs(f.t - (missT ??= last)) > 0.5) return last;
      if (performance.now() - lastPaint > 30) { // let the person watch it work
        lastPaint = performance.now(); T = f.t; progress = clamp((done + Math.abs(f.t - start)) / total, 0, 1);
        live.width = canvas.width; live.height = canvas.height; show.drawImage(canvas, 0, 0); live.hidden = false;
        publish(); coachBar(); showTime(); draw(); await breathe();
      }
    }
    return missT !== null && Math.abs(missT - doc.to) > 0.3 && Math.abs(missT - doc.from) > 0.3 ? missT : null;
  };
  try {
    gone = await run(frames(start, doc.to + 0.5 / fps, k, canvas), 0, p => seen.push(p));
    if (me.stop && seen.length && seen[seen.length - 1].t < doc.to - 0.3) { gone = seen[seen.length - 1].t; doc.halt = true; }
    if (back && !me.stop && !plain) {
      const early = [];
      const g = await run((async function* () { yield* first(); yield* backwards(doc.from, start, k, canvas); })(), doc.to - start, p => { early.push(p); seen.unshift(p); });
      if (g !== null && early.length) toast(`Before ${clock(g)} the object was out of sight, so the ${noun()} waits there.`);
      else if (me.stop) toast(`Stopped early. Before ${clock(seen[0].t)} the ${noun()} stays where tracking got to.`);
    }
  } catch (e) { fail = e; console.error(e); }
  async function* first() { for await (const f of frames(start, start + 0.4 / fps, k, canvas)) { yield f; break; } }
  live.hidden = true;
  if (id !== loadId) return; // another video was opened meanwhile
  phase = 'idle'; job = null; fixing = false;
  if (plain || fail || !seen.length) {
    restore(before); fixing = onward && doc.lost == null; touched(); seek(start); ui();
    toast(fail ? 'Tracking stopped: ' + fail.message : 'That spot is too plain to track. Put it around something with edges or detail.');
    return;
  }
  publish(); past.push(before); future = []; lastKey = ''; touched();
  if (gone !== null) { const s = cover() ? textAt(gone) : between(doc.seen, gone); doc.box.x = s.x; doc.box.y = s.y; doc.lost = gone; seek(gone); }
  else seek(me.stop ? T : start);
  ui();
}

/* ---------- The guide: always says the one next thing to do ---------- */
const noun = () => (cover() ? 'cover' : 'text');
function guide() {
  const n = doc.pts.length, B = (t, f, go) => ({ t, f, go });
  if (!ready) return ['', []];
  if (tool) return [tool === 'text' ? 'Click on the video where the text should go.' : 'Click what you want to hide, or drag a box around it.', [B('Place it for me', () => place(tool, freeSpot(tool))), B('Cancel', () => { tool = pen = null; ui(); })]];
  if (doc.kind === 'none') return [proj.items.length ? 'Click an object to change it, or pick a tool to add another.' : 'What do you want to add?', proj.items.length ? [] : Object.keys(NAMES).map(k => B(NAMES[k], () => choose(k)))];
  if (phase === 'following') return ['Tracking it through the video…', [B('Stop', () => { job.stop = true; })]];
  if (phase === 'recording') return ['Keep moving. Let go to pause.', []];
  if (phase === 'armed') return [T > doc.from + 0.1 && n > 1 ? `Paused at ${clock(T)}. Hold the ${noun()} to carry on from here.` : `Press and hold the ${noun()}, then move it. The video plays while you hold.`, [B('Done', () => { phase = 'idle'; ui(); }, 1)]];
  if (!shown(T)) return [`The ${noun()} is off at this moment. Its bar on the timeline shows when it appears.`, [B('Show it here too', () => { commit(); if (T < doc.from) doc.from = T; else doc.to = T >= dur - 2 / fps ? dur : T; touched(); ui(); }, 1)]];
  if (doc.mode === 'follow') {
    const it = cover() ? 'cover' : 'orange frame', stay = B('Keep it still', () => { commit(); doc.still = true; doc.aim = false; touched(); pick(-1); ui(); });
    if (doc.still && !doc.seen.length) return ['This text stays still. Drag it anywhere.', [B('Make it track something', () => { commit(); doc.still = false; touched(); ui(); })]];
    if (doc.lost != null) return [doc.halt ? `Stopped at ${clock(doc.lost)}. Carry on from here, or end it.` : `Lost it at ${clock(doc.lost)}. Move the ${it} back onto it, then keep tracking.`, [B('Keep tracking', follow, 1), B('End it here', () => { commit(); doc.to = Math.max(doc.from + 0.1, T); doc.lost = null; touched(); ui(); })]];
    if (fixing) return [`Move the ${it} to the right spot. Tracking restarts from this moment.`, [B('Track from here', follow, 1), B('Cancel', () => { fixing = false; ui(); })]];
    if (aiming()) return ['Now click what the text should stick to, or drag a box around it.', [stay]];
    if (!doc.seen.length) return [cover() ? 'Drag to adjust it, then track it through the video.' : 'Drag the text or the orange frame to adjust, then track it.', [B('Track it', follow, 1), ...(cover() ? [] : [stay])]];
    return ['Tracked. Play to check it, or track something else.', [B(cover() ? 'Track another' : 'Add another', () => choose(doc.kind), 1), B('Fix from here', () => { video.pause(); const s = cover() ? textAt(T) : between(doc.seen, T); doc.box.x = s.x; doc.box.y = s.y; fixing = true; ui(); })]];
  }
  if (doc.mode === 'drag') return n > 1
    ? ['Recorded. Play to check it. To redo a part, move to where it starts.', [B('Record from here', arm, 1), B('Add another', () => choose(doc.kind))]]
    : [`Drag the ${noun()} to where it should start, then press Record.`, [B('Record', arm, 1)]];
  const i = near(), go = d => { const p = d > 0 ? doc.pts.find(p => p.t > T + 0.6 / fps) : doc.pts.findLast(p => p.t < T - 0.6 / fps); if (p) seek(p.t + 0.0005); ui(); };
  if (!n) return [`Drag the ${noun()} to where it should be at this moment.`, [B('Set a point here', () => { const p = textAt(T); moveText(p.x, p.y, 'pt' + T); ui(); }, 1)]];
  const nav = n > 1 ? [B('Previous', () => go(-1)), B('Next', () => go(1))] : [];
  return [n < 2 ? `First point set. Now move along the timeline and drag the ${noun()} to its next spot.` : i >= 0 ? `Point ${i + 1} of ${n}. Drag the ${noun()} to change it.` : `Drag the ${noun()} to add a point at this moment.`,
    [...nav, i >= 0 ? B('Delete point', () => { commit(); const p = doc.pts.splice(i, 1)[0]; if (!doc.pts.length) { doc.x = p.x; doc.y = p.y; } touched(); ui(); }) : B('Set a point here', () => { const p = textAt(T); moveText(p.x, p.y, 'pt' + T); ui(); }, 1)]];
}
let lastGuide = '';
function coach() {
  const [say, acts] = guide(), sig = say + acts.map(a => a.t) + (doc.kind === 'none' || tool ? '' : title(doc) + doc.kind);
  coachBar();
  coach.acts = acts;
  if (sig === lastGuide) return;
  lastGuide = sig; $('say').textContent = say;
  const who = $('who'); who.hidden = doc.kind === 'none' || !!tool; if (!who.hidden) { who.className = doc.kind === 'text' ? 'text' : ''; who.querySelector('use').setAttribute('href', '#i-' + doc.kind); who.querySelector('span').textContent = title(doc); }
  const had = $('acts').contains(document.activeElement);
  $('acts').replaceChildren(...acts.map((a, i) => { const b = document.createElement('button'); b.className = 'btn ' + (a.go ? 'go' : 'plain'); b.textContent = a.t; b.onclick = () => coach.acts[i]?.f(); return b; }));
  if (had) ($('acts').firstChild || over).focus({ preventScroll: true });
}
function coachBar() { $('bar').hidden = phase !== 'following'; $('bar').firstChild.style.width = progress * 100 + '%'; }
let toastTimer;
function toast(msg, undo) {
  $('toast').textContent = msg; $('toast').hidden = false;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { $('toast').hidden = true; travel(past, future); }; $('toast').append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').hidden = true), 6000); }

/* ---------- Timeline ---------- */
const ICON = { play: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M5 2.500v15L17.500 10z"/></svg>', pause: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M4 3h4.500v14H4zM11.500 3H16v14h-4.500z"/></svg>' };
let lastClock = '';
function showTime() {
  const c = clock(T);
  if (c !== lastClock) { lastClock = c; $('clock').innerHTML = c + ' <span>/ ' + clock(dur) + '</span>'; }
  $('head').style.left = (T / dur) * 100 + '%'; $('head').setAttribute('aria-valuenow', T.toFixed(1)); $('head').setAttribute('aria-valuemax', dur.toFixed(1)); $('head').setAttribute('aria-valuetext', c);
  if (video.paused && phase !== 'following') { coach(); if (doc.mode === 'points') marks(); }
}
function marks() {
  const el = $('lanes').querySelector('.marks'); if (!el) return;
  const p = doc.pts, pc = t => (t / dur) * 100 + '%', i = near();
  if (doc.dense) el.innerHTML = p.length > 1 ? `<u style="left:${pc(Math.max(p[0].t, doc.from))};width:${pc(Math.max(0, Math.min(p[p.length - 1].t + 1 / fps, doc.to) - Math.max(p[0].t, doc.from)))}"></u>` : '';
  else el.innerHTML = p.map((q, j) => `<i class="${j === i ? 'on' : ''}" style="left:${pc(q.t)}"></i>`).join('');
}
function timeAt(e) { const r = $('tl').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * dur; }
let scrub = null, grab = 0, wait = null, moveTo = 0;
$('tl').addEventListener('pointerdown', e => {
  if (!ready || e.button || scrub || phase === 'following' || phase === 'recording') return;
  if (e.target.closest('.lbin')) return;
  const g = e.target.closest('.grip'), l = e.target.closest('.lane'); video.pause();
  $('tl').setPointerCapture(e.pointerId); scrub = g ? g.dataset.e : 'time'; grab = 0; wait = null;
  if (l && +l.dataset.i !== proj.sel) { if (e.target.closest('.span')) { pick(+l.dataset.i); ui(); } wait = e.clientX; } // a click picks the object, a sideways drag moves through the video
  else if (g) { commit(); g.focus({ preventScroll: true }); }
  else if (e.target.closest('#head')) { const r = $('tl').getBoundingClientRect(); grab = r.left + (T / dur) * r.width - e.clientX; $('head').classList.add('held'); } // keep hold of the exact spot that was grabbed
  else goTo(e);
  e.preventDefault();
});
function goTo(e) {
  let t = timeAt({ clientX: e.clientX + grab });
  if (!doc.dense) { const px = dur / $('tl').clientWidth, p = doc.pts.find(p => Math.abs(p.t - t) < 7 * px); if (p) t = p.t + 0.0005; } // snap to set points
  seek(t);
}
$('tl').addEventListener('pointermove', e => {
  if (!scrub) return;
  if (wait !== null) { if (Math.abs(e.clientX - wait) < 5) return; wait = null; }
  if (!moveTo) moveTo = requestAnimationFrame(() => { moveTo = 0; if (scrub === 'time') goTo(slide.e); else if (scrub) trim(scrub, timeAt(slide.e)); }); // once per screen refresh keeps it smooth
  slide.e = { clientX: e.clientX };
});
const slide = { e: null };
for (const n of ['pointerup', 'pointercancel']) $('tl').addEventListener(n, e => {
  if (!scrub) return;
  if (moveTo) { cancelAnimationFrame(moveTo); moveTo = 0; if (wait === null) scrub === 'time' ? goTo(e) : trim(scrub, timeAt(e)); }
  scrub = wait = null; $('head').classList.remove('held'); ui();
});
function trim(id, t) { if (id === 'from') doc.from = clamp(t, 0, doc.to - 0.1); else doc.to = clamp(t, doc.from + 0.1, dur); touched(); seek(doc[id]); lanes(); marks(); }
$('lanes').addEventListener('keydown', e => {
  const g = e.target.closest('.grip');
  if (g) { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); commit(g.dataset.e); trim(g.dataset.e, doc[g.dataset.e] + d * (e.shiftKey ? 1 : 1 / fps)); }
});
$('lanes').addEventListener('click', e => {
  const l = e.target.closest('.lane'), i = l && +l.dataset.i;
  if (e.target.closest('.lbin')) removeAt(i); else if (l && e.target.closest('.nm') && i !== proj.sel && phase === 'idle') { pick(i); ui(); }
});
let laneKey = '';
function lanes() { // one bar per object
  const key = proj.sel + proj.items.map(d => d.kind).join();
  if (key !== laneKey) {
    laneKey = key;
    const grip = (e, l) => `<div class="grip" data-e="${e}" role="slider" tabindex="0" aria-label="${l}"></div>`;
    $('lanes').innerHTML = proj.items.map((d, i) => `<div class="lane ${d.kind === 'text' ? 'text' : ''} ${i === proj.sel ? 'on' : ''}" data-i="${i}"><div class="span"><button class="nm"><svg class="ic"><use href="#i-${d.kind}"/></svg><span></span><em></em></button><button class="lbin"><svg class="ic"><use href="#i-bin"/></svg></button>${i === proj.sel ? grip('from', 'Appears at') + grip('to', 'Disappears at') : ''}</div>${i === proj.sel ? '<div class="marks"></div>' : ''}</div>`).join('');
    if (!proj.items.length) $('lanes').innerHTML = '<p>Everything you add gets its own bar here.</p>';
    const on = $('lanes').querySelector('.on'); if (on) $('lanes').scrollTop = Math.max(0, Math.min(on.offsetTop, Math.max($('lanes').scrollTop, on.offsetTop + on.offsetHeight - $('lanes').clientHeight)));
  }
  if (!proj.items.length) return;
  [...$('lanes').children].forEach((l, i) => {
    const d = proj.items[i], sp = l.firstElementChild; sp.style.left = (d.from / dur) * 100 + '%'; sp.style.width = ((d.to - d.from) / dur) * 100 + '%';
    sp.querySelector('span').textContent = title(d); sp.querySelector('em').textContent = status(d); sp.querySelector('.lbin').setAttribute('aria-label', 'Delete ' + title(d));
    for (const g of l.querySelectorAll('.grip')) { const v = d[g.dataset.e]; g.setAttribute('aria-valuemin', 0); g.setAttribute('aria-valuemax', dur.toFixed(1)); g.setAttribute('aria-valuenow', v.toFixed(1)); g.setAttribute('aria-valuetext', clock(v)); }
  });
}
async function filmstrip(id) {
  const c = $('strip'), r = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
  c.width = w * r; c.height = h * r;
  try {
    const m = await openMedia(); if (id !== loadId || !(await m.track.canDecode())) return;
    const tw = Math.max(24, h * W / H), n = Math.ceil(w / tw), g = c.getContext('2d');
    const at = Array.from({ length: n }, (_, i) => clamp(((i + 0.5) * tw / w) * dur, 0, dur - 0.05));
    let i = 0;
    for await (const s of new m.MB.VideoSampleSink(m.track).samplesAtTimestamps(at)) { if (id !== loadId) { s?.close(); return; } if (s) { s.draw(g, i * tw * r, 0, tw * r - r, h * r); s.close(); } i++; }
  } catch (e) { console.warn('No filmstrip:', e); }
}

/* ---------- Side panel ---------- */
$('font').innerHTML = FONTS.map((f, i) => `<option value="${i}">${f[0]}</option>`).join('');
LOOKS.forEach(([color, behind, back], i) => {
  const b = document.createElement('button'); b.setAttribute('aria-label', 'Style ' + (i + 1));
  b.innerHTML = '<canvas width="88" height="88"></canvas>'; b.onclick = () => { commit(); Object.assign(doc, { color, behind, back }); touched(); ui(); }; $('looks').append(b);
});
function showTurn() { for (const id of ['turn1', 'turn2']) { const e = $(id); e.value = doc.rot; e.style.setProperty('--p', (doc.rot + 180) / 3.6 + '%'); e.nextElementSibling.textContent = Math.round(doc.rot) + '°'; e.nextElementSibling.disabled = !doc.rot; } }
for (const id of ['turn1', 'turn2']) {
  $(id).addEventListener('input', () => { commit('turn'); const v = +$(id).value; doc.rot = Math.abs(v) < 4 ? 0 : v; touched(); ui(); });
  $(id).nextElementSibling.onclick = () => { commit(); doc.rot = 0; touched(); ui(); };
}
function drawLooks() {
  [...$('looks').children].forEach((b, i) => { const g = b.firstChild.getContext('2d'), [color, behind, back] = LOOKS[i]; g.clearRect(0, 0, 88, 88);
    g.font = `800 36px Rubik, sans-serif`; g.textAlign = 'center'; g.lineJoin = 'round'; if (behind === 'box') { g.fillStyle = back; g.beginPath(); g.roundRect(8, 18, 72, 52, 8); g.fill(); } else { g.strokeStyle = back; g.lineWidth = 8; g.strokeText('Aa', 44, 57); } g.fillStyle = color; g.fillText('Aa', 44, 57); });
}
function set(id, ev, key, read) { $(id).addEventListener(ev, () => { commit(id); doc[key] = read($(id)); touched(); if (id === 'font') loadFont(); ui(); }); }
set('text', 'input', 'text', e => e.value); set('font', 'change', 'font', e => +e.value); set('size', 'input', 'size', e => +e.value);
set('color', 'input', 'color', e => e.value); set('back2', 'input', 'back', e => e.value); set('smooth', 'input', 'smooth', e => +e.value); set('grow', 'change', 'grow', e => e.checked);
set('level', 'input', 'level', e => +e.value); set('fill', 'input', 'fill', e => e.value);
for (const [id, key, num] of [['behind', 'behind'], ['speed', 'speed', 1], ['kind', 'kind'], ['shape', 'shape']]) $(id).addEventListener('click', e => { const v = e.target.dataset.v; if (!v) return; commit(); doc[key] = num ? +v : v; touched(); ui(); });
$('mode').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v || v === doc.mode || phase === 'following' || phase === 'recording') return;
  commit(); video.pause(); phase = 'idle'; fixing = false; doc.lost = null; doc.mode = v;
  if (v === 'points' && doc.dense && doc.pts.length > 1) { simplify(); toast(`Its path is now ${doc.pts.length} points you can edit. Undo brings the original back.`); }
  if (v === 'points') doc.seen = [];
  if (v === 'follow' && cover() && !doc.seen.length) { const p = textAt(T); doc.box.x = p.x; doc.box.y = p.y; }
  touched(); ui();
});
// Adding: pick a tool, then click or draw on the video. Nothing lands on top of anything unless it's put there.
function choose(kind) {
  if (!ready || phase === 'following' || phase === 'recording') return;
  if (tool === kind) { tool = pen = null; return ui(); }
  video.pause(); pick(-1); tool = kind; ui();
}
function place(kind, b) {
  commit(); tool = pen = null;
  const d = fresh(kind, dur); d.n = Math.max(0, ...proj.items.filter(o => cover(o) === cover(d)).map(o => o.n)) + 1;
  d.x = b.x; d.y = b.y; Object.assign(d.box, kind === 'text' ? plainBox() : { x: b.x, y: b.y, w: b.w, h: b.h });
  proj.items.push(d); pick(proj.items.length - 1); touched(); ui();
  if (kind === 'text') { loadFont(); if (matchMedia('(hover:hover)').matches) { $('text').focus({ preventScroll: true }); $('text').select(); } }
}
function freeSpot(kind) { // the emptiest place nearest the middle
  const b = kind === 'text' ? { w: 0.36, h: 0.14 } : plainBox(), w = over.clientWidth, h = over.clientHeight; let best = null;
  for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
    const x = b.w / 2 + 0.03 + (0.94 - b.w) * i / 6, y = b.h / 2 + 0.03 + (0.94 - b.h) * j / 6; let v = Math.hypot(x - 0.5, y - 0.5) * 0.01;
    for (const o of outlines.values()) if (o) v += Math.max(0, (b.w * w + o.w) / 2 + 8 - Math.abs(x * w - o.x)) * Math.max(0, (b.h * h + o.h) / 2 + 8 - Math.abs(y * h - o.y)) / (w * h) * 100;
    if (!best || v < best.v) best = { x, y, w: b.w, h: b.h, v };
  }
  return best;
}
function removeAt(i) {
  const d = proj.items[i]; if (!d || phase === 'following' || phase === 'recording') return;
  hold = null; commit(); video.pause(); proj.items.splice(i, 1); hovered = null; phase = 'idle';
  pick(i === proj.sel ? -1 : proj.sel > i ? proj.sel - 1 : proj.sel); touched(); ui(); toast(`Deleted ${d.kind === 'text' ? 'the text' : title(d)}.`, true);
}
const remove = () => removeAt(proj.sel);
$('list').addEventListener('click', e => { const l = e.target.closest('li'); if (!l) return; const i = +l.dataset.i; if (e.target.closest('.lbin')) removeAt(i); else { pick(i); ui(); } });
$('allObj').onclick = () => { phase = 'idle'; pick(-1); ui(); };
$('rail').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.add; if (k) choose(k); });
$('del').onclick = $('bin').onclick = () => { remove(); over.focus({ preventScroll: true }); };
$('clear').onclick = () => { commit(); const p = textAt(T); Object.assign(doc, { x: p.x, y: p.y, pts: [], seen: [], dense: true }); if (cover()) { doc.box.x = p.x; doc.box.y = p.y; } doc.lost = null; fixing = false; phase = 'idle'; touched(); ui(); };
async function loadFont() { const [, f, w] = FONTS[doc.font]; try { await document.fonts.load(`${w} 40px "${f}"`, doc.text || 'A'); } catch {} draw(); }
const loadFonts = () => Promise.all(proj.items.filter(d => d.kind === 'text').map(d => document.fonts.load(`${FONTS[d.font][2]} 40px "${FONTS[d.font][1]}"`, d.text || 'A').catch(() => {}))).then(draw);
const HOW = { follow: ['The text sticks to something in the video.', 'The cover sticks to something in the video.'], drag: ['Move the text by hand while the video plays.', 'Move the cover by hand while the video plays.'], points: ['Place the text at a few moments. The gaps fill in.', 'Place the cover at a few moments. The gaps fill in.'] };

function ui() {
  const busy = phase === 'following' || phase === 'recording', c = cover(), has = doc.kind !== 'none';
  const v = (id, x) => { if ($(id).value !== String(x)) $(id).value = x; };
  for (const k of ['text', 'font', 'size', 'color', 'smooth', 'level', 'fill']) v(k, doc[k]);
  v('back2', doc.back); $('grow').checked = doc.grow; $('levelOut').textContent = doc.level;
  for (const r of document.querySelectorAll('#panel input[type=range]')) r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
  showTurn();
  for (const id of ['mode', 'behind', 'speed', 'kind', 'shape']) for (const b of $(id).children) { b.setAttribute('aria-pressed', b.dataset.v == doc[id]); b.disabled = busy; }
  $('props').hidden = !has; $('none').hidden = has; $('del').hidden = !has; $('kindName').textContent = has ? title(doc) : 'Objects'; $('allObj').hidden = !has;
  if (!has) { $('hint').hidden = !!proj.items.length; $('list').innerHTML = proj.items.map((d, i) => `<li data-i="${i}"><button class="pickit ${d.kind === 'text' ? 'text' : ''}"><svg class="ic"><use href="#i-${d.kind}"/></svg><span></span><small></small></button><button class="lbin"><svg class="ic"><use href="#i-bin"/></svg></button></li>`).join(''); [...$('list').children].forEach((l, i) => { const d = proj.items[i]; l.querySelector('span').textContent = title(d); l.querySelector('small').textContent = status(d); l.querySelector('.lbin').setAttribute('aria-label', 'Delete ' + title(d)); }); }
  $('bin').setAttribute('aria-label', 'Delete ' + title(doc)); document.body.classList.toggle('placing', !!tool);
  $('kindIcon').style.display = has ? '' : 'none'; if (has) $('kindIcon').firstElementChild.setAttribute('href', '#i-' + doc.kind);
  $('modeSay').textContent = HOW[doc.mode][+c]; $('textLook').hidden = c; $('coverLook').hidden = !c;
  $('rowLevel').hidden = doc.kind === 'block'; $('rowFill').hidden = doc.kind !== 'block'; $('weak').hidden = doc.kind === 'block' || doc.level > 5;
  $('rowSpeed').hidden = doc.mode !== 'drag'; $('fine').hidden = doc.mode === 'points'; $('rowGrow').hidden = doc.mode !== 'follow'; $('clear').hidden = !doc.pts.length;
  $('clear').disabled = phase !== 'idle'; $('lblBack').hidden = doc.behind === 'none'; $('del').disabled = busy;
  for (const b of $('rail').children) if (b.dataset.add) { b.disabled = !ready || busy; b.setAttribute('aria-pressed', tool === b.dataset.add); }
  const icon = video.paused ? 'play' : 'pause'; if ($('play').dataset.i !== icon) { $('play').dataset.i = icon; $('play').innerHTML = ICON[icon]; $('play').setAttribute('aria-label', icon === 'play' ? 'Play' : 'Pause'); }
  $('play').disabled = !ready || phase !== 'idle'; $('back').disabled = $('fwd').disabled = !ready || phase === 'following' || phase === 'recording';
  $('undo').disabled = !past.length || busy; $('redo').disabled = !future.length || busy; $('save').disabled = !ready || busy;
  lanes(); marks(); lastClock = ''; showTime(); coach(); draw();
}
$('play').onclick = play; $('back').onclick = () => frame(-1); $('fwd').onclick = () => frame(1);
$('undo').onclick = () => travel(past, future); $('redo').onclick = () => travel(future, past);
addEventListener('keydown', e => {
  if ($('dlg').open || $('ask').open) return;
  if (e.key === 'Escape' && hold && phase !== 'recording') { hold = null; pen = null; }
  if (e.key === 'Escape' && phase === 'following') return void (job.stop = true);
  const el = e.target, typing = /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/radio|checkbox/.test(el.type));
  if ((e.ctrlKey || e.metaKey) && !typing && /^[zy]$/i.test(e.key)) { e.preventDefault(); return e.shiftKey || e.key.toLowerCase() === 'y' ? travel(future, past) : travel(past, future); }
  if (typing && e.key === 'Escape') return void el.blur();
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape' && phase === 'armed') { phase = 'idle'; return ui(); }
  if (e.key === 'Escape' && phase === 'idle') { if (tool) tool = pen = null; else if (fixing) fixing = false; else pick(-1); return ui(); }
  if (e.key === ' ' && !/^(BUTTON|INPUT)$/.test(el.tagName)) { e.preventDefault(); return play(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !el.closest('button')) { e.preventDefault(); return remove(); }
  const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!a || !ready || el.type === 'range') return;
  if (el === over) { if (phase !== 'idle') return; e.preventDefault(); if (doc.kind === 'none') return; video.pause(); const k = e.shiftKey ? 0.05 : 0.005;
    if (cover() && armedBox()) { commit('nudge'); doc.box.x = clamp(doc.box.x + a[0] * k, 0, 1); doc.box.y = clamp(doc.box.y + a[1] * k, 0, 1); follower(); touched(); }
    else { const p = textAt(T); moveText(p.x + a[0] * k, p.y + a[1] * k, 'nudge'); }
    ui(); }
  else if (a[0]) { e.preventDefault(); frame(a[0]); }
});

/* ---------- Opening a video ---------- */
function fit() {
  const s = $('stage'), pad = s.clientWidth < 600 ? 0 : 16, k = Math.min((s.clientWidth - pad * 2) / W, (s.clientHeight - pad * 2) / H), w = Math.round(W * k), h = Math.round(H * k);
  Object.assign($('fit').style, { width: w + 'px', height: h + 'px', left: (s.clientWidth - w) / 2 + 'px', top: (s.clientHeight - h) / 2 + 'px' }); draw();
}
const roStage = new ResizeObserver(fit); roStage.observe($('stage'));
let stripTimer; const roStrip = new ResizeObserver(() => { clearTimeout(stripTimer); stripTimer = setTimeout(() => ready && filmstrip(loadId), 250); }); roStrip.observe($('tl'));

async function load(blob, name, opts = {}) {
  if (phase === 'following') job.stop = true;
  const id = ++loadId; ready = false; phase = 'idle'; media = null; tool = pen = null; fixing = false; past = []; future = [];
  file = blob; isSample = !!opts.sample; video.pause();
  if (video.src) URL.revokeObjectURL(video.src);
  $('name').textContent = isSample ? 'Sample clip. Try it, then open your own.' : name; fileName = name;
  $('say').textContent = 'Opening ' + (isSample ? 'the sample clip' : name) + '…'; lastGuide = ''; $('acts').replaceChildren(); $('drop').hidden = true; $('toast').hidden = true;
  video.src = URL.createObjectURL(blob);
  try {
    await new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(new Error('unplayable')); setTimeout(() => (video.readyState ? ok() : no(new Error('slow'))), 20000); });
    if (!video.videoWidth) throw new Error('nopicture');
  } catch (e) {
    if (id !== loadId) return;
    $('say').textContent = 'Choose another video to carry on.'; $('drop').hidden = false; $('dropTitle').textContent = 'This video won’t open';
    $('dropText').textContent = 'Your browser can’t play this file. MP4 files in the common H.264 format work everywhere. iPhone clips (HEVC) often need Safari, or Chrome on a newer computer.';
    return;
  }
  if (id !== loadId) return;
  W = video.videoWidth; H = video.videoHeight;
  if (!isFinite(video.duration)) { video.currentTime = 1e7; await new Promise(r => { video.addEventListener('seeked', r, { once: true }); setTimeout(r, 4000); }); dur = isFinite(video.duration) ? video.duration : video.currentTime; }
  else dur = video.duration;
  fps = 30;
  try { const m = await openMedia(), st = await m.track.computePacketStats(120); if (st.averagePacketRate > 1) fps = clamp(st.averagePacketRate, 5, 240); } catch (e) { console.warn(e); }
  if (id !== loadId) return;
  still0.width = 1; proj = { items: [], sel: -1 };
  if (opts.doc) restore(typeof opts.doc === 'string' ? opts.doc : JSON.stringify(opts.doc)); else pick(-1);
  for (const d of proj.items) { d.to = Math.min(d.to, dur); d.from = Math.min(d.from, d.to - 0.1); }
  ready = true; T = 0; $('over').style.visibility = '';
  touched(); fit(); seek(opts.t || 0); ui(); loadFonts(); filmstrip(id);
  if (!isSample && !opts.restored) store('video', { blob, name });
}
// Check a file before letting go of what's open, so a wrong pick never costs anyone their work.
const canPlay = blob => new Promise(ok => {
  const v = document.createElement('video'), url = URL.createObjectURL(blob), end = r => { clearTimeout(t); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); ok(r); };
  const t = setTimeout(() => end(v.readyState > 0 && v.videoWidth > 0), 20000);
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.onloadeddata = () => end(v.videoWidth > 0); v.onerror = () => end(false); v.src = url;
});
let opening = 0;
async function openFile(f) {
  if (!f || $('dlg').open) return;
  if (phase === 'following' || phase === 'recording') return toast('Finish or stop what’s running first, then open another video.');
  const id = ++opening;
  if (ready) {
    toast('Opening ' + f.name + '…');
    const ok = f.size > 0 && (await canPlay(f)); if (id !== opening) return;
    if (!ok) return toast(/^video\//.test(f.type) || /\.(mp4|mov|webm|m4v|mkv)$/i.test(f.name) ? `Your browser can’t open ${f.name}. Try converting it to MP4 (H.264). Your current video is still here.` : `${f.name} isn’t a video. Pick an MP4, MOV or WebM file.`);
    $('toast').hidden = true;
    if (proj.items.length && !isSample && !(await ask('Replace the current video?', `Your ${proj.items.length === 1 ? 'object' : proj.items.length + ' objects'} on ${fileName} will be removed. Save the video first if you want to keep it.`, 'Replace it'))) return;
    if (id !== opening) return;
  }
  load(f, f.name);
}
function ask(head, body, yes) {
  const d = $('ask'); if (d.open) d.close();
  $('askHead').textContent = head; $('askBody').textContent = body; $('askYes').textContent = yes; d.returnValue = ''; d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'yes'), { once: true }));
}
$('askYes').onclick = () => $('ask').close('yes'); $('askNo').onclick = () => $('ask').close('');
$('open').onclick = $('open2').onclick = () => $('file').click();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
const hasFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', e => { if (!hasFile(e)) return; e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => { if (!hasFile(e)) return; e.preventDefault(); document.body.classList.remove('over'); openFile(e.dataTransfer.files[0]); });

/* ---------- Pick up where you left off (kept only in this browser) ---------- */
let dbp; const db = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open('motion-tracker', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
async function store(k, v) { try { const d = await db(); await new Promise((ok, no) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = () => no(t.error); }); } catch (e) { console.warn('Not kept:', e); } }
async function recall(k) { try { const d = await db(); return await new Promise(ok => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch { return null; } }
let saveTimer; const keepNow = () => { clearTimeout(saveTimer); saveTimer = 0; store('doc', { name: fileName, size: file.size, doc: snap() }); };
function saveSoon() { if (isSample || !ready) return; clearTimeout(saveTimer); saveTimer = setTimeout(keepNow, 600); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (phase === 'recording') { hold = null; stopRecording(); } if (saveTimer) keepNow(); } });

/* ---------- Saving the finished video ---------- */
let conv = null, result = null, turnNo = 0; // turnNo marks which save is current, so a cancelled one can't answer for the next
const even = n => Math.max(2, Math.round(n / 2) * 2);
async function makeVideo(me) {
  const { MB, input, track } = await openMedia();
  let w = even(W), h = even(H), codec = await MB.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h });
  if (!codec || (codec !== 'avc' && Math.max(w, h) > 1920)) { // too big for this device's encoder: make it full HD instead
    const k = Math.min(1, 1920 / Math.max(W, H)), c = await MB.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: even(W * k), height: even(H * k) });
    if (c) { codec = c; w = even(W * k); h = even(H * k); }
  }
  if (!codec) throw new Error('This browser can’t make videos. A current version of Chrome, Edge, Safari or Firefox can.');
  if (!(await track.canDecode())) throw new Error('This browser can play the file but can’t read its frames. Converting it to MP4 (H.264) first will fix that.');
  await loadFonts();
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; const g = canvas.getContext('2d', { alpha: false });
  const audio = await input.getPrimaryAudioTrack(), aopt = {};
  if (audio) { const c = audio.codec ?? (await audio.getCodec?.()); if (!['aac', 'mp3'].includes(c) && (await MB.canEncodeAudio('aac'))) aopt.codec = 'aac'; }
  const output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
  const cv = await MB.Conversion.init({ input, output, tracks: 'primary', audio: aopt,
    video: { codec, forceTranscode: true, quality: MB.QUALITY_VERY_HIGH, allowTransformationMetadata: false, processedWidth: w, processedHeight: h,
      process: s => { s.draw(g, 0, 0, w, h); drawAll(g, w, h, s.timestamp, canvas, w, h); return canvas; } } });
  if (me !== turnNo) return null;
  conv = cv;
  if (!cv.isValid) throw new Error('This file’s format can’t be turned into an MP4 here.');
  cv.onProgress = p => { if (me !== turnNo) return; $('ebar').firstElementChild.style.width = p * 100 + '%'; $('dt').textContent = `Making your video, ${Math.round(p * 100)}%`; };
  await cv.execute();
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), silent: !!audio && cv.discardedTracks.some(d => d.track === audio), codec, w, h };
}
// Some characters aren't allowed in file names, and one of them would lose the .mp4 ending.
const outName = () => ((fileName || '').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim().slice(0, 120) || 'video') + '-edited.mp4';
function endDialog() { turnNo++; conv?.cancel().catch(() => {}); conv = null; const r = $('result'); r.pause(); if (r.src) { URL.revokeObjectURL(r.src); r.removeAttribute('src'); r.load(); } result = null; }
$('save').onclick = async () => {
  if (phase === 'armed') phase = 'idle';
  tool = pen = null; video.pause(); ui();
  if (!proj.items.some(d => cover(d) || d.text.trim())) return toast('Nothing to save yet. Add text or a cover first.');
  const me = ++turnNo; result = null;
  $('dt').textContent = 'Making your video'; $('dp').textContent = 'Every frame is being redrawn with your objects. Keep this page open.'; $('dclose').textContent = 'Cancel';
  $('ebar').hidden = false; $('ebar').firstElementChild.style.width = '0'; $('result').hidden = $('dsave').hidden = true; $('dlg').showModal();
  try {
    const r = await makeVideo(me); if (!r || me !== turnNo) return;
    result = r; conv = null; $('dt').textContent = 'Your video is ready';
    const and = l => l.map(title).join(', ').replace(/, ([^,]*)$/, ' and $1'), stuck = proj.items.filter(d => cover(d) && d.lost == null && d.mode === 'follow' && !d.pts.length), gone = proj.items.filter(d => cover(d) && d.lost != null);
    $('dp').textContent = (stuck.length ? `${and(stuck)} ${stuck.length > 1 ? 'aren’t tracked, so they stay' : 'isn’t tracked, so it stays'} in one spot. ` : '') + (gone.length ? `${and(gone)} lost track part way, so check that nothing shows. ` : '') + `${r.w} × ${r.h}, ${(r.blob.size / 1e6).toFixed(1)} MB.` + (r.silent ? ' The sound couldn’t be copied from this file.' : '') + (r.codec !== 'avc' ? ' This browser saved it in a newer format, so an older player may not open it.' : '');
    $('result').src = URL.createObjectURL(r.blob); $('result').hidden = $('dsave').hidden = false; $('dsave').disabled = false;
  } catch (e) {
    if (me !== turnNo) return; console.error(e);
    $('dt').textContent = 'The video wasn’t made'; $('dp').textContent = e.message;
  }
  $('ebar').hidden = true; $('dclose').textContent = 'Close';
};
$('dsave').onclick = () => {
  if (!result) return;
  const a = document.createElement('a');
  a.href = $('result').src; a.download = outName(); a.click();
};
$('dclose').onclick = () => $('dlg').close(); $('dlg').addEventListener('close', endDialog);

/* ---------- Start ---------- */
document.fonts.load('800 36px Rubik', 'Aa').then(drawLooks, drawLooks);
(async () => {
  const kept = await recall('video');
  if (kept?.blob?.size) {
    const d = await recall('doc'), same = d && d.name === kept.name && d.size === kept.blob.size;
    try { await load(kept.blob, kept.name, { restored: true, doc: same ? d.doc : undefined }); if (ready) return toast('Picked up where you left off.'); } catch (e) { console.warn(e); }
  }
  try {
    const r = await fetch('sample.mp4'); if (!r.ok) throw new Error(r.status);
    const blob = new Blob([await r.arrayBuffer()], { type: 'video/mp4' });
    if (file && !isSample && ready) return;
    await load(blob, 'sample.mp4', { sample: true, doc: { to: 1e9, text: 'Out for delivery', x: 0.18, y: 0.63, size: 0.072, box: { x: 0.147, y: 0.8, w: 0.17, h: 0.18 } } });
  } catch (e) { console.warn(e); $('drop').hidden = false; $('say').textContent = 'Open a video to begin.'; }
})();
}
