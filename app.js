'use strict';
{
const $ = id => document.getElementById(id);
const LIB = ['./lib/mediabunny.min.mjs'];
const SPEECH = ''; // where the speech-to-text worker is. Empty = captions are typed by hand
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
// name, family, regular weight, bold weight, starts bold
const FONTS = [['Clean', 'Onest', 400, 700, 1], ['Heavy', 'Rubik', 500, 800, 1], ['Tall', 'Anton', 400, 700], ['Comic', 'Bangers', 400, 700], ['Handwritten', 'Caveat', 500, 700, 1], ['Classic', 'Lora', 400, 700, 1],
  ['Modern', 'Poppins', 500, 700, 1], ['Rounded', 'Fredoka', 400, 600, 1], ['Elegant', 'Playfair Display', 500, 800], ['Narrow', 'Oswald', 400, 700, 1], ['Marker', 'Permanent Marker', 400, 700], ['Script', 'Pacifico', 400, 700],
  ['Typewriter', 'Courier Prime', 400, 700, 1], ['Slab', 'Alfa Slab One', 400, 700], ['Stencil', 'Black Ops One', 400, 700], ['Pixel', 'Press Start 2P', 400, 700], ['Neon sign', 'Monoton', 400, 700], ['Spooky', 'Creepster', 400, 700], ['Blocky', 'Bungee', 400, 700]];
const weight = d => FONTS[d.font][(d.bold ?? !!FONTS[d.font][4]) ? 3 : 2];
const PLAIN = { bold: null, italic: false, under: false, caps: false, align: 'center', track: 0, lead: 1.16, edge: 0.17, shadow: 'none', shade: '#000000', backA: 1, round: 0.18, pad: 0.34, alpha: 1 };
const LOOKS = [
  { font: 0, color: '#ffffff', behind: 'box', back: '#10142b' }, { font: 0, color: '#10142b', behind: 'box', back: '#ffffff' }, { font: 1, color: '#ffffff', behind: 'edge', back: '#000000' }, { font: 1, color: '#ffe14a', behind: 'edge', back: '#000000' },
  { font: 0, color: '#ffffff', behind: 'box', back: '#000000', backA: 0.55, round: 0 }, { font: 1, color: '#ffffff', behind: 'box', back: '#d3202f', round: 0.6, pad: 0.42 }, { font: 6, color: '#ffffff', behind: 'none', shadow: 'soft' }, { font: 3, color: '#ff5a36', behind: 'edge', back: '#ffffff', shadow: 'hard', shade: '#10142b' },
  { font: 7, color: '#7df9ff', behind: 'none', shadow: 'glow', shade: '#00b7ff' }, { font: 12, color: '#1b1b1b', behind: 'box', back: '#f6efd9', round: 0 }, { font: 2, color: '#ffe14a', behind: 'none', shadow: 'hard', caps: true }, { font: 11, color: '#ff6fae', behind: 'edge', back: '#ffffff', edge: 0.24 }];
const NAMES = { text: 'Text', image: 'Picture', pixelate: 'Pixelate', blur: 'Blur', block: 'Block', zoom: 'Zoom', sound: 'Sound', captions: 'Captions' };
const label = d => d.kind === 'text' || d.kind === 'image'; // things you add, as opposed to covers that hide
const fresh = (kind, to) => ({ kind, text: 'Your text', pic: '', face: false, ...PLAIN, font: 0, size: kind === 'image' ? 0.26 : 0.09, color: '#ffffff', behind: 'box', back: '#10142b', level: 7, shape: 'oval', fill: '#000000',
  x: 0.5, y: kind === 'text' ? 0.3 : 0.5, from: 0, to, mode: 'follow', pts: [], dense: true, seen: [], box: { x: 0.5, y: kind === 'text' ? 0.55 : 0.5, w: 0.16, h: 0.16 },
  id: Math.random().toString(36).slice(2, 9), invert: false, gaps: [], refind: true, enter: 'none', leave: 'none', power: 2, how: 'mute', lines: [], spot: 'bottom', grow: kind !== 'text', aim: !label({ kind }), lost: null, halt: false, still: false, rot: 0, smooth: 0.25, speed: 0.5 });
let proj = { items: [], sel: -1, cut: { a: 0, b: 1 }, shape: { r: 0, x: 0.5, y: 0.5, on: '' } }, doc = fresh('none', 1), past = [], future = [], lastKey = '', lastAt = 0;
const cover = (d = doc) => d.kind === 'pixelate' || d.kind === 'blur' || d.kind === 'block'; // hides something
const boxy = (d = doc) => cover(d) || d.kind === 'zoom'; // sits exactly on what it tracks
const placeless = (d = doc) => d.kind === 'sound' || d.kind === 'captions'; // has times but nothing to drag on the video
let sizing = false, writing = null, lineSel = -1, hasSound = false;
function pick(i) { if (i >= 0) sizing = false; lineSel = -1; tool = pen = null; proj.sel = clamp(i, -1, proj.items.length - 1); doc = proj.items[proj.sel] || fresh('none', dur); fixing = false; if (phase === 'armed') phase = 'idle'; }
function restore(json) {
  const p = JSON.parse(json);
  proj = p.items ? p : { items: [{ ...fresh('text', dur), aim: true, ...p }], sel: 0 }; // projects from before there were several objects
  proj.items.forEach((d, i) => { d.aim ??= true; d.n ??= i + 1; d.rot ??= 0; const base = fresh(d.kind, dur); for (const k of ['id', 'invert', 'gaps', 'refind', 'enter', 'leave', 'power', 'how', 'lines', 'spot']) if (d[k] === undefined) d[k] = base[k]; for (const k in PLAIN) if (d[k] === undefined) d[k] = PLAIN[k]; });
  proj.cut ??= { a: 0, b: dur }; proj.cut.b = Math.min(proj.cut.b, dur); if (!(proj.cut.a < proj.cut.b)) proj.cut = { a: 0, b: dur };
  proj.shape ??= { r: 0, x: 0.5, y: 0.5, on: '' };
  pick(proj.sel);
}
const title = d => (d.kind === 'text' ? d.text.trim().replace(/\s+/g, ' ') || 'Text' : d.kind === 'captions' ? 'Captions' : `${d.face ? 'Face' : d.invert ? 'Focus' : d.kind === 'sound' ? (d.how === 'mute' ? 'Mute' : 'Bleep') : NAMES[d.kind]} ${d.n}`);
const status = d => (d.kind === 'sound' ? clock(d.to - d.from) : d.kind === 'captions' ? (d.lines.length ? d.lines.length + (d.lines.length === 1 ? ' line' : ' lines') : 'Empty') : d.lost != null ? (d.halt ? 'Stopped at ' : 'Lost at ') + clock(d.lost) : d.seen.length ? 'Tracked' : d.pts.length > 1 ? (d.dense ? 'Moved by hand' : d.pts.length + ' points') : d.mode === 'follow' && (boxy(d) || d.aim) ? 'Not tracked yet' : 'Stays still');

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
function touched() { smoothed.delete(doc); camPaths.delete(doc); saveSoon(); }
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
const lit = (t, d) => t >= d.from - 1e-3 && t <= d.to + 1e-3; // inside its bar
const shown = (t, d = doc) => lit(t, d) && !d.gaps?.some(g => t > g[0] + 1e-3 && t < g[1] - 1e-3); // gaps = stretches where the thing it tracks was out of sight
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
  const out = new Map(), holes = proj.items.filter(d => cover(d) && d.invert && shown(t, d) && !(d.lost != null && t > d.lost + 0.5 / fps)).map(d => { const p = place?.(d) || textAt(t, d), s = d.grow ? p.s : 1; return { x: p.x * w, y: p.y * h, w: d.box.w * w * s, h: d.box.h * h * s, rot: d.rot, shape: d.shape }; }); // what every Focus leaves clear
  for (const text of [false, true]) for (const d of text ? proj.items : [...proj.items].sort((a, b) => b.invert - a.invert)) {
    if (placeless(d) || label(d) !== text) continue;
    if (!shown(t, d)) { if (cover(d) && d.invert && lit(t, d)) drawCover(g, w, h, textAt(t, d), d, src, sw, sh, holes); continue; } // Focus with nothing in sight hides it all
    const p = place?.(d) || textAt(t, d);
    if (d.kind === 'zoom') { if (place && d === doc) out.set(d, { x: p.x * w, y: p.y * h, w: d.box.w * w * (d.grow ? p.s : 1), h: d.box.h * h * (d.grow ? p.s : 1), rot: 0 }); continue; }
    if (!text) { out.set(d, drawCover(g, w, h, p, d, src, sw, sh, holes)); continue; }
    const fx = place && video.paused ? null : entrance(t, d), e = fx ? { ...d, alpha: d.alpha * fx.a } : d;
    g.save(); if (fx) { g.translate(p.x * w, p.y * h + fx.y * h); g.scale(fx.s, fx.s); g.translate(-p.x * w, -p.y * h); }
    out.set(d, d.kind === 'image' ? drawPic(g, w, h, p, e) : drawText(g, w, h, p, e, !!place)); g.restore();
  }
  return out;
}
// How something looks while it arrives or leaves: a = opacity, s = size, y = how far down.
function entrance(t, d) {
  const T0 = Math.min(0.35, (d.to - d.from) / 2), i = clamp((t - d.from) / T0, 0, 1), o = clamp((d.to - t) / T0, 0, 1);
  if ((i >= 1 || d.enter === 'none') && (o >= 1 || d.leave === 'none')) return null;
  const r = { a: 1, s: 1, y: 0 }, soft = u => 1 - (1 - u) ** 3, bounce = u => 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2;
  for (const [how, u] of [[d.enter, i], [d.leave, o]]) {
    if (u >= 1) continue;
    if (how === 'fade') r.a *= u; else if (how === 'pop') { r.s *= Math.max(0.01, bounce(u)); r.a *= Math.min(1, u * 3); } else if (how === 'slide') { r.y += (1 - soft(u)) * 0.09; r.a *= u; }
  }
  return r;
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
const edgeOf = (g, o) => { if (o.shape === 'oval') g.ellipse(o.x, o.y, o.w / 2, o.h / 2, 0, 0, Math.PI * 2); else g.roundRect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h, Math.min(o.w, o.h) * 0.06); };
function drawCover(g, w, h, p, d, src, sw, sh, holes) {
  const s = d.grow ? p.s : 1, cx = p.x * w, cy = p.y * h;
  let bw = d.box.w * w * s, bh = d.box.h * h * s, x = cx - bw / 2, y = cy - bh / 2;
  g.save();
  for (const o of d.invert ? holes : [{ x: cx, y: cy, w: bw, h: bh, rot: d.rot, shape: d.shape }]) {
    g.beginPath(); turn(g, o.x, o.y, o.rot); edgeOf(g, o); turn(g, o.x, o.y, -o.rot);
    if (d.invert) { g.rect(0, 0, w, h); g.clip('evenodd'); } else g.clip();
  }
  const long = d.invert ? Math.max(w, h) / 2.5 : Math.max(bw, bh), fx = sw / w, fy = sh / h, full = { x: cx, y: cy, w: bw, h: bh, rot: d.rot };
  ({ w: bw, h: bh } = around(full)); x = cx - bw / 2; y = cy - bh / 2; // a turned shape is filled from the upright area around it
  if (d.invert) { x = y = 0; bw = w; bh = h; } // focus: hide everything except the shape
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
  const px = d.size * Math.min(w, h) * (d.grow ? p.s : 1), fam = FONTS[d.font][1], lh = px * d.lead;
  g.save(); if (blank) g.globalAlpha = 0.55; else g.globalAlpha = d.alpha;
  g.font = `${d.italic ? 'italic ' : ''}${weight(d)} ${px}px "${fam}", system-ui, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  if ('letterSpacing' in g) g.letterSpacing = d.track * px + 'px';
  const say = blank ? 'Type your text' : d.caps ? d.text.toUpperCase() : d.text;
  const lines = wrap(g, say, w * 0.9 * (d.grow ? Math.max(p.s, 0.05) : 1) - px * 0.75), wide = lines.map(l => Math.max(0, g.measureText(l).width - ('letterSpacing' in g && l ? d.track * px : 0)));
  const m = g.measureText('Hx'), up = m.actualBoundingBoxAscent || px * 0.72, tw = Math.max(...wide), pad = d.behind === 'box' ? px * d.pad : px * 0.08;
  const bw = tw + pad * 2.2, bh = up + lh * (lines.length - 1) + pad * 2 + px * 0.06, x = p.x * w, y = p.y * h, top = y - bh / 2;
  turn(g, x, y, d.rot);
  // Canvas shadows ignore scaling, so measure in the real pixels of whatever is being drawn on.
  const mt = g.getTransform(), real = Math.hypot(mt.a, mt.b);
  const shade = on => { if (!on || d.shadow === 'none') { g.shadowColor = 'transparent'; return; } g.shadowColor = d.shade + (d.shadow === 'soft' ? 'b3' : ''); g.shadowBlur = { soft: 0.16, hard: 0, glow: 0.42 }[d.shadow] * px * real; g.shadowOffsetX = { soft: 0.03, hard: 0.075, glow: 0 }[d.shadow] * px * real; g.shadowOffsetY = { soft: 0.06, hard: 0.075, glow: 0 }[d.shadow] * px * real; };
  if (d.behind === 'box') { shade(true); const ga = g.globalAlpha; g.globalAlpha *= d.backA; g.fillStyle = d.back; g.beginPath(); g.roundRect(x - bw / 2, top, bw, bh, Math.min(bh / 2, px * d.round)); g.fill(); g.globalAlpha = ga; }
  const draw = (l, i, how) => { const lx = x - tw / 2 + (tw - wide[i]) * { left: 0, center: 0.5, right: 1 }[d.align], by = top + pad + up + px * 0.03 + i * lh; g[how](l, lx, by); if (d.under && l) { const uh = px * 0.065; how === 'fillText' ? g.fillRect(lx, by + px * 0.1, wide[i], uh) : g.strokeRect(lx, by + px * 0.1, wide[i], uh); } };
  shade(d.behind !== 'box');
  if (d.behind === 'edge') { g.strokeStyle = d.back; g.lineWidth = px * d.edge; lines.forEach((l, i) => draw(l, i, 'strokeText')); shade(false); }
  g.fillStyle = d.color; lines.forEach((l, i) => draw(l, i, 'fillText'));
  if (d.shadow === 'glow' && d.behind !== 'edge') lines.forEach((l, i) => draw(l, i, 'fillText'));
  g.restore();
  return { x, y, w: bw, h: bh, rot: d.rot };
}
/* Pictures. pic says which: "e:" an emoji, "s:" a built-in shape, "a:" a file the person added. */
const EMOJI = '😀 😂 😍 😎 🤔 😱 😭 🤯 🥳 😡 👍 👎 👏 🙌 💪 👀 🔥 ⭐ ❤️ 💯 ✅ ❌ ⚠️ 🎉 💰 🏆 👑 🚀 🐶 🐱 🍕 💥'.split(' ');
const star = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 21 : 50, a = i * Math.PI / 5 - Math.PI / 2; return `${50 + r * Math.cos(a)} ${52 + r * Math.sin(a)}`; }).join('L');
const SHAPES = { arrow: ['Arrow', 'M2 36H56V12L98 50 56 88V64H2z'], ring: ['Circle', 'M50 0a50 50 0 1 0 .01 0zM50 11a39 39 0 1 1-.01 0z'], frame: ['Frame', 'M0 0H100V100H0zM11 11V89H89V11z'], star: ['Star', `M${star}z`],
  heart: ['Heart', 'M50 92C-22 44 14-12 50 24 86-12 122 44 50 92z'], check: ['Check', 'M6 54 22 38 40 56 80 14 95 29 40 86z'], cross: ['Cross', 'M18 4 50 36 82 4 96 18 64 50 96 82 82 96 50 64 18 96 4 82 36 50 4 18z'], bubble: ['Speech bubble', 'M14 6H86Q98 6 98 18V58Q98 70 86 70H46L22 94V70H14Q2 70 2 58V18Q2 6 14 6z'] };
const paths = {}, assets = new Map(); // assets: id -> {c: the picture, name}
const shapeOf = k => (paths[k] ||= new Path2D(SHAPES[k][1]));
function drawPic(g, w, h, p, d) {
  const px = d.size * Math.min(w, h) * (d.grow ? p.s : 1), x = p.x * w, y = p.y * h, [k, id] = [d.pic[0], d.pic.slice(2)], a = k === 'a' && assets.get(id), wide = a ? a.c.width / a.c.height : 1;
  const bh = wide > 1 ? px / Math.sqrt(wide) * 1.15 : px, bw = bh * wide;
  g.save(); g.globalAlpha = d.alpha; turn(g, x, y, d.rot);
  if (a) { g.imageSmoothingQuality = 'high'; g.drawImage(a.c, x - bw / 2, y - bh / 2, bw, bh); }
  else if (k === 'e') { g.font = `${bh * 0.86}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#000'; const m = g.measureText(id); g.fillText(id, x, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2); }
  else if (k === 's' && SHAPES[id]) { g.translate(x - bw / 2, y - bh / 2); g.scale(bw / 100, bh / 100); g.fillStyle = d.fill; g.fill(shapeOf(id), 'evenodd'); }
  else { g.fillStyle = '#7f8aa8'; g.fillRect(x - bw / 2, y - bh / 2, bw, bh); } // the file has gone missing
  g.restore();
  return { x, y, w: bw, h: bh, rot: d.rot };
}
/* What part of the picture ends up in the saved video, as shares of the picture.
   The crop shape sets the base; zooms push in on top of it. */
const ease = u => u * u * (3 - 2 * u);
const camPaths = new WeakMap();
function camAt(d, t) { // where a camera following d should point: the path, made very smooth
  if (!d.pts.length) return { x: d.x, y: d.y };
  let c = camPaths.get(d);
  if (!c || c.p !== d.pts) {
    const p = d.pts, out = [], step = 0.1, a = p[0].t, b = p[p.length - 1].t, raw = [];
    for (let u = a; u <= b + step; u += step) raw.push(between(p, u, !d.dense));
    for (let i = 0; i < raw.length; i++) { let x = 0, y = 0, w = 0; for (let j = -9; j <= 9; j++) { const q = raw[clamp(i + j, 0, raw.length - 1)], g = Math.exp(-j * j / 32); x += q.x * g; y += q.y * g; w += g; } out.push({ t: a + i * step, x: x / w, y: y / w, s: 1 }); }
    camPaths.set(d, (c = { p, out }));
  }
  return between(c.out, t);
}
function baseView(t) {
  const { r, x, y, on } = proj.shape, a = W / H, cw = r && r < a ? r / a : 1, ch = r && r > a ? a / r : 1, o = on && proj.items.find(d => d.id === on), c = o ? camAt(o, t) : { x, y };
  return { cx: clamp(c.x, cw / 2, 1 - cw / 2), cy: clamp(c.y, ch / 2, 1 - ch / 2), w: cw, h: ch };
}
function viewAt(t) {
  const v = baseView(t);
  for (const d of proj.items) if (d.kind === 'zoom' && lit(t, d)) {
    const len = Math.min(0.6, (d.to - d.from) / 2), k = ease(Math.min(d.from <= 0.02 ? 1 : clamp((t - d.from) / len, 0, 1), d.to >= dur - 0.02 ? 1 : clamp((d.to - t) / len, 0, 1))), c = camAt(d, t), z = 1 + (d.power - 1) * k;
    v.cx += (c.x - v.cx) * k; v.cy += (c.y - v.cy) * k; v.w /= z; v.h /= z;
  }
  v.cx = clamp(v.cx, v.w / 2, 1 - v.w / 2); v.cy = clamp(v.cy, v.h / 2, 1 - v.h / 2);
  return { x: v.cx - v.w / 2, y: v.cy - v.h / 2, w: v.w, h: v.h };
}
const plainView = v => v.w > 0.999 && v.h > 0.999;
const hasCaptions = () => proj.items.find(d => d.kind === 'captions');
// Captions sit on the finished frame (x, y, w, h), so cropping and zooming never move them.
function drawCaptions(g, x, y, w, h, t) {
  const d = hasCaptions(); if (!d || !lit(t, d)) return;
  const l = d.lines.find(l => t >= l.a - 1e-3 && t < l.b); if (!l || !l.s.trim()) return;
  g.save(); g.translate(x, y); drawText(g, w, h, { x: 0.5, y: { top: 0.13, middle: 0.5, bottom: 0.87 }[d.spot], s: 1 }, { ...d, text: l.s, grow: false }); g.restore();
}
// Playing shows the finished look; paused shows the whole picture, with the part that's cut off dimmed.
function showView() {
  const fw = $('fit').clientWidth, fh = $('fit').clientHeight, playing = !video.paused && phase === 'idle', v = playing ? viewAt(T) : null, el = $('view').style, c = $('cap'), r = devicePixelRatio || 1;
  let out;
  if (v && !plainView(v)) {
    const k = Math.min(1 / v.w, 1 / v.h), ow = v.w * fw * k, oh = v.h * fh * k, ox = (fw - ow) / 2, oy = (fh - oh) / 2;
    el.transform = `translate(${ox - v.x * fw * k}px,${oy - v.y * fh * k}px) scale(${k})`; $('frame').style.clipPath = `inset(${oy}px ${ox}px)`; out = { x: ox, y: oy, w: ow, h: oh };
  } else { if (el.transform) { el.transform = ''; $('frame').style.clipPath = ''; } const b = baseView(T); out = { x: (b.cx - b.w / 2) * fw, y: (b.cy - b.h / 2) * fh, w: b.w * fw, h: b.h * fh }; }
  c.width = Math.round(fw * r); c.height = Math.round(fh * r); const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0);
  if (!playing && proj.shape.r) { g.fillStyle = '#0b0c10b0'; g.beginPath(); g.rect(0, 0, fw, fh); g.rect(out.x, out.y, out.w, out.h); g.fill('evenodd'); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(out.x + 0.75, out.y + 0.75, out.w - 1.5, out.h - 1.5); }
  drawCaptions(g, out.x, out.y, out.w, out.h, T);
  if (!playing && doc.kind === 'zoom' && lit(T, doc) && phase === 'idle') { const z = { ...doc }, b = baseView(T), q = textAt(T, z), vw = b.w / doc.power, vh = b.h / doc.power, zx = clamp(q.x, vw / 2, 1 - vw / 2), zy = clamp(q.y, vh / 2, 1 - vh / 2); g.setLineDash([7, 5]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect((zx - vw / 2) * fw, (zy - vh / 2) * fh, vw * fw, vh * fh); }
}
let box = null, outlines = new Map(); // where things are on screen, for grabbing them
const armedBox = () => doc.kind !== 'none' && !placeless() && doc.mode === 'follow' && phase === 'idle' && !tool && (boxy() || doc.aim) && (!doc.seen.length || fixing || doc.lost != null);
// A new text first needs to be shown what to track.
const aiming = () => label(doc) && doc.mode === 'follow' && !doc.aim && !doc.still && !doc.seen.length && phase === 'idle' && !tool && shown(T);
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
const zoom = () => (doc.seen.length && (!boxy() || doc.grow) ? between(doc.seen, T).s : 1);
const frameBox = () => { const z = zoom(), b = doc.box; return { x: b.x, y: b.y, w: b.w * z, h: b.h * z, z }; };
function draw() {
  const r = devicePixelRatio || 1, w = over.clientWidth, h = over.clientHeight;
  if (!w || !ready) return;
  if (over.width !== Math.round(w * r)) over.width = Math.round(w * r);
  if (over.height !== Math.round(h * r)) over.height = Math.round(h * r);
  octx.setTransform(r, 0, 0, r, 0, 0); octx.clearRect(0, 0, w, h);
  const still = video.paused && phase !== 'following' && phase !== 'recording';
  showView();
  if (still && doc.pts.length > 1) trail(w, h);
  const armed = armedBox(), src = plainFrame();
  // While a cover's frame is being placed, show the cover inside the frame.
  outlines = drawAll(octx, w, h, T, src, src?.videoWidth || src?.width, src?.videoHeight || src?.height, d => (armed && boxy() && d === doc ? { x: doc.box.x, y: doc.box.y, s: zoom() } : null));
  box = outlines.get(doc) || null;
  if (box && still && !tool && !(armed && boxy())) {
    outline(box);
    const c = from(box, box.w / 2 + 4, box.h / 2 + 4); knob(c.x, c.y, '#fff');
  }
  if (box && still && !tool && phase === 'idle' && doc.kind !== 'zoom') spinner(box, w, h);
  let b = null;
  if (armed) b = frameBox();
  else if (doc.mode === 'follow' && doc.seen.length && (phase === 'following' || (still && !boxy())) && T <= doc.seen[doc.seen.length - 1].t + 0.05) { const s = between(doc.seen, T); b = { x: s.x, y: s.y, w: doc.box.w * s.s, h: doc.box.h * s.s }; }
  if (b && shown(T)) target(b, w, h, armed);
  if (hovered && hovered !== doc && outlines.get(hovered) && !tool && !hold && still) { const o = outlines.get(hovered); octx.save(); octx.setLineDash([5, 4]); outline(o); octx.restore(); }
  if (finding) for (const q of finding.boxes) target(q, w, h, false);
  if (pen && (tool || aiming())) ghost(w, h);
  let off = null;
  if (!box && still && phase === 'idle' && !tool && doc.kind !== 'none' && !placeless()) {
    const p = textAt(T), z = doc.grow ? p.s : 1; off = boxy() ? { x: p.x * w, y: p.y * h, w: doc.box.w * w * z, h: doc.box.h * h * z, rot: doc.rot } : { x: p.x * w, y: p.y * h, w: 0.24 * w, h: 0.12 * h, rot: doc.rot };
    octx.save(); octx.globalAlpha = 0.6; octx.setLineDash([4, 6]); outline(off); octx.restore();
  }
  placeTools(box || off, still && phase === 'idle' && !tool && !hold, w, h);
}
const plainBox = () => { const h = clamp(0.16 * W / H, 0.1, 0.3); return { w: h * H / W, h }; };
function penBox() { // a drag gives its own size, a click gives the usual one
  const w = Math.abs(pen.x1 - pen.x0), h = Math.abs(pen.y1 - pen.y0), big = tool !== 'text' && tool !== 'image' && pen.down && w * over.clientWidth > 14 && h * over.clientHeight > 14;
  return big ? { x: (pen.x0 + pen.x1) / 2, y: (pen.y0 + pen.y1) / 2, w, h } : { x: pen.x1, y: pen.y1, ...plainBox() };
}
function ghost(w, h) { // what you'd get if you clicked here
  const b = penBox();
  if (tool === 'text' || tool === 'image') { const d = { ...fresh(tool, dur), alpha: 0.75, pic: toolPic, fill: '#ff3b30' }; (tool === 'text' ? drawText : drawPic)(octx, w, h, { x: b.x, y: b.y, s: 1 }, d); }
  else target(b, w, h, false);
}
// The little toolbar follows the selected object, clear of its handles.
function placeTools(o, on, w, h) {
  const el = $('tools'); el.hidden = !on || !o; document.body.classList.toggle('near', !el.hidden); if (el.hidden) return;
  const go = coach.acts?.find(a => a.go) || coach.acts?.[0], b = $('goTool'); b.hidden = !go; if (go && b.textContent !== go.t) b.textContent = go.t;
  const f = $('fit'), sw = $('stage').clientWidth, sh = $('stage').clientHeight, a = around(o), tw = el.offsetWidth, th = el.offsetHeight, x = f.offsetLeft + a.x, top = f.offsetTop + a.y - a.h / 2, bot = top + a.h;
  const q = box && doc.kind !== 'zoom' ? spinSpot(box, w, h) : null, fb = armedBox() && !boxy() ? frameBox() : null, lx = clamp(x - tw / 2, 6, sw - tw - 6);
  const bad = y => { if (y < 6 || y + th > sh - 6) return 9; let n = 0; if (q && Math.abs(f.offsetLeft + q.x - lx - tw / 2) < tw / 2 + 14 && Math.abs(f.offsetTop + q.y - y - th / 2) < th / 2 + 14) n += 3; if (fb && Math.abs(f.offsetLeft + fb.x * w - lx - tw / 2) < tw / 2 + fb.w * w / 2 && Math.abs(f.offsetTop + fb.y * h - y - th / 2) < th / 2 + fb.h * h / 2) n += 2; return n; };
  const ys = [bot + 16, top - th - 16, bot + 52, top - th - 52, 8, sh - th - 8], y = ys.reduce((m, y) => (bad(y) < bad(m) ? y : m));
  el.style.transform = `translate(${Math.round(lx)}px,${Math.round(clamp(y, 6, sh - th - 6))}px)`;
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
  const f = armedBox() && !boxy() ? frameBox() : null, clear = q => !f || Math.abs(q.x - f.x * w) > f.w * w / 2 + 14 || Math.abs(q.y - f.y * h) > f.h * h / 2 + 14; // keep off the tracking frame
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
  octx.save(); if (boxy() && !tool) turn(octx, b.x * w, b.y * h, doc.rot);
  const bw = b.w * w, bh = b.h * h, x = b.x * w - bw / 2, y = b.y * h - bh / 2, k = Math.min(bw, bh) * 0.28;
  const path = () => { octx.beginPath(); for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + bw, y, -1, 1], [x, y + bh, 1, -1], [x + bw, y + bh, -1, -1]]) { octx.moveTo(cx + sx * k, cy); octx.lineTo(cx, cy); octx.lineTo(cx, cy + sy * k); } };
  if (active && !boxy()) { octx.fillStyle = '#ff7d1f2e'; octx.fillRect(x, y, bw, bh); }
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
/* Muting and bleeping. Heard while playing, and written into the saved sound. */
const hushed = t => proj.items.find(d => d.kind === 'sound' && t >= d.from && t < d.to);
let beep = null;
function sound(t) {
  const s = !video.paused && phase === 'idle' ? hushed(t) : null;
  if (phase === 'idle') video.muted = !!s;
  const on = s?.how === 'bleep';
  if (on && !beep) try { const c = new AudioContext(), o = c.createOscillator(), v = c.createGain(); o.frequency.value = 1000; v.gain.value = 0; o.connect(v).connect(c.destination); o.start(); beep = { c, v }; } catch {}
  if (beep) { if (on && beep.c.state === 'suspended') beep.c.resume(); beep.v.gain.value = on ? 0.18 : 0; }
}
// A tiny, soft copy of the picture glows behind the glass panels.
let glowAt = 0;
function glow() {
  const n = performance.now(); if (n - glowAt < 160 || video.readyState < 2) return; glowAt = n;
  const g = $('glow').getContext('2d'); g.globalAlpha = 0.45; g.drawImage(video, 0, 0, 24, 14);
}
function tick(t) {
  sound(t); glow();
  if (!video.paused && phase === 'idle' && t >= proj.cut.b - 0.5 / fps && proj.cut.b < dur - 0.02) { video.pause(); T = Math.min(t, proj.cut.b); showTime(); return draw(); }
  if (!video.paused || (!video.seeking && want === null && Math.abs(t - T) < 1.5 / fps)) T = t;
  if (phase === 'recording') record();
  showTime(); draw();
}
if (hasFrames) { const f = (_, m) => { if (phase !== 'following') tick(m.mediaTime); video.requestVideoFrameCallback(f); }; video.requestVideoFrameCallback(f); }
else { const f = () => { if (!video.paused) tick(video.currentTime); requestAnimationFrame(f); }; requestAnimationFrame(f); }
function play() {
  if (phase !== 'idle' || !ready || writing) return;
  if (!video.paused) return video.pause();
  if (T >= Math.min(dur, proj.cut.b) - 1.5 / fps || T < proj.cut.a - 0.5 / fps) seek(proj.cut.a);
  video.playbackRate = 1; video.muted = false;
  video.play().catch(() => {});
}
for (const e of ['play', 'pause', 'ended']) video.addEventListener(e, () => { sound(T); if (e === 'ended' && phase === 'recording') stopRecording(); ui(); });
const frame = n => { if (phase !== 'idle' && phase !== 'armed') return; video.pause(); seek(T + n / fps + (n > 0 ? 0.001 : 0.0005)); ui(); };

/* ---------- Moving things on the picture ---------- */
let hold = null, finger = null, hovered = null;
function at(e) { const r = over.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, px: (e.clientX - r.left) / r.width * over.clientWidth, py: (e.clientY - r.top) / r.height * over.clientHeight }; }
function hit(p) {
  const reach = 20, w = over.clientWidth, h = over.clientHeight;
  if (phase === 'following') return null;
  if (tool) return 'pen';
  const armed = armedBox() && shown(T), b = frameBox(), near = (q, r = reach) => Math.hypot(p.px - q.x, p.py - q.y) < r;
  const inside = o => { if (!o) return false; const q = into(o, p.px, p.py); return Math.abs(q.x) < Math.max(18, o.w / 2 + 5) && Math.abs(q.y) < Math.max(18, o.h / 2 + 5); };
  if (phase === 'idle' && box && doc.kind !== 'zoom' && near(spinSpot(box, w, h), 17)) return 'turn';
  const f = { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: boxy() ? doc.rot : 0 };
  if (armed && near(from(f, f.w / 2, f.h / 2))) return 'boxsize';
  if (box && !(armed && boxy())) {
    if (phase === 'idle' && near(from(box, box.w / 2 + 4, box.h / 2 + 4))) return 'size';
    if (inside(box)) return 'item';
  }
  if (armed && inside(f)) return 'box';
  if (aiming()) return 'pen';
  if (phase === 'idle') for (const [d, o] of [...outlines].reverse()) if (d !== doc && inside(o)) return d; // another object: select it
  if (phase === 'idle' && doc.kind === 'none' && proj.shape.r && !proj.shape.on) return 'pan';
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
  if (boxy() && !doc.seen.length) { doc.box.x = x; doc.box.y = y; }
  touched();
}
// Until a cover has a path, the cover and its tracking frame are the same thing.
function follower() { if (boxy() && !doc.pts.length) { doc.x = doc.box.x; doc.y = doc.box.y; } }
over.addEventListener('pointerdown', e => {
  if (e.button || !ready || hold) return; // one finger at a time
  const p = at(e); let what = hit(p);
  over.focus({ preventScroll: true });
  if (!what) { if (phase === 'idle' && doc.kind !== 'none') { pick(-1); ui(); } return; } // a click on nothing deselects
  if (typeof what === 'object') { video.pause(); pick(proj.items.indexOf(what)); ui(); what = hit(p); if (what !== 'item' && what !== 'box') return; }
  e.preventDefault(); over.setPointerCapture(e.pointerId);
  if (what === 'pen') { video.pause(); pen = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, down: true }; hold = { what, id: e.pointerId }; return draw(); }
  if (what === 'pan') { video.pause(); const b = baseView(T); hold = { what, id: e.pointerId, moved: false, x: p.px, y: p.py, dx: b.cx - p.x, dy: b.cy - p.y }; return draw(); }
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
    over.style.cursor = !h ? '' : h === 'pen' ? 'crosshair' : typeof h === 'object' ? 'pointer' : h === 'turn' || h === 'pan' ? 'grab' : h.endsWith('size') ? 'nwse-resize' : phase === 'armed' ? 'grab' : 'move'; return;
  }
  if (phase === 'recording') { finger = { x: p.x + hold.dx, y: p.y + hold.dy }; return; }
  if (phase === 'armed') return;
  if (!hold.moved) { if (Math.hypot(p.px - hold.x, p.py - hold.y) < 3) return; hold.moved = true; lastKey = ''; commit(); }
  const b = doc.box, w = over.clientWidth, h = over.clientHeight;
  if (hold.what === 'pan') { proj.shape.x = clamp(p.x + hold.dx, 0, 1); proj.shape.y = clamp(p.y + hold.dy, 0, 1); }
  if (hold.what === 'item') moveText(p.x + hold.dx, p.y + hold.dy);
  if (hold.what === 'box') { b.x = clamp(p.x + hold.dx, 0, 1); b.y = clamp(p.y + hold.dy, 0, 1); follower(); }
  const resize = (cx, cy, z) => { const q = into({ x: cx * w, y: cy * h, rot: doc.rot }, p.px, p.py); b.w = clamp(Math.abs(q.x) * 2 / w / z, 16 / w, 1.2); b.h = clamp(Math.abs(q.y) * 2 / h / z, 16 / h, 1.2); };
  if (hold.what === 'turn') { let a = hold.rot + (Math.atan2(p.py - box.y, p.px - box.x) - hold.a) * 180 / Math.PI; a = ((a + 180) % 360 + 360) % 360 - 180; const k = Math.round(a / 45) * 45; doc.rot = Math.abs(a - k) < 4 ? (k === -180 ? 180 : k) : Math.round(a); showTurn(); }
  if (hold.what === 'boxsize') { if (boxy()) resize(b.x, b.y, zoom()); else { const z = zoom(); b.w = clamp(Math.abs(p.x - b.x) * 2 / z, 16 / w, 1.2); b.h = clamp(Math.abs(p.y - b.y) * 2 / z, 16 / h, 1.2); } }
  if (hold.what === 'size' && boxy()) { const q = textAt(T); resize(q.x, q.y, doc.grow ? q.s : 1); }
  if (hold.what === 'size' && !boxy()) { doc.size = clamp(hold.size * Math.hypot(p.px - box.x, p.py - box.y) / hold.d, 0.015, doc.kind === 'image' ? 1.5 : 0.8); showSize(); }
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
async function follow(more) { // more = 'fwd' or 'back' when a bar was stretched past what's tracked
  if (phase !== 'idle') return;
  more = typeof more === 'string' ? more : '';
  if (more) { const s = doc.seen[more === 'back' ? 0 : doc.seen.length - 1], p = textAt(s.t); doc.box.x = boxy() ? p.x : s.x; doc.box.y = boxy() ? p.y : s.y; T = s.t; }
  video.pause(); if (!lit(T, doc)) seek(doc.from);
  const onward = !!more || fixing || doc.lost != null, before = snap(), start = T, me = (job = { stop: false }), id = loadId;
  const text = textAt(start), b = frameBox(), dx = text.x - b.x, dy = text.y - b.y;
  if (onward && doc.seen.length) { // when picking it up again, keep the text sitting where it sat before
    const s = between(doc.seen, start); me.dx = text.x - s.x; me.dy = text.y - s.y;
  }
  const ox = boxy() ? 0 : me.dx ?? dx, oy = boxy() ? 0 : me.dy ?? dy; // a cover sits exactly on what it follows
  const back = more === 'back' || (!onward && start > doc.from + 1.5 / fps), fwd = more !== 'back', total = (fwd ? doc.to - start : 0) + (back ? start - doc.from : 0) || 0.1;
  const k = Math.min(1, Tracker.SIZE / Math.max(b.w * W, b.h * H), 960 / Math.max(W, H));
  const canvas = document.createElement('canvas'), show = live.getContext('2d');
  phase = 'following'; progress = 0; doc.lost = null; doc.halt = false; ui();
  densify();
  const s0 = onward && doc.seen.length ? between(doc.seen, start).s : 1; // size compared with the first time
  const kept = more === 'back' ? p => p.t > start + 1e-4 : p => p.t < start - 1e-4, keepP = onward ? doc.pts.filter(kept) : [], keepS = onward ? doc.seen.filter(kept) : [];
  doc.gaps = onward ? doc.gaps.filter(g => (more === 'back' ? g[0] >= start : g[1] <= start)) : [];
  let seen = [], gone = null, found = 0, plain = false, fail = null, lastPaint = 0;
  const publish = () => {
    const add = seen.map(p => ({ t: p.t, x: p.x + ox, y: p.y + oy, s: p.s }));
    if (more === 'back') { doc.seen = [...seen, ...keepS]; doc.pts = [...add, ...keepP]; } else { doc.seen = [...keepS, ...seen]; doc.pts = [...keepP, ...add]; } doc.dense = true; smoothed.delete(doc);
  };
  const run = async (source, done, add) => {
    let tr = null, missT = null, last = start, gone = null, looked = 0; // gone = when it went out of sight
    for await (const f of source) {
      if (me.stop) return null;
      let r = null;
      if (!tr) {
        tr = new Tracker(f.img, { x: b.x * W * k, y: b.y * H * k, w: b.w * W * k, h: b.h * H * k, a: boxy() ? rad(doc.rot) : 0 });
        if (tr.detail < 5) { plain = true; return null; }
        r = { x: tr.x, y: tr.y, s: 1, ok: true };
        if (seen.length) { last = f.t; continue; }
      } else if (gone !== null) { // out of sight: look for it all over the picture a few times a second
        r = { ok: false };
        if (f.t - looked > 0.16) { looked = f.t; const h = tr.hunt(f.img); if (h) { doc.gaps.pop(); doc.gaps.push([gone + 0.4 / fps, f.t - 0.4 / fps]); gone = missT = null; found++; r = h; } }
      } else r = tr.next(f.img);
      if (r.ok) { add({ t: f.t, x: r.x / k / W, y: r.y / k / H, s: r.s * s0 }); last = f.t; missT = null; }
      else if (gone === null && Math.abs(f.t - (missT ??= last)) > (tr.cut ? 0.2 : 0.5)) { if (source.back || !doc.refind) return last; gone = last; doc.gaps.push([gone + 0.4 / fps, 1e9]); }
      if (performance.now() - lastPaint > 30) { // let the person watch it work
        lastPaint = performance.now(); T = f.t; progress = clamp((done + Math.abs(f.t - start)) / total, 0, 1);
        live.width = canvas.width; live.height = canvas.height; show.drawImage(canvas, 0, 0); live.hidden = false;
        publish(); coachBar(); showTime(); draw(); await breathe();
      }
    }
    if (gone !== null) { doc.gaps.pop(); return gone; }
    return missT !== null && Math.abs(missT - doc.to) > 0.3 && Math.abs(missT - doc.from) > 0.3 ? missT : null;
  };
  try {
    if (fwd) gone = await run(frames(start, doc.to + 0.5 / fps, k, canvas), 0, p => seen.push(p));
    if (fwd && me.stop && seen.length && seen[seen.length - 1].t < doc.to - 0.3) { gone = seen[seen.length - 1].t; doc.halt = true; }
    if (back && !me.stop && !plain) {
      const early = [];
      const src = (async function* () { yield* first(); yield* backwards(doc.from, start, k, canvas); })(); src.back = true;
      if (more) seen = [];
      const g = await run(src, fwd ? doc.to - start : 0, p => { early.push(p); seen.unshift(p); });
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
  if (gone !== null) { const s = boxy() ? textAt(gone) : between(doc.seen, gone); doc.box.x = s.x; doc.box.y = s.y; doc.lost = gone; seek(gone); }
  else seek(me.stop ? T : more === 'back' ? doc.from : more ? doc.to : start);
  if (gone === null && doc.gaps.length) toast(`Tracked, and found again after ${doc.gaps.length === 1 ? 'a scene' : doc.gaps.length + ' scenes'} without it. ${doc.invert ? 'Everything is hidden' : 'It’s off'} in between.`);
  ui();
}
// Stretching a tracked object's bar tracks the new part by itself.
async function catchUp() {
  if (doc.kind === 'none' || doc.mode !== 'follow' || !doc.seen.length || doc.lost != null || phase !== 'idle') return;
  const e = 2.5 / fps, at = T;
  if (doc.to > doc.seen[doc.seen.length - 1].t + e) await follow('fwd');
  if (phase === 'idle' && doc.lost == null && doc.seen.length && doc.from < doc.seen[0].t - e) await follow('back');
}

/* ---------- The guide: always says the one next thing to do ---------- */
const noun = () => (doc.kind === 'zoom' ? 'zoom' : boxy() ? 'cover' : doc.kind === 'image' ? 'picture' : 'text');
function guide() {
  const n = doc.pts.length, B = (t, f, go) => ({ t, f, go });
  if (!ready) return ['', []];
  if (tool) return [tool === 'text' || tool === 'image' ? `Click on the video where the ${tool === 'text' ? 'text' : 'picture'} should go.` : tool === 'focus' ? 'Drag a box around what should stay clear. Everything else gets blurred.' : tool === 'zoom' ? 'Drag a box around what to zoom in on.' : 'Click what you want to hide, or drag a box around it.', [B('Place it for me', () => place(tool, freeSpot(tool))), B('Cancel', () => { tool = pen = null; ui(); })]];
  if (finding) return [`Looking for faces… ${finding.found ? finding.found + ' so far.' : ''}`, [B('Stop', () => { job.stop = true; })]];
  if (doc.kind === 'none' && sizing) return [proj.shape.r ? (proj.shape.on ? 'The frame follows your object. Press play to see it.' : 'Drag the video to choose what stays in the frame.') : 'Pick a shape for the finished video.', [B('Done', () => { sizing = false; ui(); }, 1)]];
  if (writing) return [writing.say, [B('Stop', () => { writing.stop = true; })]];
  if (doc.kind === 'none') return [proj.items.length ? 'Click an object to change it, or pick a tool to add another.' : 'What do you want to add?', proj.items.length ? [] : [B('Text', () => choose('text')), B('Picture', () => choose('image')), B('Hide faces', coverFaces), B('Captions', () => addNow('captions'))]];
  if (phase === 'following') return ['Tracking it through the video…', [B('Stop', () => { job.stop = true; })]];
  if (phase === 'recording') return ['Keep moving. Let go to pause.', []];
  if (phase === 'armed') return [T > doc.from + 0.1 && n > 1 ? `Paused at ${clock(T)}. Hold the ${noun()} to carry on from here.` : `Press and hold the ${noun()}, then move it. The video plays while you hold.`, [B('Done', () => { phase = 'idle'; ui(); }, 1)]];
  if (doc.kind === 'captions') return [doc.lines.length ? 'Fix any words in the list. Play to check the timing.' : 'Caption the speech, or type your own.', doc.lines.length || !SPEECH ? [B('Add a line here', addLine, !doc.lines.length)] : [B('Write them', writeCaptions, 1), B('Add a line', addLine)]];
  if (doc.kind === 'sound') return [T >= doc.from && T <= doc.to ? `The sound is ${doc.how === 'mute' ? 'off' : 'bleeped'} here. Play to hear it.` : 'Move to a moment, then set where it starts and ends.', [B('Add another', () => addNow('sound'))]];
  if (!lit(T, doc)) return [`It's off here. ${T < doc.from ? 'It starts at ' + clock(doc.from) : 'It ended at ' + clock(doc.to)}.`, [B('Turn on here', () => (T < doc.from ? setStart(T) : setEnd(T >= dur - 2 / fps ? dur : T)), 1)]];
  if (!shown(T)) return [doc.invert ? 'What it follows is out of sight here, so everything is hidden.' : `It’s off here because what it tracks is out of sight.`, []];
  if (doc.mode === 'follow') {
    const it = doc.kind === 'zoom' ? 'frame' : boxy() ? 'cover' : 'orange frame', stay = B('Keep it still', () => { commit(); doc.still = true; doc.aim = false; touched(); pick(-1); ui(); });
    if (doc.still && !doc.seen.length) return [`This ${noun()} stays still. Drag it anywhere.`, [B('Make it track something', () => { commit(); doc.still = false; touched(); ui(); })]];
    if (doc.lost != null) return [doc.halt ? `Stopped at ${clock(doc.lost)}. Carry on from here, or end it.` : `Lost it at ${clock(doc.lost)}. Move the ${it} back onto it, then keep tracking.`, [B('Keep tracking', follow, 1), B('End it here', () => { commit(); doc.to = Math.max(doc.from + 0.1, doc.lost); doc.lost = null; touched(); ui(); })]];
    if (fixing) return [`Move the ${it} to the right spot. Tracking restarts from this moment.`, [B('Track from here', follow, 1), B('Cancel', () => { fixing = false; ui(); })]];
    if (aiming()) return [`Now click what the ${noun()} should stick to, or drag a box around it.`, [stay]];
    if (!doc.seen.length) return [boxy() ? `Drag to adjust it, then track it${doc.to < dur - 0.05 ? ' to ' + clock(doc.to) : ''}.` : `Drag the ${noun()} or the orange frame to adjust, then track it.`, [B('Track it', follow, 1), ...(doc.kind === 'zoom' ? [B('Keep it still', () => { pick(-1); ui(); })] : boxy() ? [] : [stay])]];
    return ['Tracked. Play to check it, or track something else.', [B(boxy() ? 'Track another' : 'Add another', () => choose(doc.invert ? 'focus' : doc.kind), 1), B('Fix from here', () => { video.pause(); const s = boxy() ? textAt(T) : between(doc.seen, T); doc.box.x = s.x; doc.box.y = s.y; fixing = true; ui(); })]];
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
  coach.acts = acts; coach.say = say;
  if (sig === lastGuide) return;
  lastGuide = sig; $('say').textContent = say;
  const who = $('who'); who.hidden = doc.kind === 'none' || !!tool; if (!who.hidden) { who.className = tone(doc); who.querySelector('use').setAttribute('href', '#i-' + (doc.invert ? 'focus' : doc.kind)); who.querySelector('span').textContent = title(doc); }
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
  if (c !== lastClock) { lastClock = c; $('now').textContent = c; $('clock').innerHTML = c + ' <span>/ ' + clock(dur) + (trimmed() ? `, keeping ${clock(proj.cut.b - proj.cut.a)}` : '') + '</span>'; }
  $('head').style.left = (T / dur) * 100 + '%'; $('head').setAttribute('aria-valuenow', T.toFixed(1)); $('head').setAttribute('aria-valuemax', dur.toFixed(1)); $('head').setAttribute('aria-valuetext', c); flag();
  if (video.paused && phase !== 'following') { coach(); if (doc.mode === 'points') marks(); }
}
function marks() {
  const el = $('lanes').querySelector('.marks'); if (!el) return;
  const p = doc.pts, pc = t => (t / dur) * 100 + '%', i = near();
  if (doc.kind === 'captions') { el.innerHTML = doc.lines.map((l, i) => `<s class="${i === lineSel ? 'on' : ''}" style="left:${pc(l.a)};width:${pc(Math.max(0.05, l.b - l.a))}"></s>`).join(''); return; }
  const off = doc.gaps.map(g => `<q style="left:${pc(g[0])};width:${pc(Math.min(g[1], dur) - g[0])}"></q>`).join('');
  if (doc.dense) el.innerHTML = off + (p.length > 1 ? `<u style="left:${pc(Math.max(p[0].t, doc.from))};width:${pc(Math.max(0, Math.min(p[p.length - 1].t + 1 / fps, doc.to) - Math.max(p[0].t, doc.from)))}"></u>` : '');
  else el.innerHTML = p.map((q, j) => `<i class="${j === i ? 'on' : ''}" style="left:${pc(q.t)}"></i>`).join('');
}
function timeAt(e) { const r = $('strip').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * dur; }
let scrub = null, grab = 0, moveTo = 0, press = null;
const slide = { e: null }, busyNow = () => phase === 'following' || phase === 'recording';
$('tl').addEventListener('pointerdown', e => {
  if (!ready || e.button || scrub || busyNow() || writing || e.target.closest('.lbin,.here')) return;
  const g = e.target.closest('.grip,.cutgrip'), l = e.target.closest('.lane'), bar = e.target.closest('.span'); video.pause();
  $('tl').setPointerCapture(e.pointerId); grab = 0; press = { x: e.clientX, T, moved: false };
  if (phase === 'armed') phase = 'idle';
  if (l && bar && +l.dataset.i !== proj.sel) { pick(+l.dataset.i); ui(); press.chosen = true; }
  if (g) { scrub = g.dataset.e; if (g.isConnected) g.focus({ preventScroll: true }); }
  else if (l && bar) { scrub = 'bar'; press.from = doc.from; press.len = doc.to - doc.from; } // slide the whole bar, unless it already fills the video
  else if (e.target.closest('#head,#now')) { scrub = 'time'; const r = $('strip').getBoundingClientRect(); grab = r.left + (T / dur) * r.width - e.clientX; document.body.classList.add('held'); } // keep hold of the exact spot that was grabbed
  else { scrub = 'time'; goTo(e); }
  e.preventDefault();
});
function goTo(e) {
  let t = timeAt({ clientX: e.clientX + grab });
  if (!doc.dense) { const px = dur / $('strip').clientWidth, p = doc.pts.find(p => Math.abs(p.t - t) < 7 * px); if (p) t = p.t + 0.0005; } // snap to set points
  if (doc.kind !== 'none') { const near = 5 * dur / $('strip').clientWidth; if (doc.from > 0 && Math.abs(t - doc.from) < near) t = doc.from + 0.5 / fps; else if (doc.to < dur && Math.abs(t - doc.to) < near) t = doc.to - 0.5 / fps; } // and just inside the selected bar's ends
  seek(t);
}
// Edges click into place on the playhead, other bars and the ends of the video.
function snapTo(t, also = 0) {
  const near = 8 * dur / $('strip').clientWidth, c = [0, dur, press?.T ?? -9, proj.cut.a, proj.cut.b]; let best = null;
  for (const o of proj.items) if (o !== doc) c.push(o.from, o.to);
  for (const v of c) for (const w of also ? [v, v - also] : [v]) if (Math.abs(w - t) < near && (!best || Math.abs(w - t) < Math.abs(best - t))) best = w;
  $('tl').classList.toggle('snapped', best !== null); return best ?? t;
}
function dragTo(e) {
  if (scrub === 'time') return goTo(e);
  if (scrub !== 'bar') return trim(scrub, snapTo(timeAt(e)));
  if (press.len > dur - 0.05) return seek(clamp(press.T + (e.clientX - press.x) / $('strip').clientWidth * dur, 0, dur));
  doc.from = clamp(snapTo(press.from + (e.clientX - press.x) / $('strip').clientWidth * dur, press.len), 0, dur - press.len); doc.to = doc.from + press.len; touched(); lanes(); marks(); showTime(); draw();
}
$('tl').addEventListener('pointermove', e => {
  if (!scrub) return;
  if (!press.moved) { if (Math.abs(e.clientX - press.x) < 4) return; press.moved = true; if (scrub !== 'time' && !(scrub === 'bar' && press.len > dur - 0.05)) { lastKey = ''; commit(); } }
  slide.e = { clientX: e.clientX };
  if (!moveTo) moveTo = requestAnimationFrame(() => { moveTo = 0; if (scrub) dragTo(slide.e); }); // once per screen refresh keeps it smooth
});
for (const n of ['pointerup', 'pointercancel']) $('tl').addEventListener(n, e => {
  if (!scrub) return;
  if (moveTo) { cancelAnimationFrame(moveTo); moveTo = 0; dragTo(e); }
  const was = scrub, moved = press.moved, chosen = press.chosen; scrub = null;
  if (was === 'bar' && !moved && !chosen) goTo(e); // a plain click on the selected bar goes to that moment
  press = null; document.body.classList.remove('held'); $('tl').classList.remove('snapped'); ui();
  if (moved && ['from', 'to', 'bar'].includes(was)) catchUp();
});
/* Start here, End here, Split: they act on the selected object at the playhead. */
function setStart(t) {
  if (doc.kind === 'none' || busyNow()) return; commit(); video.pause();
  const l = doc.kind === 'captions' && doc.lines[lineSel];
  if (l) { l.a = Math.min(t, dur - 0.1); if (l.b < l.a + 0.1) l.b = Math.min(dur, l.a + 1.5); doc.lines.sort((a, b) => a.a - b.a); lineSel = doc.lines.indexOf(l); }
  else { if (t > doc.to - 0.1) doc.to = dur; doc.from = clamp(t, 0, dur - 0.1); }
  touched(); ui(); catchUp();
}
function setEnd(t) {
  if (doc.kind === 'none' || busyNow()) return; commit(); video.pause();
  const l = doc.kind === 'captions' && doc.lines[lineSel];
  if (l) { l.b = Math.max(t, 0.1); if (l.a > l.b - 0.1) l.a = Math.max(0, l.b - 1.5); }
  else { if (t < doc.from + 0.1) doc.from = 0; doc.to = clamp(t, doc.from + 0.1, dur); if (doc.lost != null && doc.to <= doc.lost + 0.05) doc.lost = null; }
  touched(); ui(); catchUp();
}
function split() {
  if (doc.kind === 'none' || doc.kind === 'captions' || busyNow() || T < doc.from + 0.1 || T > doc.to - 0.1) return toast(doc.kind === 'none' ? 'Select an object first, then split it.' : 'Move to a moment inside its bar to split it.');
  commit(); video.pause(); const d = JSON.parse(JSON.stringify(doc)); d.id = Math.random().toString(36).slice(2, 9); d.n = nextNo(d); d.from = T; doc.to = T; if (doc.lost != null && doc.lost >= T) doc.lost = null;
  proj.items.splice(proj.sel + 1, 0, d); pick(proj.sel + 1); touched(); ui(); toast('Split in two. Each part can be changed or deleted on its own.', true);
}
$('hereA').onclick = () => setStart(T); $('hereB').onclick = () => setEnd(T); $('split').onclick = split; $('goTool').onclick = () => (coach.acts.find(a => a.go) || coach.acts[0])?.f();
function flag() { // the time label rides on the playhead, with the two buttons beside it
  const f = $('flag'), w = $('strip').clientWidth, x = (T / dur) * w, on = ready && doc.kind !== 'none' && !busyNow() && phase === 'idle' && !writing && (doc.kind !== 'captions' || lineSel >= 0);
  $('hereA').hidden = $('hereB').hidden = !on;
  const n = $('now'), nw = n.offsetWidth, a = on ? $('hereA').offsetWidth + 4 : 0, b = on ? $('hereB').offsetWidth + 4 : 0, side = !on ? '' : x < a + nw / 2 - 12 ? 'L' : x > w - b - nw / 2 + 12 ? 'R' : '';
  const cls = (side + ' ' + (on ? tone(doc) : '')).trim(); if (f.className !== cls) f.className = cls;
  f.style.transform = `translateX(${clamp(x - (side === 'L' ? 0 : side === 'R' ? a + b : a) - nw / 2, -12, w + 12 - nw - a - b)}px)`;
}
const trimmed = () => proj.cut.a > 0.02 || proj.cut.b < dur - 0.02;
function trim(id, t) {
  if (id === 'a' || id === 'b') { const c = proj.cut; if (id === 'a') c.a = clamp(t, 0, c.b - 0.2); else c.b = clamp(t, c.a + 0.2, dur); if (c.a < 0) c.a = 0; touched(); seek(c[id]); return cutUi(); }
  if (id === 'to' && doc.lost != null && t <= doc.lost + 0.05) doc.lost = null;
  if (id === 'from') doc.from = clamp(t, 0, doc.to - 0.1); else doc.to = clamp(t, doc.from + 0.1, dur); touched(); seek(doc[id]); lanes(); marks(); }
$('lanes').addEventListener('keydown', e => {
  const g = e.target.closest('.grip');
  if (g) { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); commit(g.dataset.e); trim(g.dataset.e, doc[g.dataset.e] + d * (e.shiftKey ? 1 : 1 / fps)); clearTimeout(catchUp.t); catchUp.t = setTimeout(catchUp, 700); }
});
$('lanes').addEventListener('click', e => {
  const l = e.target.closest('.lane'), i = l && +l.dataset.i;
  if (e.target.closest('.lbin')) removeAt(i); else if (l && e.target.closest('.nm') && i !== proj.sel && phase === 'idle') { pick(i); ui(); }
});
let laneKey = '';
const tone = d => (label(d) || d.kind === 'captions' ? 'text' : d.kind === 'zoom' ? 'zoom' : d.kind === 'sound' ? 'sound' : '');
function lanes() { // one bar per object
  const key = proj.sel + proj.items.map(d => d.kind + d.invert).join();
  if (key !== laneKey) {
    laneKey = key;
    const grip = (e, l) => `<div class="grip" data-e="${e}" role="slider" tabindex="0" aria-label="${l}"></div>`;
    $('lanes').innerHTML = proj.items.map((d, i) => `<div class="lane ${tone(d)} ${d.kind === 'captions' ? 'caps' : ''} ${i === proj.sel ? 'on' : ''}" data-i="${i}"><div class="span"><button class="nm"><svg class="ic"><use href="#i-${d.invert ? 'focus' : d.kind}"/></svg><span></span><em></em></button><button class="lbin"><svg class="ic"><use href="#i-bin"/></svg></button>${i === proj.sel ? grip('from', 'Appears at') + grip('to', 'Disappears at') : ''}</div>${i === proj.sel ? '<div class="marks"></div>' : ''}</div>`).join('');
    if (!proj.items.length) $('lanes').innerHTML = '<p>Everything you add gets its own bar here. The bar shows when it’s on.</p>';
    const on = $('lanes').querySelector('.on'); if (on) $('lanes').scrollTop = Math.max(0, Math.min(on.offsetTop, Math.max($('lanes').scrollTop, on.offsetTop + on.offsetHeight - $('lanes').clientHeight)));
  }
  if (!proj.items.length) return;
  [...$('lanes').children].forEach((l, i) => {
    const d = proj.items[i], sp = l.firstElementChild; sp.style.left = (d.from / dur) * 100 + '%'; sp.style.width = ((d.to - d.from) / dur) * 100 + '%';
    sp.querySelector('span').textContent = title(d); sp.querySelector('em').textContent = status(d); sp.querySelector('.lbin').setAttribute('aria-label', 'Delete ' + title(d));
    for (const g of l.querySelectorAll('.grip')) { const v = d[g.dataset.e]; g.setAttribute('aria-valuemin', 0); g.setAttribute('aria-valuemax', dur.toFixed(1)); g.setAttribute('aria-valuenow', v.toFixed(1)); g.setAttribute('aria-valuetext', clock(v)); }
  });
}
function cutUi() {
  const pc = t => (t / dur) * 100 + '%', { a, b } = proj.cut, on = trimmed();
  $('cutA').style.left = pc(a); $('cutB').style.left = pc(b); $('shadeA').style.width = pc(a); $('shadeB').style.left = pc(b);
  for (const [e, v] of [['cutA', a], ['cutB', b]]) { const g = $(e); g.setAttribute('aria-valuemin', 0); g.setAttribute('aria-valuemax', dur.toFixed(1)); g.setAttribute('aria-valuenow', v.toFixed(1)); g.setAttribute('aria-valuetext', clock(v)); }
  $('lenSay').textContent = on ? `Saving ${clock(a)} to ${clock(b)}, which is ${clock(b - a)} long.` : `Saving the whole video, ${clock(dur)}.`; $('cutAll').hidden = !on; lastClock = ''; showTime();
}
for (const id of ['cutA', 'cutB']) $(id).addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], k = $(id).dataset.e; if (!d) return; e.preventDefault(); e.stopPropagation(); commit(k); trim(k, proj.cut[k] + d * (e.shiftKey ? 1 : 1 / fps)); });
$('cutHereA').onclick = () => { commit(); if (T > proj.cut.b - 0.2) proj.cut.b = dur; trim('a', T); ui(); }; $('cutHereB').onclick = () => { commit(); if (T < proj.cut.a + 0.2) proj.cut.a = 0; trim('b', T); ui(); };
$('cutAll').onclick = () => { commit(); proj.cut = { a: 0, b: dur }; touched(); ui(); };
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
LOOKS.forEach((look, i) => {
  const b = document.createElement('button'); b.setAttribute('aria-label', 'Style ' + (i + 1));
  b.innerHTML = '<canvas width="88" height="88"></canvas>'; b.onclick = () => { commit(); Object.assign(doc, PLAIN, look); touched(); ui(); loadFont(); }; $('looks').append(b);
});
// Text size is shown in the video's own pixels. The slider is finer at the small end.
const biggest = () => (doc.kind === 'image' ? 1.5 : 0.8), short = () => Math.min(W, H);
function showSize() { for (const [r, n] of [['size', 'sizeN'], ['psize', 'psizeN']]) { const e = $(r); e.value = Math.sqrt(doc.size / biggest()); e.style.setProperty('--p', e.value * 100 + '%'); if (document.activeElement !== $(n)) $(n).value = Math.round(doc.size * short()); } for (const b of $('sizes').children) b.setAttribute('aria-pressed', Math.abs(b.dataset.v - doc.size) < 0.002); }
for (const [r, n] of [['size', 'sizeN'], ['psize', 'psizeN']]) {
  $(r).addEventListener('input', () => { commit(r); doc.size = clamp($(r).value ** 2 * biggest(), 0.015, biggest()); touched(); ui(); });
  $(n).addEventListener('input', () => { const v = +$(n).value; if (!(v > 0)) return; commit(n); doc.size = clamp(v / short(), 0.015, biggest()); touched(); ui(); });
  $(n).addEventListener('blur', showSize); $(n).addEventListener('keydown', e => { if (e.key === 'Enter') $(n).blur(); });
}
$('sizes').addEventListener('click', e => { const v = +e.target.dataset?.v; if (v) { commit(); doc.size = v; touched(); ui(); } });
$('styles').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.k; if (!k) return; commit(); doc[k] = k === 'bold' ? !(doc.bold ?? !!FONTS[doc.font][4]) : !doc[k]; touched(); ui(); if (k === 'bold') loadFont(); });
for (const [id, key] of [['track', 'track'], ['lead', 'lead'], ['edge', 'edge'], ['backA', 'backA'], ['round', 'round'], ['pad', 'pad'], ['alpha', 'alpha'], ['palpha', 'alpha'], ['shade', 'shade'], ['pfill', 'fill']]) $(id).addEventListener('input', () => { commit(id); doc[key] = $(id).type === 'color' ? $(id).value : +$(id).value; touched(); ui(); });
function showTurn() { for (const id of ['turn1', 'turn2', 'turn3']) { const e = $(id); e.value = doc.rot; e.style.setProperty('--p', (doc.rot + 180) / 3.6 + '%'); e.nextElementSibling.textContent = Math.round(doc.rot) + '°'; e.nextElementSibling.disabled = !doc.rot; } }
for (const id of ['turn1', 'turn2', 'turn3']) {
  $(id).addEventListener('input', () => { commit('turn'); const v = +$(id).value; doc.rot = Math.abs(v) < 4 ? 0 : v; touched(); ui(); });
  $(id).nextElementSibling.onclick = () => { commit(); doc.rot = 0; touched(); ui(); };
}
function drawLooks() { [...$('looks').children].forEach((b, i) => { const g = b.firstChild.getContext('2d'); g.clearRect(0, 0, 88, 88); drawText(g, 88, 88, { x: 0.5, y: 0.5, s: 1 }, { ...fresh('text', 1), ...LOOKS[i], text: 'Aa', size: 0.4 }); }); }
function set(id, ev, key, read) { $(id).addEventListener(ev, () => { commit(id); doc[key] = read($(id)); touched(); if (id === 'font') { doc.bold = null; loadFont(); } ui(); }); }
set('text', 'input', 'text', e => e.value); set('font', 'change', 'font', e => +e.value); 
set('color', 'input', 'color', e => e.value); set('back2', 'input', 'back', e => e.value); set('smooth', 'input', 'smooth', e => +e.value); set('grow', 'change', 'grow', e => e.checked); set('refind', 'change', 'refind', e => e.checked); set('invert', 'change', 'invert', e => e.checked); set('power', 'input', 'power', e => +e.value);
set('level', 'input', 'level', e => +e.value); set('fill', 'input', 'fill', e => e.value);
for (const [id, key, num] of [['behind', 'behind'], ['speed', 'speed', 1], ['kind', 'kind'], ['shape', 'shape'], ['align', 'align'], ['shadow', 'shadow'], ['enter', 'enter'], ['leave', 'leave'], ['how', 'how'], ['spot', 'spot']]) $(id).addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (!v) return; commit(); doc[key] = num ? +v : v; touched(); ui(); });
$('mode').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v || v === doc.mode || phase === 'following' || phase === 'recording') return;
  commit(); video.pause(); phase = 'idle'; fixing = false; doc.lost = null; doc.mode = v;
  if (v === 'points' && doc.dense && doc.pts.length > 1) { simplify(); toast(`Its path is now ${doc.pts.length} points you can edit. Undo brings the original back.`); }
  if (v === 'points') doc.seen = [];
  if (v === 'follow' && boxy() && !doc.seen.length) { const p = textAt(T); doc.box.x = p.x; doc.box.y = p.y; }
  touched(); ui();
});
// Adding: pick a tool, then click or draw on the video. Nothing lands on top of anything unless it's put there.
let toolPic = '';
function choose(kind, pic) { // kind may also be 'focus', which is a blur turned inside out
  if (!ready || phase === 'following' || phase === 'recording') return;
  closeMenu();
  if (tool === kind && !pic) { tool = pen = null; return ui(); }
  video.pause(); pick(-1);
  if (kind === 'image' && !pic) { ui(); return openPics(); }
  toolPic = pic || ''; tool = kind; ui();
}
// Sound and captions have no spot on the video, so they're added straight away.
function addNow(kind) {
  if (!ready || phase === 'following' || phase === 'recording') return;
  closeMenu(); video.pause();
  if (kind === 'captions' && hasCaptions()) { pick(proj.items.indexOf(hasCaptions())); return ui(); }
  if (kind === 'sound' && !hasSound) return toast('This video has no sound.');
  commit(); if (phase === 'armed') phase = 'idle';
  const d = fresh(kind, dur); d.n = nextNo(d);
  if (kind === 'sound') { d.from = Math.min(T, dur - 0.1); d.to = Math.min(dur, d.from + 1); } else Object.assign(d, { font: 1, size: 0.075, color: '#ffffff', behind: 'edge', back: '#000000', edge: 0.2 });
  proj.items.push(d); pick(proj.items.length - 1); touched(); ui(); if (kind === 'captions') loadFont();
}
const nextNo = d => Math.max(0, ...proj.items.filter(o => (d.face ? o.face : o.kind === 'image' === (d.kind === 'image') && o.kind === 'zoom' === (d.kind === 'zoom') && o.kind === 'sound' === (d.kind === 'sound') && o.invert === d.invert && boxy(o) === boxy(d) && !o.face)).map(o => o.n)) + 1;
function place(kind, b) {
  commit(); tool = pen = null;
  const d = fresh(kind === 'focus' ? 'blur' : kind, dur); if (kind === 'focus') { d.invert = true; d.level = 5; }
  d.n = nextNo(d); d.from = T > 0.12 && T < dur - 0.12 ? T : 0; // starts at the moment you're looking at
  if (kind === 'zoom') { const v = baseView(T); d.power = clamp(0.62 / Math.max(b.w / v.w, b.h / v.h), 1.3, 4); }
  if (kind === 'image') { d.pic = toolPic; d.fill = '#ff3b30'; }
  d.x = b.x; d.y = b.y; Object.assign(d.box, label(d) ? plainBox() : { x: b.x, y: b.y, w: b.w, h: b.h });
  proj.items.push(d); pick(proj.items.length - 1); touched(); ui();
  if (kind === 'text') { loadFont(); if (matchMedia('(hover:hover)').matches) { $('text').focus({ preventScroll: true }); $('text').select(); } }
}
// A copy keeps the style and the movement, and sits a little to the side.
function copyAt(i) {
  const o = proj.items[i]; if (!o || phase === 'following' || phase === 'recording') return;
  commit(); video.pause(); if (phase === 'armed') phase = 'idle';
  const d = JSON.parse(JSON.stringify(o)); d.id = Math.random().toString(36).slice(2, 9); const at = textAt(T, o), dx = at.x > 0.8 ? -0.05 : 0.05, dy = at.y > 0.8 ? -0.06 : 0.06;
  d.x += dx; d.y += dy; d.box.x += dx; d.box.y += dy; for (const q of d.pts) { q.x += dx; q.y += dy; }
  d.n = nextNo(d); proj.items.splice(i + 1, 0, d); pick(i + 1); touched(); ui(); toast(`Copied. It moves the same way as the first one.`);
}
/* Pictures and stickers */
function openPics() { $('pics').showModal(); }
async function addFile(blob, name) { // a picture from a file, the clipboard or a drop
  if (!ready) return toast('Open a video first, then add pictures.');
  const url = URL.createObjectURL(blob), img = new Image();
  try {
    await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
    const iw = img.naturalWidth || 512, ih = img.naturalHeight || 512, k = Math.min(1, 1600 / Math.max(iw, ih)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(iw * k)); c.height = Math.max(1, Math.round(ih * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); assets.set(id, { c, name });
    if (!isSample) c.toBlob(async b => { if (b) { const all = (await recall('assets')) || {}; all[id] = { blob: b, name }; store('assets', all); } });
    if ($('pics').open) $('pics').close();
    choose('image', 'a:' + id);
  } catch { toast(`${name || 'That picture'} couldn’t be opened. PNG, JPG, WebP, GIF and SVG files work.`); }
  finally { URL.revokeObjectURL(url); }
}
async function loadAssets() {
  const all = (await recall('assets')) || {};
  await Promise.all(Object.entries(all).map(async ([id, a]) => { try { const b = await createImageBitmap(a.blob), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); assets.set(id, { c, name: a.name }); } catch {} }));
}
$('emoji').innerHTML = EMOJI.map(e => `<button data-pic="e:${e}">${e}</button>`).join('');
$('shapes').innerHTML = Object.entries(SHAPES).map(([k, [n, d]]) => `<button data-pic="s:${k}" aria-label="${n}"><svg viewBox="-4 -4 108 108"><path fill="currentColor" fill-rule="evenodd" d="${d}"/></svg></button>`).join('');
$('pics').addEventListener('click', e => { const p = e.target.closest('[data-pic]')?.dataset.pic; if (p) { $('pics').close(); choose('image', p); } });
$('picsClose').onclick = () => $('pics').close(); $('picFile').onclick = () => $('pfile').click();
$('pfile').onchange = e => { const f = e.target.files[0]; if (f) addFile(f, f.name); e.target.value = ''; };
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/')); if (f && !$('dlg').open && !$('ask').open) { e.preventDefault(); addFile(f, 'The pasted picture'); } });

/* ---------- Captions ---------- */
let speech = null, speechJobs = new Map();
function hear(audio) { // words with times, from up to half a minute of sound
  if (!speech) {
    speech = new Worker(SPEECH, { type: 'module' });
    speech.onmessage = e => { const { id, loaded, words, error } = e.data; if (loaded !== undefined) { if (writing) { writing.say = `Getting the speech tool ready, ${Math.round(loaded / 1e6)} MB. Only needed once.`; coach(); } return; } const j = speechJobs.get(id); speechJobs.delete(id); error ? j?.no(new Error(error)) : j?.ok(words || []); };
    speech.onerror = () => { for (const j of speechJobs.values()) j.no(new Error('the speech tool couldn’t start')); speechJobs.clear(); speech = null; };
  }
  return new Promise((ok, no) => { const id = Math.random(); speechJobs.set(id, { ok, no }); speech.postMessage({ id, audio, language: $('capLang').value }, audio ? [audio.buffer] : []); });
}
async function monoSound(a, b) { // the video's sound as one 16,000-a-second track, which the speech tool needs
  const { MB, input } = await openMedia(), tr = await input.getPrimaryAudioTrack(); if (!tr) throw new Error('this video has no sound');
  const out = new Float32Array(Math.ceil((b - a) * 16000) + 1);
  for await (const { buffer: u, timestamp: t } of new MB.AudioBufferSink(tr).buffers(a, b)) {
    if (writing?.stop) break;
    const n = u.numberOfChannels, r = u.sampleRate / 16000, ch = Array.from({ length: n }, (_, c) => u.getChannelData(c)), at = Math.round((t - a) * 16000), len = Math.floor(u.length / r);
    for (let i = 0; i < len; i++) { const o = at + i; if (o < 0 || o >= out.length) continue; let v = 0; const f = Math.floor(i * r), e = Math.max(f + 1, Math.min(u.length, Math.floor((i + 1) * r))); for (let c = 0; c < n; c++) for (let j = f; j < e; j++) v += ch[c][j]; out[o] = v / ((e - f) * n); }
  }
  return out;
}
function intoLines(words) { // short lines that break at pauses and at the ends of sentences
  const out = []; let l = null;
  for (const w of words) {
    const s = w.s.trim(), gap = /^\s/.test(w.s) ? ' ' : ''; if (!s) continue; // some languages don't put spaces between words
    const full = l && ((l.s + gap + s).length > (/[\u3040-\u9fff\uac00-\ud7af]/.test(s) ? 20 : 38) || w.a - l.b > 0.7 || w.b - l.a > 4 || (/[.!?]$/.test(l.s) && l.s.length > 8));
    if (!l || full) { l = { a: w.a, b: w.b, s }; out.push(l); } else { l.s += gap + s; l.b = Math.max(l.b, w.b); }
  }
  out.forEach((l, i) => { const n = out[i + 1]; l.b = Math.min(l.b + 0.35, n ? n.a : dur, dur); if (l.b < l.a + 0.2) l.b = Math.min(dur, l.a + 0.2); });
  return out;
}
async function writeCaptions() {
  if (writing || busyNow() || doc.kind !== 'captions') return;
  if (!hasSound) return toast('This video has no sound to turn into captions.');
  const d = doc, id = loadId, me = (writing = { stop: false, say: 'Listening to the video…' }), { a, b } = proj.cut, words = []; video.pause(); ui(); let fail = null;
  try {
    const pcm = await monoSound(a, b), rate = 16000;
    for (let i = 0; i < pcm.length && !me.stop && id === loadId;) {
      let e = Math.min(pcm.length, i + 27 * rate);
      if (e < pcm.length) { // cut at the quietest moment nearby, so no word is chopped in half
        let low = 1e9, at = e; for (let j = e - 6 * rate; j < e; j += 800) { let v = 0; for (let k = j; k < j + 1600; k += 4) v += pcm[k] * pcm[k]; if (v < low) { low = v; at = j + 800; } } e = at;
      }
      let loud = 0; for (let j = i; j < e; j += 8) loud += pcm[j] * pcm[j];
      if (Math.sqrt(loud / ((e - i) / 8 || 1)) > 0.0015) {
        const got = await hear(pcm.slice(i, e)), t0 = a + i / rate, all = got.map(w => w.s).join('');
        const sound = /^[\s([♪*]*(music|applause|laughter|silence|blank_audio|sound|cheering)?[\s\]).♪*]*$/i.test(all); // it writes things like [Music] when nobody speaks
        if (!sound) for (const w of got) if (w.a != null) words.push({ s: w.s, a: Math.min(dur, t0 + w.a), b: Math.min(dur, t0 + (w.b ?? w.a + 0.3)) });
      }
      i = e; me.say = `Writing captions, ${Math.round(i / pcm.length * 100)}%`; coach(); progress = i / pcm.length;
    }
  } catch (x) { fail = x; console.error(x); }
  writing = null; if (id !== loadId) return;
  if (words.length && proj.items.includes(d)) { commit(); d.lines = intoLines(words); touched(); }
  ui(); toast(fail ? 'Captions stopped: ' + fail.message + '.' : words.length ? `Wrote ${d.lines.length} line${d.lines.length === 1 ? '' : 's'}. Check the words: names and noisy parts can be wrong.` : 'No clear speech was found. You can type captions yourself.');
}
function addLine() {
  commit(); video.pause(); const n = doc.lines.find(l => l.a > T + 0.05), here = doc.lines.find(l => T >= l.a && T < l.b); if (here) here.b = Math.max(here.a + 0.1, T);
  const l = { a: Math.min(T, dur - 0.2), b: Math.min(dur, n ? n.a : dur, T + 2.5), s: '' }; doc.lines.push(l); doc.lines.sort((x, y) => x.a - y.a); lineSel = doc.lines.indexOf(l); touched(); ui(); $('capList').children[lineSel]?.querySelector('textarea').focus();
}
let capKey = '';
function capUi() {
  const key = doc.lines.map(l => l.a.toFixed(2) + l.b.toFixed(2)).join() + doc.id;
  if (key !== capKey) { capKey = key; $('capList').innerHTML = doc.lines.map((l, i) => `<li data-i="${i}"><button class="when">${clock(l.a)}</button><textarea rows="2" aria-label="Caption at ${clock(l.a)}"></textarea><button class="lbin" aria-label="Delete this line"><svg class="ic"><use href="#i-bin"/></svg></button></li>`).join(''); }
  [...$('capList').children].forEach((li, i) => { const e = li.querySelector('textarea'); if (e.value !== doc.lines[i].s) e.value = doc.lines[i].s; li.className = i === lineSel ? 'on' : ''; });
  $('capAuto').hidden = $('rowLang').hidden = !SPEECH; $('capAuto').textContent = doc.lines.length ? 'Write them again' : 'Write captions from speech'; $('capAuto').disabled = !!writing;
}
$('capLang').innerHTML = [['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['it', 'Italian'], ['nl', 'Dutch'], ['pl', 'Polish'], ['tr', 'Turkish'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['th', 'Thai'], ['ko', 'Korean'], ['ja', 'Japanese'], ['zh', 'Chinese']].map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
try { const v = navigator.language.slice(0, 2); if ([...$('capLang').options].some(o => o.value === v)) $('capLang').value = v; } catch {}
$('capAuto').onclick = writeCaptions; $('capAdd').onclick = addLine;
$('capList').addEventListener('click', e => { const i = +e.target.closest('li')?.dataset.i; if (!(i >= 0)) return; if (e.target.closest('.lbin')) { commit(); doc.lines.splice(i, 1); lineSel = -1; touched(); return ui(); } });
$('capList').addEventListener('focusin', e => { const i = +e.target.closest('li')?.dataset.i; if (!(i >= 0) || e.target.closest('.lbin')) return; lineSel = i; video.pause(); if (T < doc.lines[i].a || T >= doc.lines[i].b) seek(doc.lines[i].a + 0.001); ui(); });
$('capList').addEventListener('input', e => { const i = +e.target.closest('li').dataset.i; commit('cap' + i); doc.lines[i].s = e.target.value; touched(); draw(); });
$('capList').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('textarea')) { e.preventDefault(); e.target.closest('li').nextElementSibling?.querySelector('textarea').focus(); } });

/* ---------- Faces ---------- */
let finding = null, faceWorker = null, faceJobs = new Map();
function detect(img) { // boxes in the pixels of img
  if (!faceWorker) {
    faceWorker = new Worker('faces.js');
    faceWorker.onmessage = e => { const j = faceJobs.get(e.data.id); faceJobs.delete(e.data.id); e.data.error ? j?.no(new Error(e.data.error)) : j?.ok(e.data.faces); };
    faceWorker.onerror = () => { for (const j of faceJobs.values()) j.no(new Error('The face finder couldn’t start.')); faceJobs.clear(); faceWorker = null; };
  }
  const w = Math.ceil(img.width / 32) * 32, h = Math.ceil(img.height / 32) * 32, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < img.height; y++) rgba.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), y * w * 4);
  return new Promise((ok, no) => { const id = Math.random(); faceJobs.set(id, { ok, no }); faceWorker.postMessage({ id, rgba: rgba.buffer, w, h }, [rgba.buffer]); });
}
// Look for faces about twice a second, and follow each one through every frame in between.
async function coverFaces() {
  if (!ready || phase === 'following' || phase === 'recording') return;
  video.pause(); phase = 'idle'; pick(-1); phase = 'following'; progress = 0;
  const me = (job = { stop: false }), id = loadId, { a, b } = proj.cut, k = Math.min(3, 640 / Math.max(W, H)), canvas = document.createElement('canvas'), show = live.getContext('2d'), home = T;
  finding = { found: 0, boxes: [] }; ui();
  const all = []; let on = [], back = [], sense = null, seenAt = -9, painted = 0, last = a, fail = null;
  const make = (img, d, t) => ({ tr: new Tracker(img, { x: d.x, y: d.y, w: d.w, h: d.h }), w: d.w, h: d.h, pts: [{ t, x: d.x, y: d.y, s: 1 }], met: t, okAt: t, hits: 1, best: d.q, cut: 0 });
  const here = f => ({ x: f.tr.x, y: f.tr.y, w: f.w * f.tr.s, h: f.h * f.tr.s });
  const share = (p, q) => { const x = Math.min(p.x + p.w / 2, q.x + q.w / 2) - Math.max(p.x - p.w / 2, q.x - q.w / 2), y = Math.min(p.y + p.h / 2, q.y + q.h / 2) - Math.max(p.y - p.h / 2, q.y - q.h / 2); return x > 0 && y > 0 ? x * y / Math.min(p.w * p.h, q.w * q.h) : 0; };
  let shot = 0;
  try {
    for await (const f of frames(a, b + 0.5 / fps, k, canvas)) {
      if (me.stop || id !== loadId) break;
      const { t, img } = f; last = t;
      if (!sense) sense = new Tracker(img, { x: img.width / 2, y: img.height / 2, w: 20, h: 20 });
      else if (sense.isCut(img)) { shot++; on = []; back = []; seenAt = -9; } // a new shot: nobody carries over
      for (const c of on) { const r = c.tr.next(img); if (r.ok) { c.okAt = t; c.pts.push({ t, x: r.x, y: r.y, s: r.s }); } }
      if (t - seenAt >= 0.42) {
        seenAt = t;
        const got = await detect(img); if (me.stop || id !== loadId) break;
        const free = new Set(on);
        for (const d of got) {
          let hit = null, top = 0.35;
          for (const c of free) { const v = share(here(c), d); if (v > top) { top = v; hit = c; } }
          if (hit) { // agree on where the face is: a nudge if close, a fresh start if not
            free.delete(hit); hit.met = hit.okAt = t; hit.hits++; hit.best = Math.max(hit.best, d.q);
            const far = Math.hypot(d.x - hit.tr.x, d.y - hit.tr.y) > d.w * 0.35, m = far ? 1 : 0.4, s = d.h / hit.h;
            if (far) { const tr = new Tracker(img, d); tr.w = hit.w; tr.h = hit.h; tr.s = s; hit.tr = tr; tr.first = tr.learn(img, tr.fine); tr.lately = tr.first.slice(); tr.latelyC = tr.learn(img, tr.coarse); }
            else { hit.tr.x += (d.x - hit.tr.x) * m; hit.tr.y += (d.y - hit.tr.y) * m; hit.tr.s += (s - hit.tr.s) * m; }
            const p = { t, x: hit.tr.x, y: hit.tr.y, s: hit.tr.s }, e = hit.pts[hit.pts.length - 1]; if (e.t === t) Object.assign(e, p); else hit.pts.push(p);
            continue;
          }
          if (proj.items.some(o => { if (!cover(o) || o.invert || !shown(t, o)) return false; const q = textAt(t, o), z = o.grow ? q.s : 1; return share({ x: q.x * img.width, y: q.y * img.height, w: o.box.w * img.width * z, h: o.box.h * img.height * z }, d) > 0.7; })) continue; // already hidden by something
          const c = make(img, d, t); c.shot = shot;
          const old = all.find(o => o.shot === shot && !on.includes(o) && t - o.pts[o.pts.length - 1].t < 1.5 && share(here(o), { ...d, w: d.w * 1.6, h: d.h * 1.6 }) > 0.3); // someone who was out of sight for a moment
          if (old) { old.tr = c.tr; old.tr.w = old.w; old.tr.h = old.h; old.tr.s = d.h / old.h; old.tr.first = old.tr.learn(img, old.tr.fine); old.tr.lately = old.tr.first.slice(); old.tr.latelyC = old.tr.learn(img, old.tr.coarse); old.pts.push({ t, x: d.x, y: d.y, s: old.tr.s }); old.met = old.okAt = t; old.hits++; old.best = Math.max(old.best, d.q); on.push(old); continue; }
          const rt = new Tracker(img, { x: d.x, y: d.y, w: d.w, h: d.h }); // they arrived since the last look, so follow them back to the moment they did
          for (const g of back.slice().reverse()) { const r = rt.next(g.img); if (!r.ok) break; c.pts.unshift({ t: g.t, x: r.x, y: r.y, s: r.s }); }
          all.push(c); on.push(c);
        }
        back = [];
      } else back.push(f);
      on = on.filter(c => t - c.okAt < 0.5 && t - c.met < 2.2);
      if (performance.now() - painted > 40) {
        painted = performance.now(); T = t; progress = clamp((t - a) / Math.max(0.01, b - a), 0, 1); finding.found = all.length;
        finding.boxes = on.map(c => { const q = here(c); return { x: q.x / img.width, y: q.y / img.height, w: q.w * 1.3 / img.width, h: q.h * 1.4 / img.height }; });
        live.width = canvas.width; live.height = canvas.height; show.drawImage(canvas, 0, 0); live.hidden = false; coach(); coachBar(); showTime(); draw(); await breathe();
      }
    }
  } catch (e) { fail = e; console.error(e); }
  live.hidden = true; finding = null; if (id !== loadId) return;
  phase = 'idle'; job = null;
  const good = all.filter(c => c.hits > 1 || c.best > 0.8), iw = Math.round(W * k), ih = Math.round(H * k);
  if (good.length) {
    commit();
    for (const c of good) {
      const d = fresh('pixelate', dur), e = 1 / fps, t0 = c.pts[0].t, t1 = c.pts[c.pts.length - 1].t; d.face = true; d.level = 8; d.n = nextNo(d);
      d.box = { x: 0, y: 0, w: c.w * 1.35 / iw, h: c.h * 1.45 / ih };
      d.pts = c.pts.map(q => ({ t: q.t, x: q.x / iw, y: (q.y - c.h * q.s * 0.06) / ih, s: q.s })); d.seen = d.pts.map(q => ({ ...q })); d.x = d.box.x = d.pts[0].x; d.y = d.box.y = d.pts[0].y;
      d.from = t0 - a < e * 1.5 ? 0 : Math.max(0, t0 - e * 0.5); d.to = b - t1 < e * 2.5 && !me.stop ? dur : Math.min(dur, t1 + e * 1.5); if (d.to - d.from < 0.1) d.to = Math.min(dur, d.from + 0.1), d.from = Math.min(d.from, d.to - 0.05);
      proj.items.push(d);
    }
    touched();
  }
  seek(good.length ? clamp(home, a, b) : home); ui();
  toast(fail ? 'Finding faces stopped: ' + fail.message : good.length ? `${me.stop ? 'Stopped. ' : ''}Covered ${good.length === 1 ? '1 face' : good.length + ' faces'}. Play it through: faces turned away or very small can be missed.` : 'No faces found. Use Pixelate or Blur to cover them by hand.', good.length > 0);
}
const LOOK = ['kind', 'level', 'shape', 'fill'];
$('allFaces').onclick = () => { commit(); let n = 0; for (const o of proj.items) if (o.face && o !== doc) { for (const k of LOOK) o[k] = doc[k]; n++; } touched(); ui(); toast(`${n + 1} faces now look the same.`); };
$('wipe').onclick = () => { commit(); const n = proj.items.length; proj.items = []; pick(-1); touched(); ui(); toast(`Deleted ${n} objects.`, true); };
function freeSpot(kind) { // the emptiest place nearest the middle
  const b = kind === 'text' ? { w: 0.36, h: 0.14 } : kind === 'image' ? { w: 0.26 * H / W, h: 0.26 } : plainBox(), w = over.clientWidth, h = over.clientHeight; let best = null;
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
  pick(i === proj.sel ? -1 : proj.sel > i ? proj.sel - 1 : proj.sel); touched(); ui(); toast(`Deleted ${d.kind === 'text' ? 'the text' : d.kind === 'captions' ? 'the captions' : title(d)}.`, true);
}
const remove = () => removeAt(proj.sel);
$('list').addEventListener('click', e => { const l = e.target.closest('li'); if (!l) return; const i = +l.dataset.i; if (e.target.closest('.lbin')) removeAt(i); else { pick(i); ui(); } });
$('allObj').onclick = () => { phase = 'idle'; pick(-1); ui(); };
$('rail').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.add; if (k === 'hide') return openMenu(); if (k === 'size') { closeMenu(); video.pause(); if (phase === 'armed') phase = 'idle'; tool = pen = null; pick(-1); sizing = true; ui(); return $('shapeSec').scrollIntoView({ block: 'nearest' }); } if (k === 'sound' || k === 'captions') addNow(k); else if (k) choose(k); });
const closeMenu = () => { $('menu').hidden = true; $('hideBtn').setAttribute('aria-expanded', 'false'); };
function openMenu() { const m = $('menu'), on = m.hidden; if (!on) return closeMenu(); const b = $('hideBtn').getBoundingClientRect(); m.hidden = false; $('hideBtn').setAttribute('aria-expanded', 'true'); const side = innerWidth > 899; m.style.left = clamp(side ? b.right + 12 : b.left - 60, 8, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = clamp(side ? b.top - 40 : b.top - m.offsetHeight - 10, 8, innerHeight - m.offsetHeight - 8) + 'px'; m.querySelector('button').focus({ preventScroll: true }); }
$('menu').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.add; closeMenu(); if (k === 'faces') coverFaces(); else if (k) choose(k); });
addEventListener('pointerdown', e => { if (!$('menu').hidden && !e.target.closest('#menu,#hideBtn')) closeMenu(); }, true);
$('shape9').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v === undefined) return; commit(); proj.shape.r = +v; sizing = true; touched(); ui(); });
$('keepOn').addEventListener('change', e => { commit(); proj.shape.on = e.target.value; touched(); ui(); });
$('dup').onclick = $('dupe').onclick = () => copyAt(proj.sel);
$('del').onclick = $('bin').onclick = () => { remove(); over.focus({ preventScroll: true }); };
$('clear').onclick = () => { commit(); const p = textAt(T); Object.assign(doc, { x: p.x, y: p.y, pts: [], seen: [], dense: true }); if (boxy()) { doc.box.x = p.x; doc.box.y = p.y; } doc.lost = null; fixing = false; phase = 'idle'; touched(); ui(); };
async function loadFont() { try { await document.fonts.load(`${weight(doc)} 40px "${FONTS[doc.font][1]}"`, doc.text || 'A'); } catch {} draw(); }
const loadFonts = () => Promise.all(proj.items.filter(d => d.kind === 'text' || d.kind === 'captions').map(d => document.fonts.load(`${weight(d)} 40px "${FONTS[d.font][1]}"`, d.text || 'A').catch(() => {}))).then(draw);
const HOW = { follow: ['It sticks to something in the video.', 'The cover sticks to something in the video.'], drag: ['Move it by hand while the video plays.', 'Move the cover by hand while the video plays.'], points: ['Place it at a few moments. The gaps fill in.', 'Place the cover at a few moments. The gaps fill in.'] };

function ui() {
  const busy = phase === 'following' || phase === 'recording' || !!writing, c = boxy(), has = doc.kind !== 'none';
  const v = (id, x) => { if ($(id).value !== String(x)) $(id).value = x; };
  for (const k of ['text', 'font', 'color', 'smooth', 'level', 'fill', 'track', 'lead', 'edge', 'backA', 'round', 'pad', 'alpha', 'shade']) v(k, doc[k]);
  v('power', doc.power); $('refind').checked = doc.refind; $('invert').checked = doc.invert; v('palpha', doc.alpha); v('pfill', doc.fill);
  v('back2', doc.back); $('grow').checked = doc.grow; $('levelOut').textContent = doc.level;
  for (const r of document.querySelectorAll('#panel input[type=range]')) r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
  showTurn(); showSize();
  for (const b of $('styles').children) b.setAttribute('aria-pressed', !!(b.dataset.k === 'bold' ? doc.bold ?? !!FONTS[doc.font][4] : doc[b.dataset.k]));
  $('text').style.fontFamily = `"${FONTS[doc.font][1]}", system-ui`; $('rowEdge').hidden = doc.behind !== 'edge'; for (const i of ['rowBackA', 'rowRound', 'rowPad']) $(i).hidden = doc.behind !== 'box'; $('rowShade').hidden = doc.shadow === 'none';
  $('wipe').hidden = proj.items.length < 2 || has; $('allFaces').hidden = !(doc.face && proj.items.filter(o => o.face).length > 1); $('length').hidden = has || !ready;
  for (const id of ['mode', 'behind', 'align', 'shadow', 'speed', 'kind', 'shape', 'enter', 'leave', 'how', 'spot']) for (const b of $(id).children) { b.setAttribute('aria-pressed', b.dataset.v == doc[id]); b.disabled = busy; }
  $('props').hidden = !has; $('none').hidden = has; $('del').hidden = !has; $('kindName').textContent = has ? title(doc) : 'Objects'; $('allObj').hidden = !has;
  if (!has) { $('hint').hidden = !!proj.items.length; $('list').innerHTML = proj.items.map((d, i) => `<li data-i="${i}"><button class="pickit ${tone(d)}"><svg class="ic"><use href="#i-${d.invert ? 'focus' : d.kind}"/></svg><span></span><small></small></button><button class="lbin"><svg class="ic"><use href="#i-bin"/></svg></button></li>`).join(''); [...$('list').children].forEach((l, i) => { const d = proj.items[i]; l.querySelector('span').textContent = title(d); l.querySelector('small').textContent = status(d); l.querySelector('.lbin').setAttribute('aria-label', 'Delete ' + title(d)); }); }
  $('bin').setAttribute('aria-label', 'Delete ' + title(doc)); document.body.classList.toggle('placing', !!tool);
  $('kindIcon').style.display = has ? '' : 'none'; if (has) $('kindIcon').firstElementChild.setAttribute('href', '#i-' + (doc.invert ? 'focus' : doc.kind));
  $('modeSay').textContent = HOW[doc.mode][+c].replace('cover', doc.kind === 'zoom' ? 'zoom' : 'cover'); const caps = doc.kind === 'captions'; $('textLook').hidden = doc.kind !== 'text' && !caps; $('text').hidden = caps; $('rowTurn1').hidden = caps; $('fxLook').hidden = !label(doc); $('zoomLook').hidden = doc.kind !== 'zoom'; $('soundLook').hidden = doc.kind !== 'sound'; $('capLook').hidden = !caps; $('moveLook').hidden = placeless(); if (caps) capUi();
  $('shapeSec').hidden = has || !ready; for (const b of $('shape9').children) b.setAttribute('aria-pressed', Math.abs(b.dataset.v - proj.shape.r) < 0.001);
  $('rowKeep').hidden = !proj.shape.r; const can = proj.items.filter(d => !placeless(d)), ks = can.map(d => d.id + title(d)).join('|') + proj.shape.on; if ($('keepOn').dataset.k !== ks) { $('keepOn').dataset.k = ks; $('keepOn').replaceChildren(...[{ id: '', t: 'Nothing, I’ll drag it' }, ...can.map(d => ({ id: d.id, t: title(d) }))].map(o => { const e = document.createElement('option'); e.value = o.id; e.textContent = o.t.slice(0, 40); return e; })); $('keepOn').value = can.some(d => d.id === proj.shape.on) ? proj.shape.on : ''; }
  $('rowRefind').hidden = doc.mode !== 'follow'; $('split').disabled = !has || busy || caps; $('dup').hidden = !has || caps; $('picLook').hidden = doc.kind !== 'image'; $('rowPfill').hidden = doc.pic[0] !== 's'; $('coverLook').hidden = !cover();
  $('rowLevel').hidden = doc.kind === 'block'; $('rowFill').hidden = doc.kind !== 'block'; $('weak').hidden = doc.kind === 'block' || doc.level > 5 || doc.invert;
  $('rowSpeed').hidden = doc.mode !== 'drag'; $('fine').hidden = doc.mode === 'points'; $('rowGrow').hidden = doc.mode !== 'follow'; $('clear').hidden = !doc.pts.length;
  $('clear').disabled = phase !== 'idle'; $('lblBack').hidden = doc.behind === 'none'; $('del').disabled = busy;
  for (const b of $('rail').children) if (b.dataset.add) { b.disabled = !ready || busy; b.setAttribute('aria-pressed', tool === b.dataset.add || (b.dataset.add === 'hide' && (!!finding || ['pixelate', 'blur', 'block', 'focus'].includes(tool))) || (b.dataset.add === 'size' && sizing && !has)); }
  const icon = video.paused ? 'play' : 'pause'; if ($('play').dataset.i !== icon) { $('play').dataset.i = icon; $('play').innerHTML = ICON[icon]; $('play').setAttribute('aria-label', icon === 'play' ? 'Play' : 'Pause'); }
  $('play').disabled = !ready || phase !== 'idle'; $('back').disabled = $('fwd').disabled = !ready || phase === 'following' || phase === 'recording';
  $('undo').disabled = !past.length || busy; $('redo').disabled = !future.length || busy; $('save').disabled = !ready || busy;
  lanes(); marks(); cutUi(); lastClock = ''; showTime(); coach(); draw();
}
$('play').onclick = play; $('back').onclick = () => frame(-1); $('fwd').onclick = () => frame(1);
$('undo').onclick = () => travel(past, future); $('redo').onclick = () => travel(future, past);
addEventListener('keydown', e => {
  if ($('dlg').open || $('ask').open || $('pics').open) return;
  if (e.key === 'Escape' && !$('menu').hidden) return closeMenu();
  if (e.key === 'Escape' && writing) return void (writing.stop = true);
  if (e.key === 'Escape' && hold && phase !== 'recording') { hold = null; pen = null; }
  if (e.key === 'Escape' && phase === 'following') return void (job.stop = true);
  const el = e.target, typing = /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/radio|checkbox|range|color/.test(el.type));
  if ((e.ctrlKey || e.metaKey) && !typing && /^[zy]$/i.test(e.key)) { e.preventDefault(); return e.shiftKey || e.key.toLowerCase() === 'y' ? travel(future, past) : travel(past, future); }
  if (typing && e.key === 'Escape') return void el.blur();
  if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === 'd' && doc.kind !== 'none') { e.preventDefault(); return copyAt(proj.sel); }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape' && phase === 'armed') { phase = 'idle'; return ui(); }
  if (e.key === 'Escape' && phase === 'idle') { if (tool) tool = pen = null; else if (fixing) fixing = false; else pick(-1); return ui(); }
  const quick = { i: () => setStart(T), o: () => setEnd(T), s: split, t: () => { const g = coach.acts?.find(a => /^(Track it|Keep tracking|Track from here)$/.test(a.t)); g?.f(); } }[e.key.toLowerCase()];
  if (quick && ready && phase === 'idle' && doc.kind !== 'none') { e.preventDefault(); return quick(); }
  if (e.key === ' ' && !/^(BUTTON|INPUT)$/.test(el.tagName)) { e.preventDefault(); return play(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !el.closest('button')) { e.preventDefault(); return remove(); }
  const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!a || !ready || el.type === 'range') return;
  if (el === over) { if (phase !== 'idle') return; e.preventDefault(); if (doc.kind === 'none') return; video.pause(); const k = e.shiftKey ? 0.05 : 0.005;
    if (boxy() && armedBox()) { commit('nudge'); doc.box.x = clamp(doc.box.x + a[0] * k, 0, 1); doc.box.y = clamp(doc.box.y + a[1] * k, 0, 1); follower(); touched(); }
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
  const id = ++loadId; ready = false; writing = null; sizing = false; phase = 'idle'; media = null; tool = pen = null; fixing = false; past = []; future = [];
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
  fps = 30; hasSound = false;
  try { const m = await openMedia(); hasSound = !!(await m.input.getPrimaryAudioTrack()); const st = await m.track.computePacketStats(120); if (st.averagePacketRate > 1) fps = clamp(st.averagePacketRate, 5, 240); } catch (e) { console.warn(e); }
  if (id !== loadId) return;
  still0.width = 1; proj = { items: [], sel: -1, cut: { a: 0, b: dur }, shape: { r: 0, x: 0.5, y: 0.5, on: '' } }; if (!opts.restored) { assets.clear(); if (!isSample) store('assets', {}); } else await loadAssets();
  if (id !== loadId) return;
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
  if (/^image\//.test(f.type) && ready && phase !== 'following' && phase !== 'recording') return addFile(f, f.name);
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
  const v0 = baseView(0), cropped = proj.shape.r > 0 || proj.items.some(d => d.kind === 'zoom'), ow = even(w * v0.w), oh = even(h * v0.h);
  const page = (pw, ph) => { const c = document.createElement('canvas'); c.width = pw; c.height = ph; return c; }, canvas = page(w, h), g = canvas.getContext('2d', { alpha: false }), shot = cropped ? page(ow, oh) : canvas, sg = cropped ? shot.getContext('2d', { alpha: false }) : g;
  const audio = await input.getPrimaryAudioTrack(), aopt = {}, shift = trimmed() ? proj.cut.a : 0; // frame times count from the trimmed start
  if (audio) {
    const c = audio.codec ?? (await audio.getCodec?.()), aac = await MB.canEncodeAudio('aac'); if (!['aac', 'mp3'].includes(c) && aac) aopt.codec = 'aac';
    if (proj.items.some(d => d.kind === 'sound')) Object.assign(aopt, { forceTranscode: true, codec: aac ? 'aac' : 'opus', process: s => {
      const n = s.numberOfChannels, r = s.sampleRate, t0 = s.timestamp + shift, near = proj.items.some(d => d.kind === 'sound' && d.from < t0 + s.duration && d.to > t0); if (!near) return s;
      const a = new Float32Array(s.allocationSize({ planeIndex: 0, format: 'f32' }) / 4); s.copyTo(a, { planeIndex: 0, format: 'f32' });
      for (let i = 0; i < s.numberOfFrames; i++) { const t = t0 + i / r, q = hushed(t); if (q) { const v = q.how === 'bleep' ? Math.sin(t * 2000 * Math.PI) * 0.18 : 0; for (let c = 0; c < n; c++) a[i * n + c] = v; } }
      return new MB.AudioSample({ data: a, format: 'f32', numberOfChannels: n, sampleRate: r, timestamp: s.timestamp });
    } });
  }
  const paint = t => {
    if (cropped) { const v = viewAt(t), kx = ow / (v.w * w), ky = oh / (v.h * h); sg.setTransform(kx, 0, 0, ky, -v.x * w * kx, -v.y * h * ky); sg.imageSmoothingQuality = 'high'; sg.drawImage(canvas, 0, 0); }
    drawAll(sg, w, h, t, canvas, w, h); if (cropped) sg.setTransform(1, 0, 0, 1, 0, 0);
    drawCaptions(sg, 0, 0, ow, oh, t);
  };
  const output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
  const cv = await MB.Conversion.init({ input, output, tracks: 'primary', audio: aopt,
    ...(trimmed() ? { trim: { start: proj.cut.a, end: Math.min(dur, proj.cut.b) } } : {}), video: { codec, forceTranscode: true, quality: MB.QUALITY_VERY_HIGH, allowTransformationMetadata: false, processedWidth: ow, processedHeight: oh,
      process: s => { s.draw(g, 0, 0, w, h); paint(s.timestamp + shift); return shot; } } });
  if (me !== turnNo) return null;
  conv = cv;
  if (!cv.isValid) throw new Error('This file’s format can’t be turned into an MP4 here.');
  cv.onProgress = p => { if (me !== turnNo) return; $('ebar').firstElementChild.style.width = p * 100 + '%'; $('dt').textContent = `Making your video, ${Math.round(p * 100)}%`; };
  await cv.execute();
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), silent: !!audio && cv.discardedTracks.some(d => d.track === audio), codec, w: ow, h: oh };
}
// Some characters aren't allowed in file names, and one of them would lose the .mp4 ending.
const outName = () => ((fileName || '').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim().slice(0, 120) || 'video') + '-edited.mp4';
function endDialog() { turnNo++; conv?.cancel().catch(() => {}); conv = null; const r = $('result'); r.pause(); if (r.src) { URL.revokeObjectURL(r.src); r.removeAttribute('src'); r.load(); } result = null; }
$('save').onclick = async () => {
  if (phase === 'armed') phase = 'idle';
  tool = pen = null; video.pause(); ui();
  if (!trimmed() && !proj.shape.r && !proj.items.some(d => (d.kind !== 'text' || d.text.trim()) && (d.kind !== 'captions' || d.lines.length))) return toast('Nothing to save yet. Add something or trim the video first.');
  const me = ++turnNo; result = null;
  $('dt').textContent = 'Making your video'; $('dp').textContent = 'Every frame is being redrawn with your objects. Keep this page open.'; $('dclose').textContent = 'Cancel';
  $('ebar').hidden = false; $('ebar').firstElementChild.style.width = '0'; $('result').hidden = $('dsave').hidden = true; $('dlg').showModal();
  try {
    const r = await makeVideo(me); if (!r || me !== turnNo) return;
    result = r; conv = null; $('dt').textContent = 'Your video is ready';
    const and = l => l.map(title).join(', ').replace(/, ([^,]*)$/, ' and $1'), stuck = proj.items.filter(d => cover(d) && d.lost == null && d.mode === 'follow' && !d.pts.length), gone = proj.items.filter(d => cover(d) && d.lost != null), off = proj.items.filter(d => cover(d) && !d.invert && d.lost == null && d.gaps.length);
    $('dp').textContent = (stuck.length ? `${and(stuck)} ${stuck.length > 1 ? 'aren’t tracked, so they stay' : 'isn’t tracked, so it stays'} in one spot. ` : '') + (gone.length ? `${and(gone)} lost track part way, so check that nothing shows. ` : '') + (off.length ? `${and(off)} went out of sight and came back, so check the scene changes. ` : '') + `${r.w} × ${r.h}, ${(r.blob.size / 1e6).toFixed(1)} MB.` + (r.silent ? ' The sound couldn’t be copied from this file.' : '') + (r.codec !== 'avc' ? ' This browser saved it in a newer format, so an older player may not open it.' : '');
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
drawLooks(); Promise.all(LOOKS.map(l => document.fonts.load(`${weight({ ...PLAIN, ...l })} 36px "${FONTS[l.font][1]}"`, 'Aa').catch(() => {}))).then(drawLooks);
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
