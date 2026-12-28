'use strict';
{
const $ = id => document.getElementById(id);
const LIB = ['./lib/mediabunny.min.mjs'];
const SPEECH = 'speech/worker.js';
const video = $('video'), over = $('over'), live = $('live'), octx = over.getContext('2d');
const newId = () => Math.random().toString(36).slice(2, 9);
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
  id: newId(), invert: false, gaps: [], refind: true, enter: 'none', leave: 'none', power: 2, how: 'mute', lines: [], spot: 'bottom', grow: kind !== 'text', aim: !label({ kind }), still: false, rot: 0, smooth: 0.25, speed: 0.5 });
let proj = { items: [], sel: -1, cut: { a: 0, b: 1 }, shape: { r: 0, x: 0.5, y: 0.5, on: '' } }, doc = fresh('none', 1), past = [], future = [], lastKey = '', lastAt = 0;
const cover = (d = doc) => d.kind === 'pixelate' || d.kind === 'blur' || d.kind === 'block'; // hides something
const boxy = (d = doc) => cover(d) || d.kind === 'zoom'; // sits exactly on what it tracks
const placeless = (d = doc) => d.kind === 'sound' || d.kind === 'captions'; // has times but nothing to drag on the video
/* Every object has its own colour, on its bar and on the video. Objects that share a row on the timeline share a colour. */
const HUES = ['#2fe3cc', '#8ea2ff', '#ff7ac4', '#8be05a', '#c3a6ff', '#ffd54a', '#ff8a7d', '#66d2ff']; // the bright versions for drawing on the video; index.html has the ones for bars
const bright = d => (d.kind === 'none' || placeless(d) ? '#ff7d1f' : HUES[d.hue || 0]);
function newHue(d) { // the one used least so far
  const used = new Map(); for (const o of proj.items) if (o !== d && o.hue !== undefined && !placeless(o)) used.set(o.row, o.hue);
  const n = HUES.map((_, i) => [...used.values()].filter(h => h === i).length); return n.indexOf(Math.min(...n));
}
function ownRow(d) { d.row = newId(); d.hue = newHue(d); }
const frameKey = d => [d.box.x, d.box.y, d.box.w, d.box.h].map(v => v.toFixed(4)).join(); let frameKeys = new WeakMap(); // to notice when a frame has been moved
let picking = false, where = 'on', waiting = null; // picking = something in the video is framed and nothing is on it yet
let sizing = false, writing = null, lineSel = -1, hasSound = false;
function pick(i) { frameKeys = new WeakMap(); picking = false; mend = null; if (i >= 0) sizing = false; lineSel = -1; tool = pen = null; proj.sel = clamp(i, -1, proj.items.length - 1); doc = proj.items[proj.sel] || fresh('none', dur); frameKeys.set(doc, frameKey(doc)); if (phase === 'armed') phase = 'idle'; learn(); }
function restore(json) {
  const p = JSON.parse(json);
  proj = p.items ? p : { items: [{ ...fresh('text', dur), aim: true, ...p }], sel: 0 }; // projects from before there were several objects
  proj.items.forEach((d, i) => { d.aim ??= true; d.n ??= i + 1; d.rot ??= 0; const base = fresh(d.kind, dur); for (const k of ['id', 'invert', 'gaps', 'refind', 'enter', 'leave', 'power', 'how', 'lines', 'spot']) if (d[k] === undefined) d[k] = base[k]; for (const k in PLAIN) if (d[k] === undefined) d[k] = PLAIN[k];
    if (d.lost != null) d.gaps.push([d.lost, 1e9, 0, d.halt ? { stop: 1 } : {}]); delete d.lost; delete d.halt; d.row ??= d.id; d.hue ??= newHue(d); });
  proj.cut ??= { a: 0, b: dur }; proj.cut.b = Math.min(proj.cut.b, dur); if (!(proj.cut.a < proj.cut.b)) proj.cut = { a: 0, b: dur };
  proj.shape ??= { r: 0, x: 0.5, y: 0.5, on: '' };
  pick(proj.sel);
}
const title = d => (d.kind === 'text' ? d.text.trim().replace(/\s+/g, ' ') || 'Text' : d.kind === 'captions' ? 'Captions' : `${d.face ? 'Face' : d.invert ? 'Focus' : d.kind === 'sound' ? (d.how === 'mute' ? 'Mute' : 'Bleep') : NAMES[d.kind]} ${d.n}`);
const status = d => (d.kind === 'sound' ? clock(d.to - d.from) : d.kind === 'captions' ? (d.lines.length ? d.lines.length + (d.lines.length === 1 ? ' line' : ' lines') : 'Empty') : d.seen.length ? (l => (l.length ? (l.length === 1 && l[0].g[3]?.stop ? `Stopped at ${clock(l[0].a)}` : `Tracked, ${l.length} gap${l.length > 1 ? 's' : ''}`) : 'Tracked'))(holesOf(d)) : d.pts.length > 1 ? (d.dense ? 'Moved by hand' : d.pts.length + ' points') : untracked(d) ? 'Not tracked yet' : 'Stays still');

let fileName = '';
let W = 16, H = 9, dur = 1, fps = 30, T = 0;      // T = time of the frame on screen
let file = null, isSample = false, media = null;  // media = {MB, input, track} once the file is opened for frame reading
let phase = 'idle';                               // idle | armed | recording | following
let tool = null, pen = null; // tool = the kind being placed; pen = the click or box being drawn on the video
let job = null, progress = 0, ready = false, loadId = 0;

const snap = () => JSON.stringify(proj);
function commit(key = '') { // call before a change; quick repeats of the same change count as one
  if (picking) return; // nothing has been added yet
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

/* ---------- Parts: one object whose look changes partway ----------
   d.parts lists where each part starts and how it looks. The part being edited (d.part) lives in the object's own fields,
   so everything that edits an object edits that part. Movement belongs to the whole object. */
const looksOf = d => (cover(d) ? ['kind', 'level', 'shape', 'fill', 'rot'] : d.kind === 'zoom' ? ['power'] : label(d) ? [...Object.keys(PLAIN), 'font', 'size', 'color', 'behind', 'back', 'fill', 'rot'] : []);
const readLook = d => { const v = {}; for (const k of looksOf(d)) v[k] = d[k]; if (cover(d)) { v.bw = d.box.w; v.bh = d.box.h; } return v; };
function wear(d, v) { for (const k in v) if (k === 'bw') d.box.w = v.bw; else if (k === 'bh') d.box.h = v.bh; else d[k] = v[k]; }
const partAt = (t, d = doc) => { let i = 0; if (d.parts) while (i < d.parts.length - 1 && t >= d.parts[i + 1].t - 0.5 / fps) i++; return i; };
const partStart = (d, i) => (i ? d.parts[i].t : d.from), partEnd = (d, i) => (d.parts && i < d.parts.length - 1 ? d.parts[i + 1].t : d.to);
const stow = d => { if (d.parts) d.parts[d.part].v = readLook(d); };
const GLIDE = ['rot', 'bw', 'bh', 'size', 'alpha', 'power', 'backA', 'round', 'pad', 'edge', 'track', 'lead'];
// How d looks at time t. A smooth change finishes exactly where the new part starts, so that moment looks the way it was set.
function lookAt(t, d) {
  if (!d.parts) return d;
  const i = partAt(t, d), get = j => (j === d.part ? readLook(d) : d.parts[j].v), v = { ...get(i) }, n = d.parts[i + 1];
  if (n && !n.cut) {
    const win = Math.min(0.3, (n.t - Math.max(partStart(d, i), d.from)) / 2), u = win > 0.01 ? clamp((t - (n.t - win)) / win, 0, 1) : 0;
    if (u > 0) { const k = u * u * (3 - 2 * u), b = get(i + 1); for (const key of GLIDE) if (typeof v[key] === 'number' && typeof b[key] === 'number') { let gap = b[key] - v[key]; if (key === 'rot') gap = ((gap + 180) % 360 + 360) % 360 - 180; v[key] += gap * k; } }
  }
  const o = { ...d, box: { ...d.box } }; wear(o, v); return o;
}
let scope = 'here', known = null;
const canPart = (d = doc) => !placeless(d) && d.kind !== 'none' && (d.pts.length > 1 || !!d.parts);
const learn = () => { known = { d: doc, part: doc.part || 0, v: readLook(doc) }; };
// Runs after every edit: a change to the look partway along starts a new part there, unless it's meant for the whole object.
function sortParts() {
  if (doc.kind === 'none') return void (known = null);
  if (!known || known.d !== doc || known.part !== (doc.part || 0)) return learn();
  const now = readLook(doc), diff = Object.keys(now).filter(k => now[k] !== known.v[k]);
  if (!diff.length) return;
  if (scope === 'all') { if (doc.parts) for (const p of doc.parts) for (const k of diff) if (p.v) p.v[k] = now[k]; }
  else if (canPart() && (phase === 'idle' || phase === 'armed') && T <= doc.to + 1e-3 && T > Math.max(doc.from, partStart(doc, partAt(T))) + 1.2 / fps) {
    if (!doc.parts) { doc.parts = [{ t: 0, v: null }]; doc.part = 0; }
    doc.parts[doc.part].v = known.v; doc.parts.splice(++doc.part, 0, { t: T, v: null });
    const d = doc, at = T; toast(`Changed from ${clock(T)} on.`, false, ['Change all of it', () => wholeThing(d, at)]);
  }
  learn();
}
function syncPart() { // the playhead moved into another part: that's the one to edit now
  if (!doc.parts || !video.paused || hold || phase === 'following' || phase === 'recording') return false;
  const i = partAt(T); if (i === doc.part) return false;
  stow(doc); wear(doc, doc.parts[i].v); doc.part = i; learn(); return true;
}
function wholeThing(d, at) { // turn the newest change into one for the whole object
  const i = d === doc && doc.parts ? doc.parts.findIndex((p, j) => j && p.t === at) : -1; if (i < 1 || busyNow()) return;
  commit(); stow(doc); const a = doc.parts[i - 1].v, b = doc.parts[i].v;
  for (const k in b) if (b[k] !== a[k]) for (const p of doc.parts) p.v[k] = b[k];
  dropPart(i);
}
function dropPart(i) {
  stow(doc); doc.parts.splice(i, 1); doc.part = Math.min(partAt(T), doc.parts.length - 1); wear(doc, doc.parts[doc.part].v);
  if (doc.parts.length < 2) { delete doc.parts; delete doc.part; }
  learn(); touched(); ui();
}
// Give one part its own bar. What came before and after stays as it was.
function ownTrack(i, into) { // into = a row to put it on
  if (!doc.parts || busyNow()) return;
  commit(); video.pause(); stow(doc);
  const a = Math.max(doc.from, partStart(doc, i)), b = Math.min(doc.to, partEnd(doc, i)), base = JSON.stringify(doc), add = [];
  const make = (from, to, j) => { const d = JSON.parse(base); d.id = newId(); d.from = from; d.to = to; if (j !== undefined) { wear(d, d.parts[j].v); delete d.parts; delete d.part; } return d; };
  const mid = make(a, b, i), after = b < doc.to - 0.05 ? make(b, doc.to) : null;
  if (a > doc.from + 0.05) { doc.to = a; add.push(mid); } else { proj.items.splice(proj.sel, 1, mid); }
  if (after) add.push(after);
  for (const d of add) { d.n = nextNo(d); proj.items.splice(proj.sel + 1 + add.indexOf(d), 0, d); }
  for (const d of proj.items) tidy(d);
  if (into) joinRow(mid, into); else if (mates(mid).length) ownRow(mid);
  pick(proj.items.indexOf(mid)); touched(); seek(Math.max(a + 0.5 / fps, Math.min(T, b - 0.5 / fps))); ui(); toast(into ? 'That part moved to the other row.' : 'That part has its own bar now.', true);
}
function tidy(d) { // forget parts that fall outside the bar
  if (!d.parts) return; stow(d);
  let i = d.parts.length - 1; while (i > 0 && d.parts[i].t >= d.to - 0.5 / fps) i--; d.parts.length = i + 1;
  let j = 0; while (j < d.parts.length - 1 && d.parts[j + 1].t <= d.from + 0.5 / fps) j++; d.parts.splice(0, j); d.part = 0; wear(d, d.parts[0].v);
  if (d.parts.length < 2) { delete d.parts; delete d.part; }
}

/* ---------- Where is an object at time t? ---------- */
let smoothed = new WeakMap();
function touched() { const k = frameKey(doc), was = frameKeys.get(doc); if (was !== undefined && was !== k && untracked(doc)) doc.at = T; frameKeys.set(doc, k); sortParts(); smoothed.delete(doc); camPaths.delete(doc); saveSoon(); }
function smoothPath(d = doc) {
  const kept = smoothed.get(d); if (kept) return kept;
  const done = v => { smoothed.set(d, v); return v; };
  const p = d.pts, sig = d.smooth * d.smooth * 0.6;
  if (!d.dense || sig < 0.004 || p.length < 3) return done(p);
  const a = [], b = []; for (let i = 0, k = 0; i < p.length; i++) { if (p[i].j) k = i; a[i] = k; } for (let i = p.length - 1, k = i; i >= 0; i--) { b[i] = k; if (p[i].j) k = i - 1; } // a point marked j is a jump: nothing is evened out across it
  return done(p.map((q, i) => {
    const r = Math.min(sig * 2.5, q.t - p[a[i]].t, p[b[i]].t - q.t); // even on both sides, so the ends stay put
    let x = 0, y = 0, s = 0, w = 0;
    const add = o => { const g = Math.exp(-((o.t - q.t) ** 2) / (2 * sig * sig)); x += o.x * g; y += o.y * g; s += o.s * g; w += g; };
    for (let j = i; j >= a[i] && q.t - p[j].t <= r + 1e-6; j--) add(p[j]);
    for (let j = i + 1; j <= b[i] && p[j].t - q.t <= r + 1e-6; j++) add(p[j]);
    return { t: q.t, x: x / w, y: y / w, s: s / w, ...(q.j ? { j: 1 } : {}) };
  }));
}
function between(p, t, curve) {
  if (t <= p[0].t) return p[0];
  const n = p.length - 1;
  if (t >= p[n].t) return p[n];
  let a = 0, b = n;
  while (b - a > 1) { const m = (a + b) >> 1; p[m].t <= t ? (a = m) : (b = m); }
  const A = p[a], B = p[b], d = B.t - A.t || 1e-6, u = (t - A.t) / d;
  if (B.j) return A; // it jumps to B, it doesn't glide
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
// gaps = stretches where the thing it tracks was out of sight: [from, to] means it's off there, [from, to, 1] means it was kept on anyway
const gapAt = (t, d = doc) => d.gaps?.find(g => t > g[0] + 1e-3 && t < g[1] - 1e-3), offGaps = d => d.gaps.filter(g => !g[2] && g[1] > d.from && g[0] < d.to);
const shown = (t, d = doc) => { const g = lit(t, d) && gapAt(t, d); return lit(t, d) && !(g && !g[2]); };
// Stopped inside a gap: the tracking frame waits there, ready to be put back on the thing.
let mend = null;
const frameNow = g => { // the tracking frame as it stands at this moment
  const q = boxy() || !doc.seen.length ? textAt(T) : between(doc.seen, T), z = doc.grow || !boxy() ? q.s : 1;
  return { g, id: doc.id, t: T, x: q.x, y: q.y, w: doc.box.w * z, h: doc.box.h * z, rot: boxy() ? 0 : doc.box.rot || 0 };
};
function syncMend() {
  if (hold && mend) return;
  if (!video.paused || phase !== 'idle' || tool || picking || doc.kind === 'none' || doc.mode !== 'follow' || !doc.pts.length || !lit(T, doc)) return void (mend = null);
  if (mend?.fix) { if (mend.id === doc.id && Math.abs(T - mend.t) < 1.6 / fps) return; mend = null; } // it belongs to this one moment
  const g = gapAt(T); if (!g || covering(T)) return void (mend = null);
  if (mend && mend.g[0] === g[0] && mend.g[1] === g[1] && mend.id === doc.id && (mend.moved || Math.abs(mend.t - T) < 1e-3)) { mend.g = g; return; }
  mend = frameNow(g); const m = g[3]; if (m?.x !== undefined && Math.abs(m.t - T) < 2.5 / fps) Object.assign(mend, { x: m.x, y: m.y, w: doc.box.w * m.s, h: doc.box.h * m.s, maybe: true });
}
const covering = (t, d = doc) => proj.items.find(o => o !== d && o.row === d.row && shown(t, o)); // the object on the same row that takes over here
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
  tNow = t; const out = new Map(), holes = proj.items.filter(d => cover(d) && d.invert && shown(t, d)).map(d0 => { const d = lookAt(t, d0), p = place?.(d0) || textAt(t, d0), s = d.grow ? p.s : 1; return { x: p.x * w, y: p.y * h, w: d.box.w * w * s, h: d.box.h * h * s, rot: d.rot, shape: d.shape }; }); // what every Focus leaves clear
  for (const text of [false, true]) for (const d of text ? proj.items : [...proj.items].sort((a, b) => b.invert - a.invert)) {
    if (placeless(d) || label(d) !== text) continue;
    if (!shown(t, d)) { if (cover(d) && d.invert && lit(t, d)) drawCover(g, w, h, textAt(t, d), lookAt(t, d), src, sw, sh, holes); continue; } // Focus with nothing in sight hides it all
    const p = place?.(d) || textAt(t, d), L = lookAt(t, d);
    if (d.kind === 'zoom') { if (place && d === doc) out.set(d, { x: p.x * w, y: p.y * h, w: d.box.w * w * (d.grow ? p.s : 1), h: d.box.h * h * (d.grow ? p.s : 1), rot: 0 }); continue; }
    if (!text) { out.set(d, drawCover(g, w, h, p, L, src, sw, sh, holes)); continue; }
    const fx = place && video.paused ? null : entrance(t, d), e = fx ? { ...L, alpha: L.alpha * fx.a } : L;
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
let tNow = 0; // the moment being drawn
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
  const bw = tw + pad * 2.2, bh = up + lh * (lines.length - 1) + pad * 2 + px * 0.06; let x = p.x * w, y = p.y * h;
  if (d.seen?.length && d.inside !== false) { const v = baseView(tNow), a = rad(d.rot), c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), ex = (bw * c + bh * s) / 2 + w * 0.012, ey = (bw * s + bh * c) / 2 + w * 0.012, fit = (q, mid, half, e) => (e > half ? mid : clamp(q, mid - half + e, mid + half - e)); x = fit(x, v.cx * w, v.w * w / 2, ex); y = fit(y, v.cy * h, v.h * h / 2, ey); } // text that follows something stays readable at the edges
  const top = y - bh / 2;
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
    const hops = p.filter(q => q.j).map(q => q.t); for (let u = a; u <= b + step; u += step) raw.push({ ...between(p, u, !d.dense), k: hops.filter(t => t <= u).length });
    for (let i = 0; i < raw.length; i++) { let x = 0, y = 0, w = 0; for (let j = -9; j <= 9; j++) { const q = raw[clamp(i + j, 0, raw.length - 1)], g = q.k === raw[i].k ? Math.exp(-j * j / 32) : 0; x += q.x * g; y += q.y * g; w += g; } out.push({ t: a + i * step, x: x / w, y: y / w, s: 1, ...(i && raw[i].k !== raw[i - 1].k ? { j: 1 } : {}) }); }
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
    const len = Math.min(0.6, (d.to - d.from) / 2), k = ease(Math.min(d.from <= 0.02 ? 1 : clamp((t - d.from) / len, 0, 1), d.to >= dur - 0.02 ? 1 : clamp((d.to - t) / len, 0, 1))), c = camAt(d, t), z = 1 + (lookAt(t, d).power - 1) * k;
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
  if (!playing && doc.kind === 'zoom' && lit(T, doc) && phase === 'idle') { const z = lookAt(T, doc), b = baseView(T), q = textAt(T, doc), vw = b.w / z.power, vh = b.h / z.power, zx = clamp(q.x, vw / 2, 1 - vw / 2), zy = clamp(q.y, vh / 2, 1 - vh / 2); g.setLineDash([7, 5]); g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect((zx - vw / 2) * fw, (zy - vh / 2) * fh, vw * fw, vh * fh); }
}
// A newly selected object's outline settles into place, so it's clear what was picked.
let land = { id: '', at: 0 };
function landing(id) { // 0 when just picked, 1 when settled
  if (land.id !== id) land = { id, at: id && !less.matches ? performance.now() : 0 };
  const u = clamp((performance.now() - land.at) / 300, 0, 1); if (u < 1) requestAnimationFrame(draw);
  return 1 - (1 - u) ** 3;
}
let box = null, outlines = new Map(); // where things are on screen, for grabbing them
const armedBox = () => !!mend || (picking && doc.kind === 'none' && phase === 'idle' && !tool) || (phase === 'idle' && !tool && untracked(doc)); // once there's a path, the frame only comes loose to fix something
// With nothing selected, clicking the video picks what's there.
const open4pick = () => ready && doc.kind === 'none' && !tool && phase === 'idle' && !sizing && !finding && !writing && !picking;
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
// The tracking frame can be turned to fit a tilted thing. A cover is its own frame, so it has just the one angle.
const frameRot = () => (boxy() ? doc.rot : (mend || doc.box).rot || 0);
// The tracking frame is sized for when following first started; later the thing may look bigger or smaller.
const zoom = () => (doc.seen.length && (!boxy() || doc.grow) ? between(doc.seen, T).s : 1);
const frameBox = () => { if (mend) return { x: mend.x, y: mend.y, w: mend.w, h: mend.h, z: 1 }; const z = zoom(), b = doc.box; return { x: b.x, y: b.y, w: b.w * z, h: b.h * z, z }; };
function draw() {
  const r = devicePixelRatio || 1, w = over.clientWidth, h = over.clientHeight;
  if (!w || !ready) return;
  if (syncPart()) queueMicrotask(ui);
  syncMend();
  if (over.width !== Math.round(w * r)) over.width = Math.round(w * r);
  if (over.height !== Math.round(h * r)) over.height = Math.round(h * r);
  octx.setTransform(r, 0, 0, r, 0, 0); octx.clearRect(0, 0, w, h);
  const still = video.paused && phase !== 'following' && phase !== 'recording';
  showView();
  if (still && doc.pts.length > 1) trail(w, h);
  const armed = armedBox(), src = plainFrame();
  // While a cover's frame is being placed, show the cover inside the frame.
  outlines = drawAll(octx, w, h, T, src, src?.videoWidth || src?.width, src?.videoHeight || src?.height, d => (armed && boxy() && d === doc ? { x: frameBox().x, y: frameBox().y, s: mend ? mend.w / doc.box.w : zoom() } : null));
  box = outlines.get(doc) || null;
  const k = landing(still && !tool && (doc.kind !== 'none' || picking) ? doc.id + (doc.aim && armed ? 'f' : '') : '');
  if (box && armed && label(doc) && still) tie(frameBox(), w, h, k);
  if (box && still && !tool && !(armed && boxy())) {
    outline(box, k);
    const c = cornerSpot(box, w, h); knob(c.x, c.y, '#fff');
  }
  if (box && still && !tool && (phase === 'idle' || phase === 'armed') && doc.kind !== 'zoom') spinner(box, w, h);
  let b = null;
  if (armed) b = frameBox();
  else if (doc.mode === 'follow' && doc.seen.length && still && !boxy() && T <= doc.seen[doc.seen.length - 1].t + 0.05) { const s = between(doc.seen, T); b = { x: s.x, y: s.y, w: doc.box.w * s.s, h: doc.box.h * s.s }; }
  if (phase === 'following' && job?.legs) { for (const l of job.legs) if (l.now) target(l.now, w, h, false, 1, l.j.d); }
  else if (b && (shown(T) || mend)) target(b, w, h, armed, armed ? k : 1);
  if (still && !tool && !finding && phase === 'idle') for (const d of proj.items) if (d !== doc && untracked(d) && shown(T, d)) target({ ...d.box }, w, h, false, 1, d); // the others that are waiting to be tracked
  if (hovered && hovered !== doc && outlines.get(hovered) && !tool && !hold && still) { const o = outlines.get(hovered); octx.save(); octx.setLineDash([5, 4]); outline(o); octx.restore(); }
  if (finding) for (const q of finding.boxes) target(q, w, h, false);
  if (pen && (tool || aiming() || open4pick())) ghost(w, h);
  placeWhat(w, h);
  let off = null;
  if (mend && still) off = box ? null : { x: mend.x * w, y: mend.y * h, w: mend.w * w, h: mend.h * h, rot: frameRot() };
  else if (!box && still && phase === 'idle' && !tool && doc.kind !== 'none' && !placeless()) {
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
// A dotted line from the object to what it's about to follow.
function tie(b, w, h, k) {
  const x = b.x * w, y = b.y * h, edge = (o, tx, ty, gap) => { const q = into(o, tx, ty), r = Math.max(Math.abs(q.x) / (o.w / 2 + gap), Math.abs(q.y) / (o.h / 2 + gap), 1e-6); return r <= 1 ? null : from(o, q.x / r, q.y / r); };
  const a = edge(box, x, y, 6), f = edge({ x, y, w: b.w * w, h: b.h * h, rot: frameRot() }, box.x, box.y, 5); if (!a || !f || Math.hypot(a.x - f.x, a.y - f.y) < 10 || (f.x - a.x) * (x - box.x) + (f.y - a.y) * (y - box.y) < 0) return;
  octx.save(); octx.globalAlpha = k; octx.lineCap = 'round'; octx.setLineDash([0.1, 7]); octx.beginPath(); octx.moveTo(a.x, a.y); octx.lineTo(f.x, f.y); octx.lineWidth = 5; octx.strokeStyle = '#17191e90'; octx.stroke(); octx.lineWidth = 3.4; octx.strokeStyle = '#ff7d1f'; octx.stroke(); octx.restore();
}
function ghost(w, h) { // what you'd get if you clicked here
  const b = penBox();
  if (tool === 'text' || tool === 'image') { const d = { ...fresh(tool, dur), alpha: 0.75, pic: toolPic, fill: '#ff3b30' }; (tool === 'text' ? drawText : drawPic)(octx, w, h, { x: b.x, y: b.y, s: 1 }, d); }
  else target({ ...b, new: true }, w, h, false);
}
// Picked something: choose what goes on it. The choices sit beside the frame, inside the picture.
function placeWhat(w, h) {
  const el = $('what'); el.hidden = !picking || !!hold || !video.paused || !armedBox(); if (el.hidden) return;
  const dock = innerWidth < 900 && h < 420; el.classList.toggle('dock', dock); el.classList.toggle('slim', w < 372 && !dock);
  if (dock) { const r = $('rail').getBoundingClientRect(); el.style.width = r.width + 'px'; el.style.minHeight = $('coach').getBoundingClientRect().bottom - r.top + 4 + 'px'; el.style.translate = `${Math.round(r.left)}px ${Math.round(r.top)}px`; el.style.setProperty('--ox', '50%'); el.style.setProperty('--oy', '0'); return; } // a small picture has no room for them, so they cover the tool row
  el.style.width = el.style.minHeight = '';
  const b = frameBox(), a = around({ x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() }), tw = el.offsetWidth, th = el.offsetHeight, m = 6, dots = [frameSpot(w, h), frameSpin(w, h)], X = x => clamp(x, m, Math.max(m, w - tw - m)), Y = y => clamp(y, m, Math.max(m, h - th - m)); let best = null;
  for (const [x, y] of [[a.x - tw / 2, a.y + a.h / 2 + 20], [a.x - tw / 2, a.y - a.h / 2 - th - 20], [a.x + a.w / 2 + 24, a.y - th / 2], [a.x - a.w / 2 - tw - 24, a.y - th / 2], [a.x - tw / 2, a.y + a.h / 2 + 52], [a.x - tw / 2, a.y - a.h / 2 - th - 52], [m, m], [w, m], [m, h], [w, h]]) {
    const l = X(x), t = Y(y), ox = Math.max(0, Math.min(l + tw, a.x + a.w / 2) - Math.max(l, a.x - a.w / 2)), oy = Math.max(0, Math.min(t + th, a.y + a.h / 2) - Math.max(t, a.y - a.h / 2));
    let n = ox * oy / Math.max(1, a.w * a.h) * 6 + Math.hypot(l + tw / 2 - a.x, t + th / 2 - a.y) / 3000; for (const q of dots) if (q.x > l - 14 && q.x < l + tw + 14 && q.y > t - 14 && q.y < t + th + 14) n += 4;
    if (!best || n < best.n - 1e-9) best = { n, l, t };
  }
  const f = $('fit'), up = best.t + th / 2 < a.y; el.style.setProperty('--ox', clamp(a.x - best.l, 0, tw) + 'px'); el.style.setProperty('--oy', up ? '100%' : '0'); el.style.translate = `${Math.round(f.offsetLeft + best.l)}px ${Math.round(f.offsetTop + best.t)}px`;
}
function whereUi() { for (const b of $('where').children) b.setAttribute('aria-pressed', b.dataset.v === where); }
// Beside the thing, on whichever side has room.
function nearSpot(b, kind) {
  const W1 = over.clientWidth, H1 = over.clientHeight, o = around({ x: b.x * W1, y: b.y * H1, w: b.w * W1, h: b.h * H1, rot: b.rot }), sw = (kind === 'text' ? 0.3 : 0.26 * H / W) * W1, sh = (kind === 'text' ? 0.13 : 0.26) * H1, gap = 16;
  const at = [[o.x, o.y - o.h / 2 - gap - sh / 2], [o.x + o.w / 2 + gap + sw / 2, o.y], [o.x - o.w / 2 - gap - sw / 2, o.y], [o.x, o.y + o.h / 2 + gap + sh / 2]].map(([x, y]) => ({ x, y, out: Math.max(0, sw / 2 - x) + Math.max(0, x + sw / 2 - W1) + 2 * Math.max(0, sh / 2 - y) + 2 * Math.max(0, y + sh / 2 - H1) }));
  const c = at.reduce((m, q) => (q.out < m.out - 24 ? q : m)); return { x: clamp(c.x, Math.min(sw / 2, W1 / 2), Math.max(W1 - sw / 2, W1 / 2)) / W1, y: clamp(c.y, sh / 2, H1 - sh / 2) / H1 };
}
function putOn(kind, pic) {
  const b = { ...doc.box }; if (!picking) return; picking = false; waiting = null; toolPic = pic || '';
  const lab = kind === 'text' || kind === 'image'; place(kind, lab && where === 'near' ? { ...b, ...nearSpot(b, kind) } : b);
  if (label(doc)) { Object.assign(doc.box, b); doc.aim = true; } else if (cover(doc)) doc.rot = b.rot || 0; else doc.box.rot = 0;
  touched(); learn(); ui();
}
// The toolbar stays inside the picture too, wherever it covers the least: handles first, then the object.
function placeTools(o, on, w, h) {
  const el = $('tools'), go = coach.acts?.find(a => a.go) || coach.acts?.[0], b = $('goTool'); el.hidden = !on || !o;
  if (el.hidden) return document.body.classList.remove('near');
  const ask = aiming(); $('tip').hidden = $('under').hidden = !ask; $('dupe').hidden = ask; el.classList.toggle('asking', ask);
  if (go && b.textContent !== go.t) b.textContent = go.t;
  b.hidden = !go; let slim = go && el.offsetWidth > w - 12; if (slim && ask) { $('tip').hidden = true; slim = el.offsetWidth > w - 12; } b.hidden = !go || slim; document.body.classList.toggle('near', !b.hidden); // a narrow picture gets just the icons; the main button stays below
  const f = $('fit'), a = around(o), tw = el.offsetWidth, th = el.offsetHeight, m = 6, dots = [], fb = armedBox() && !boxy() ? frameBox() : null;
  if (box) { if (doc.kind !== 'zoom') dots.push(spinSpot(box, w, h)); if (!(armedBox() && boxy())) dots.push(cornerSpot(box, w, h)); }
  if (armedBox()) dots.push(frameSpot(w, h)); if (frameTurnable()) dots.push(frameSpin(w, h));
  const X = x => clamp(x, m, Math.max(m, w - tw - m)), Y = y => clamp(y, m, Math.max(m, h - th - m)), overlap = (x, y, r) => Math.max(0, Math.min(x + tw, r.x + r.w / 2) - Math.max(x, r.x - r.w / 2)) * Math.max(0, Math.min(y + th, r.y + r.h / 2) - Math.max(y, r.y - r.h / 2)) / (tw * th);
  const top = a.y - a.h / 2, bot = a.y + a.h / 2, mid = a.x - tw / 2; let best = null;
  for (const y of [bot + 16, top - th - 16, bot + 52, top - th - 52, m, h - th - m]) for (const x of [mid, a.x + a.w / 2 + 24, a.x - a.w / 2 - tw - 24, m, w - tw - m]) {
    const l = X(x), t = Y(y), far = Math.hypot(l + tw / 2 - a.x, t + th / 2 - a.y) / 4000;
    let n = far + overlap(l, t, a) + (fb ? overlap(l, t, { x: fb.x * w, y: fb.y * h, w: fb.w * w, h: fb.h * h }) * 2 : 0);
    for (const q of dots) if (q.x > l - 15 && q.x < l + tw + 15 && q.y > t - 15 && q.y < t + th + 15) n += 5;
    if (!best || n < best.n - 1e-9) best = { n, l, t };
  }
  el.style.translate = `${Math.round(f.offsetLeft + best.l)}px ${Math.round(f.offsetTop + best.t)}px`;
}
// Handles never leave the picture. The corner one uses whichever corner is in view, or slides along the edge if none is.
const RIM = 13, inView = (q, w, h) => q.x >= RIM && q.x <= w - RIM && q.y >= RIM && q.y <= h - RIM;
function cornerSpot(o, w, h, gap = 4) {
  const c = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([i, j]) => from(o, i * (o.w / 2 + gap), j * (o.h / 2 + gap)));
  return c.find(q => inView(q, w, h)) || { x: clamp(c[0].x, RIM, w - RIM), y: clamp(c[0].y, RIM, h - RIM) };
}
const frameSpot = (w, h) => { const b = frameBox(); return cornerSpot({ x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() }, w, h, 0); };
// Where the orange turning handle goes, for objects whose tracking frame is separate from them.
const frameTurnable = () => armedBox() && !boxy();
function frameSpin(w, h) {
  const b = frameBox(), o = { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() }, keep = [frameSpot(w, h), ...(box ? [spinSpot(box, w, h), cornerSpot(box, w, h)] : [])];
  const free = q => q.x > 16 && q.x < w - 16 && q.y > 16 && q.y < h - 16 && keep.every(k => Math.hypot(q.x - k.x, q.y - k.y) > 32), off = q => { if (!box) return true; const i = into(box, q.x, q.y); return Math.abs(i.x) > box.w / 2 + 12 || Math.abs(i.y) > box.h / 2 + 12; };
  const c = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1]].map(([i, j]) => from(o, i * (o.w / 2 + 28), j * (o.h / 2 + 28)));
  return c.find(q => free(q) && off(q)) || c.find(free) || [[16, 16], [w - 16, 16], [16, h - 16], [w - 16, h - 16]].map(([x, y]) => ({ x, y })).find(free) || { x: 16, y: 16 };
}
function outline(o, k = 1) {
  const far = 4 + (1 - k) * 14, x = o.x - o.w / 2 - far, y = o.y - o.h / 2 - far, w = o.w + far * 2, h = o.h + far * 2;
  octx.save(); octx.globalAlpha *= k; turn(octx, o.x, o.y, o.rot);
  octx.lineWidth = 3.5; octx.strokeStyle = '#17191e80'; octx.strokeRect(x, y, w, h);
  octx.lineWidth = 1.5; octx.strokeStyle = '#fff'; octx.strokeRect(x, y, w, h);
  octx.restore();
}
// The turning handle hangs below the object, or wherever there's room on the picture.
function spinSpot(o, w, h) {
  const f = armedBox() && !boxy() ? frameBox() : null, clear = q => !f || Math.abs(q.x - f.x * w) > f.w * w / 2 + 14 || Math.abs(q.y - f.y * h) > f.h * h / 2 + 14; // keep off the tracking frame
  const k = armedBox() ? frameSpot(w, h) : cornerSpot(o, w, h), apart = q => Math.hypot(q.x - k.x, q.y - k.y) > 34;
  const ok = q => q.x > 16 && q.x < w - 16 && q.y > 16 && q.y < h - 16 && clear(q) && apart(q), d = o.h / 2 + 30, e = o.w / 2 + 30;
  return [from(o, 0, d), from(o, 0, -d), from(o, -e, 0), from(o, e, 0), from(o, 0, o.h / 2 - 16)].find(ok) || [[0, 0], [-44, 0], [0, -44], [44, 0], [0, 44], [-44, -44]].map(([x, y]) => ({ x: clamp(o.x + x, 16, w - 16), y: clamp(o.y + y, 16, h - 16) })).find(apart) || { x: 16, y: 16 };
}
function spinner(o, w, h, orange) {
  const q = orange ? frameSpin(w, h) : spinSpot(o, w, h), me = hold?.what === (orange ? 'boxturn' : 'turn'), a = into(o, q.x, q.y), k = Math.min(1, (Math.abs(a.x) > Math.abs(a.y) ? o.w : o.h) / 2 / (Math.hypot(a.x, a.y) || 1)), e = from(o, a.x * k, a.y * k);
  octx.save();
  octx.beginPath(); octx.moveTo(e.x, e.y); octx.lineTo(q.x, q.y); octx.lineWidth = 1.5; octx.strokeStyle = orange ? bright(doc) : '#fff'; octx.stroke();
  octx.beginPath(); octx.arc(q.x, q.y, 12, 0, 7); octx.fillStyle = me || orange ? bright(doc) : '#fff'; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = '#10142b'; octx.stroke();
  octx.beginPath(); octx.arc(q.x, q.y, 5.5, -2.4, 2.2); octx.lineWidth = 1.8; octx.lineCap = 'round'; octx.stroke();
  octx.beginPath(); octx.moveTo(q.x - 7.6, q.y - 5.6); octx.lineTo(q.x - 3.4, q.y - 6.6); octx.lineTo(q.x - 3.6, q.y - 1.6); octx.closePath(); octx.fillStyle = '#10142b'; octx.fill();
  if (me) { octx.font = '600 14px Onest, system-ui, sans-serif'; octx.textAlign = 'center'; const t = Math.round(orange ? doc.box.rot || 0 : doc.rot) + '°', ty = q.y > 48 ? q.y - 24 : q.y + 32, tx = clamp(q.x, 30, w - 30); octx.fillStyle = '#17191ee6'; octx.beginPath(); octx.roundRect(tx - 26, ty - 15, 52, 22, 11); octx.fill(); octx.fillStyle = '#fff'; octx.fillText(t, tx, ty + 1); }
  octx.restore();
}
function knob(x, y, c) { octx.beginPath(); octx.arc(x, y, 7, 0, 7); octx.fillStyle = c; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = '#10142b'; octx.stroke(); }
function target(b, w, h, active, land = 1, d = doc) {
  octx.save(); if (!tool && !finding && !b.new) turn(octx, b.x * w, b.y * h, d === doc ? frameRot() : boxy(d) ? d.rot : d.box.rot || 0);
  const far = (1 - land) * 22, bw = b.w * w + far * 2, bh = b.h * h + far * 2, x = b.x * w - bw / 2, y = b.y * h - bh / 2, k = Math.min(bw, bh) * 0.28; octx.globalAlpha *= land;
  const path = () => { octx.beginPath(); for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + bw, y, -1, 1], [x, y + bh, 1, -1], [x + bw, y + bh, -1, -1]]) { octx.moveTo(cx + sx * k, cy); octx.lineTo(cx, cy); octx.lineTo(cx, cy + sy * k); } };
  const ink = finding || tool ? '#ff7d1f' : bright(d); if (active && !boxy()) { octx.fillStyle = ink + '2e'; octx.fillRect(x, y, bw, bh); }
  octx.lineCap = 'square';
  path(); octx.lineWidth = 5; octx.strokeStyle = '#17191e80'; octx.stroke();
  path(); octx.lineWidth = 3; octx.strokeStyle = ink; octx.stroke();
  octx.restore();
  if (active) { if (frameTurnable()) spinner({ x: b.x * w, y: b.y * h, w: bw, h: bh, rot: frameRot() }, w, h, true); const c = frameSpot(w, h); knob(c.x, c.y, ink); }
}

function trail(w, h) {
  if (tool) return;
  const p = smoothPath(), step = 1 / Math.min(fps, 30), a = p[0].t, b = p[p.length - 1].t, n = Math.min(900, Math.ceil((b - a) / step)); let last = null;
  octx.beginPath();
  for (let i = 0; i <= n; i++) { const t = a + ((b - a) * i) / n, q = between(p, t, !doc.dense), g = gapAt(t); if (g && !g[2]) { last = null; continue; } if (last && Math.hypot(q.x - last.x, q.y - last.y) < 0.1) octx.lineTo(q.x * w, q.y * h); else octx.moveTo(q.x * w, q.y * h); last = q; } // no line across a gap or a jump
  octx.lineJoin = 'round'; octx.setLineDash([]); octx.lineWidth = 4; octx.strokeStyle = '#10142b88'; octx.stroke();
  octx.lineWidth = 2; octx.strokeStyle = bright(doc); octx.stroke();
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
  if (picking) pick(-1);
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
  const armed = armedBox() && (shown(T) || !!mend), b = frameBox(), near = (q, r = reach) => Math.hypot(p.px - q.x, p.py - q.y) < r;
  const inside = o => { if (!o) return false; const q = into(o, p.px, p.py); return Math.abs(q.x) < Math.max(18, o.w / 2 + 5) && Math.abs(q.y) < Math.max(18, o.h / 2 + 5); };
  const calm = phase === 'idle' || phase === 'armed';
  if (calm && box && doc.kind !== 'zoom' && near(spinSpot(box, w, h), 17)) return 'turn';
  const f = { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() };
  if (armed && near(frameSpot(w, h))) return 'boxsize';
  if ((shown(T) || mend) && frameTurnable() && near(frameSpin(w, h), 17)) return 'boxturn';
  if (mend && inside(f)) return 'box';
  if (box && !(armed && boxy())) {
    if (calm && near(cornerSpot(box, w, h))) return 'size';
    if (inside(box)) return 'item';
  }
  if (armed && inside(f)) return 'box';
  if (!mend && label(doc) && doc.mode === 'follow' && doc.seen.length && phase === 'idle' && video.paused && shown(T) && lit(T, doc)) { const q = between(doc.seen, T); if (inside({ x: q.x * w, y: q.y * h, w: doc.box.w * q.s * w, h: doc.box.h * q.s * h, rot: frameRot() })) return 'loose'; } // the frame of something tracked: grab it to put it right
  if (mend) { for (const [d, o] of [...outlines].reverse()) if (d !== doc && inside(o)) return d; return 'boxto'; } // click where it is
  if (aiming()) return 'pen';
  if (picking) return null; // clicking anywhere else lets go of it
  if (phase === 'idle') for (const [d, o] of [...outlines].reverse()) if (d !== doc && inside(o)) return d; // another object: select it
  if (phase === 'idle' && doc.kind === 'none' && sizing && proj.shape.r && !proj.shape.on) return 'pan';
  if (open4pick()) return 'pen';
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
  over.focus({ preventScroll: true, focusVisible: false });
  if (!what) { if (phase === 'idle' && (doc.kind !== 'none' || picking)) { pick(-1); ui(); } return; } // a click on nothing deselects
  if (typeof what === 'object') { video.pause(); pick(proj.items.indexOf(what)); ui(); what = hit(p); if (what !== 'item' && what !== 'box') return; }
  e.preventDefault(); over.setPointerCapture(e.pointerId);
  if (what === 'pen') { video.pause(); pen = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, down: true }; hold = { what, id: e.pointerId }; return draw(); }
  if (what === 'pan') { video.pause(); const b = baseView(T); hold = { what, id: e.pointerId, moved: false, x: p.px, y: p.py, dx: b.cx - p.x, dy: b.cy - p.y }; return draw(); }
  const cur = textAt(T);
  hold = { what, id: e.pointerId, dx: cur.x - p.x, dy: cur.y - p.y, moved: false, x: p.px, y: p.py };
  if (what === 'loose') { startFix(); hold.what = what = 'box'; }
  if (what === 'item' && boxy() && doc.mode === 'follow' && doc.seen.length && phase === 'idle' && !mend) hold.loose = true; // a tracked cover that's dragged is being put right
  if (what === 'boxto') { hold.tap = mend; mend.x = clamp(p.x, 0, 1); mend.y = clamp(p.y, 0, 1); mend.moved = true; hold.what = what = 'box'; }
  const fb = mend || doc.box;
  if (what === 'box') { hold.dx = fb.x - p.x; hold.dy = fb.y - p.y; }
  if (what === 'boxturn') { const w = over.clientWidth, h = over.clientHeight; hold.rot = fb.rot || 0; hold.a = Math.atan2(p.py - fb.y * h, p.px - fb.x * w); }
  if (what === 'turn') { hold.rot = doc.rot; hold.a = Math.atan2(p.py - box.y, p.px - box.x); }
  if (what === 'size') { hold.size = doc.size; hold.d = Math.hypot(p.px - box.x, p.py - box.y); hold.more = Math.max(0, 40 - hold.d); }
  if (what === 'boxsize' || (what === 'size' && boxy())) { const c = what === 'size' ? cur : fb, m = what === 'size' ? doc.box : fb, z = what === 'size' ? (doc.grow ? cur.s : 1) : mend ? 1 : zoom(), w = over.clientWidth, h = over.clientHeight, q = into({ x: c.x * w, y: c.y * h, rot: what === 'size' ? doc.rot : frameRot() }, p.px, p.py); hold.ox = m.w * w * z / 2 - Math.abs(q.x); hold.oy = m.h * h * z / 2 - Math.abs(q.y); hold.d0 = Math.hypot(q.x, q.y) || 1; hold.w0 = m.w; hold.h0 = m.h; }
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
    if (h === 'pen' && e.pointerType !== 'touch' && (video.paused || !open4pick())) { pen = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; draw(); } else if (pen || was !== hovered) { pen = null; draw(); }
    over.style.cursor = !h ? '' : h === 'pen' ? 'crosshair' : typeof h === 'object' ? 'pointer' : h === 'turn' || h === 'boxturn' || h === 'pan' ? 'grab' : h.endsWith('size') ? 'nwse-resize' : phase === 'armed' ? 'grab' : 'move'; return;
  }
  if (phase === 'recording') { finger = { x: p.x + hold.dx, y: p.y + hold.dy }; return; }
  if (phase === 'armed' && hold.what === 'item') return;
  if (!hold.moved) { if (Math.hypot(p.px - hold.x, p.py - hold.y) < 3) return; hold.moved = true; if (hold.loose) { startFix(); hold.what = 'box'; } if (mend && /^box/.test(hold.what)) mend.moved = true; else { lastKey = ''; commit(); } }
  const b = mend && /^box/.test(hold.what) ? mend : doc.box, w = over.clientWidth, h = over.clientHeight;
  if (hold.what === 'pan') { proj.shape.x = clamp(p.x + hold.dx, 0, 1); proj.shape.y = clamp(p.y + hold.dy, 0, 1); }
  if (hold.what === 'item') moveText(p.x + hold.dx, p.y + hold.dy);
  if (hold.what === 'box') { b.x = clamp(p.x + hold.dx, 0, 1); b.y = clamp(p.y + hold.dy, 0, 1); if (!mend) follower(); }
  const resize = (cx, cy, z, rot = doc.rot) => { const q = into({ x: cx * w, y: cy * h, rot }, p.px, p.py); b.w = clamp((Math.abs(q.x) + hold.ox) * 2 / w / z, 16 / w, 1.2); b.h = clamp((Math.abs(q.y) + hold.oy) * 2 / h / z, 16 / h, 1.2); };
  const spun = (cx, cy) => { let a = hold.rot + (Math.atan2(p.py - cy, p.px - cx) - hold.a) * 180 / Math.PI; a = ((a + 180) % 360 + 360) % 360 - 180; const k = Math.round(a / 45) * 45; return Math.abs(a - k) < 4 ? (k === -180 ? 180 : k) : Math.round(a); };
  if (hold.what === 'turn') { doc.rot = spun(box.x, box.y); showTurn(); }
  if (hold.what === 'boxturn') b.rot = spun(b.x * w, b.y * h);
  if (hold.what === 'boxsize' && mend && boxy()) { const q = into({ x: b.x * w, y: b.y * h, rot: doc.rot }, p.px, p.py), z = clamp((Math.hypot(q.x, q.y) + 8) / (hold.d0 + 8), 0.2, 6); b.w = hold.w0 * z; b.h = hold.h0 * z; } // a cover keeps its shape and just gets bigger or smaller
  else if (hold.what === 'boxsize') resize(b.x, b.y, mend ? 1 : zoom(), frameRot());
  if (hold.what === 'size' && boxy()) { const q = textAt(T); resize(q.x, q.y, doc.grow ? q.s : 1); }
  if (hold.what === 'size' && !boxy()) { doc.size = clamp(hold.size * (Math.hypot(p.px - box.x, p.py - box.y) + hold.more) / (hold.d + hold.more), 0.015, doc.kind === 'image' ? 1.5 : 0.8); showSize(); }
  touched(); draw(); if (doc.mode === 'points') marks();
});
over.addEventListener('pointerleave', () => { if (!hold && (pen || hovered)) { pen = hovered = null; draw(); } });
function letGo(e) {
  if (!hold || (e?.pointerId !== undefined && e.pointerId !== hold.id)) return;
  if (hold.what === 'pen') {
    hold = null; if (!pen || e?.type === 'pointercancel') { pen = null; return draw(); }
    const b = penBox();
    const quick = !pen.down || Math.hypot((pen.x1 - pen.x0) * over.clientWidth, (pen.y1 - pen.y0) * over.clientHeight) < 14;
    if (tool) { const k = tool; place(k, b); if (quick && k !== 'text' && k !== 'image') snugFace(doc.box); return; }
    if (open4pick()) { const tap = Math.abs(pen.x1 - pen.x0) * over.clientWidth < 14; pen = null; picking = true; Object.assign(doc.box, b, { rot: 0 }); ui(); return tap && snugFace(doc.box); }
    commit(); pen = null; Object.assign(doc.box, b, { rot: 0 }); doc.aim = true; touched(); ui(); return quick && snugFace(doc.box);
  }
  const put = mend?.g?.[2] && mend.moved && /^box/.test(hold.what), tap = !hold.moved && !put && hold.tap;
  hold = null; if (put) putHere(); else if (tap && tap === mend) snugFace(mend); if (phase === 'recording') stopRecording(); ui(); }
// Clicked on a face: the frame closes in on it by itself.
async function snugFace(b) {
  const x = b.x, y = b.y, id = loadId, d = doc, src = plainFrame(); if (!src) return;
  const k = Math.min(1, 640 / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, c.width, c.height);
  let got; try { got = await detect(g.getImageData(0, 0, c.width, c.height)); } catch { return; }
  if (id !== loadId || hold || b.x !== x || b.y !== y || (b !== mend && !(d === doc && picking) && !(proj.items.includes(d) && b === d.box && untracked(d)))) return; // it's been moved since
  const f = got.map(d => ({ x: d.x / c.width, y: d.y / c.height, w: d.w * 1.35 / c.width, h: d.h * 1.45 / c.height, q: d.q })).filter(d => Math.abs(d.x - x) < d.w * 0.55 && Math.abs(d.y - y) < d.h * 0.55).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
  if (!f || (b === mend && Math.abs(Math.log(Math.sqrt(f.w * f.h / (b.w * b.h)))) > 0.9)) return; // it was following something much bigger or smaller than a face
  const z = b === mend ? Math.sqrt(f.w * f.h / (doc.box.w * doc.box.h)) : 0; Object.assign(b, { x: f.x, y: f.y - f.h * 0.04, w: z ? doc.box.w * z : f.w, h: z ? doc.box.h * z : f.h }); if (b === mend) mend.moved = true; else if (d.kind !== 'none') { if (boxy(d)) { d.x = b.x; d.y = b.y; } frameKeys.set(d, frameKey(d)); saveSoon(); } land.id = ''; draw(); placeWhat(over.clientWidth, over.clientHeight);
}
over.addEventListener('pointerup', letGo); over.addEventListener('pointercancel', letGo);

/* ---------- Drag it myself ---------- */
function arm() { commit(); if (doc.dense === false) densify(); if (T >= doc.to - 0.15 || !shown(T)) seek(doc.from); phase = 'armed'; video.pause(); ui(); }
function startRecording() {
  if (T >= doc.to - 1.5 / fps) return;
  phase = 'recording'; record.from = T;
  if (!doc.pts.length) { doc.pts = [{ t: T, x: finger.x, y: finger.y, s: 1 }]; doc.dense = true; }
  doc.seen = []; doc.gaps = [];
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
async function* frames(a, b, k, canvas, more = []) { // more = other sizes wanted of the same pictures
  const all = [{ k, c: canvas }, ...more].map(o => { const g = o.c.getContext('2d', { willReadFrequently: true }), w = Math.round(W * o.k), h = Math.round(H * o.k); o.c.width = w; o.c.height = h; return { g, w, h }; });
  const read = (t, paint) => { const l = all.map(o => { paint(o.g, o.w, o.h); return o.g.getImageData(0, 0, o.w, o.h); }); return { t, img: l[0], all: l }; };
  let m = null;
  try { m = await openMedia(); if (!(await m.track.canDecode())) m = null; } catch { m = null; }
  if (m) {
    const it = new m.MB.VideoSampleSink(m.track).samples(a, b);
    try { for await (const s of it) { const f = read(s.timestamp, (g, w, h) => s.draw(g, 0, 0, w, h)); s.close(); yield f; } }
    finally { await it.return?.(); }
  } else {
    for (let t = a; t < b; t += 1 / fps) {
      await new Promise(r => { video.addEventListener('seeked', r, { once: true }); video.currentTime = t + 0.001; setTimeout(r, 2500); });
      yield read(t, (g, w, h) => g.drawImage(video, 0, 0, w, h));
    }
  }
}
async function* backwards(a, b, k, canvas, more = []) { // newest first, a second or so at a time to spare memory
  for (let end = b; end > a + 1e-3;) {
    const start = Math.max(a, end - (more.length ? 0.7 : 1.2)), part = [];
    for await (const f of frames(start, end, k, canvas, more)) if (f.t < end - 1e-4) part.push(f);
    for (const f of part.reverse()) yield f;
    end = start;
  }
}
// Let the screen update. Timers crawl in a hidden tab, so there a message is used instead.
const breathe = () => new Promise(r => { if (!document.hidden) return setTimeout(r); const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });

/* Any number of objects are tracked in one go. A job is one object to track: its frame, the moment that frame was placed,
   and how far to go. It gets one leg forwards and one back, and all legs share the same pictures, so several cost little more than one.
   kind: new = first time, fix = put right from this moment, fill = just one gap, more = its bar was stretched. */
const untracked = d => !placeless(d) && d.kind !== 'none' && d.mode === 'follow' && !d.still && !d.seen.length && d.pts.length < 2 && (boxy(d) || d.aim);
const queue = () => proj.items.filter(untracked);
function newJob(d) {
  const at = clamp(d.at ?? (lit(T, d) ? T : d.from), 0, Math.max(0, dur - 0.5 / fps)), b = d.box; // from the moment the frame was put there, wherever the playhead is now
  return { kind: 'new', d, at, lo: Math.min(d.from, at), hi: Math.max(d.to, at), z: 1, box: { x: b.x, y: b.y, w: b.w, h: b.h, rot: boxy(d) ? d.rot : b.rot || 0 }, ox: boxy(d) ? 0 : d.x - b.x, oy: boxy(d) ? 0 : d.y - b.y };
}
function moreJob(d, back, early = 0) { // early = start a little before the end, in case it stopped at a bad moment
  const end = d.seen[back ? 0 : d.seen.length - 1], s = (early && d.seen.findLast(p => p.t <= end.t - early && !gapAt(p.t, d))) || end, p = textAt(s.t, d), L = lookAt(s.t, d);
  return { kind: 'more', d, at: s.t, lo: back ? d.from : s.t, hi: back ? s.t : d.to, z: s.s, box: { x: s.x, y: s.y, w: L.box.w * s.s, h: L.box.h * s.s, rot: boxy(d) ? L.rot : d.box.rot || 0 }, ox: boxy(d) ? 0 : p.x - s.x, oy: boxy(d) ? 0 : p.y - s.y };
}
function mendJob() { // from the frame that's on screen now
  const d = doc, m = mend, g = m.g, q = between(d.pts, g ? g[0] : T), s = d.seen.length ? between(d.seen, g ? g[0] : T) : q;
  return { kind: g ? 'fill' : 'fix', d, at: T, lo: g ? Math.max(g[0], d.from) : Math.max(d.from, T - 6), hi: g ? Math.min(g[1], d.to) : d.to, z: m.w / d.box.w, box: { x: m.x, y: m.y, w: m.w, h: m.h, rot: boxy(d) ? d.rot : m.rot }, ox: boxy(d) ? 0 : q.x - s.x, oy: boxy(d) ? 0 : q.y - s.y };
}
const overlap = (a, b) => { const x = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), y = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2); return x > 0 && y > 0 ? x * y / (a.w * a.h + b.w * b.h - x * y) : 0; }; // 1 = the same box
const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

// One frame of one leg.
async function step(l, t, img, k, me) {
  const j = l.j, d = j.d, b = j.box, was = l.now; let r = null; l.now = null; l.begun = true;
  if (!l.eye) {
    const eye = (l.eye = new Finder(me.look));
    eye.veto = q => me.on.some(o => o.d !== d && me.pairs.get(pairKey(o.d.id, d.id))?.apart && overlap({ x: q.x / k / W, y: q.y / k / H, w: q.w / k / W, h: q.h / k / H }, o) > 0.35); // never pick up what another object is already on
    if (!(await eye.start(img, { x: b.x * W * k, y: b.y * H * k, w: b.w * W * k, h: b.h * H * k, a: rad(b.rot) }, t))) { j.plain = l.done = true; return; }
    r = { x: eye.tr.x, y: eye.tr.y, s: 1, ok: true };
  } else if (l.gone !== null) { // out of sight: look for it all over the picture a few times a second
    r = await l.eye.seek(img, t); l.hop ||= l.eye.jump;
    if (r.maybe && (!l.hint || r.maybe.q > l.hint.q)) l.hint = { t, q: r.maybe.q, x: r.maybe.x / k / W, y: r.maybe.y / k / H, s: r.maybe.s * j.z };
    if (r.ok) { // back again. It stays on through a short absence, unless the video cut away or it had walked out of the picture
      const g = l.back ? [t + 0.4 / fps, l.gone - 0.4 / fps] : [l.gone + 0.4 / fps, t - 0.4 / fps], path = l.out.slice(-12).map(p => ({ ...p, t: Math.abs(p.t - j.at) })), z = path.length ? path[path.length - 1].s : 1, keep = !l.hop && !r.jump && Math.abs(t - l.gone) < (cover(d) ? People.HOLD : 1.5) && !(path.length > 1 && People.leaving(path, 1, 1, d.box.w * z, d.box.h * z, Math.abs(t - l.gone))); if (!keep) r.jump = true;
      g.push(keep ? 1 : 0, { ...(l.hit ? { hit: l.hit } : {}), ...(l.hint ? { t: l.hint.t, x: l.hint.x, y: l.hint.y, s: l.hint.s } : {}) }); l.gaps.push(g); l.gone = l.miss = l.hint = l.hit = null; l.hop = false;
    }
  } else r = await l.eye.next(img, t);
  if (r.drop !== undefined) { l.out = l.out.filter(p => (l.back ? p.t >= r.drop - 1e-4 : p.t <= r.drop + 1e-4)); l.last = l.out.length ? l.out[l.out.length - 1].t : j.at; l.miss = null; } // it wasn't sure since then
  if (r.ok && r.since !== undefined) { const [lo, hi] = l.back ? [t, r.since] : [r.since, t]; l.out = l.out.filter(p => p.t <= lo + 1e-4 || p.t >= hi - 1e-4); if (cover(d) && hi - lo > 0.6) l.gaps.push([lo, hi, 1]); } // it had slid off for a while
  if (r.ok) {
    const p = { t, x: r.x / k / W, y: r.y / k / H, s: r.s * j.z }; if (r.jump && !l.back) p.j = 1; if (r.jump && l.back && l.out.length) l.out[l.back ? l.out.length - 1 : 0].j = 1;
    l.out.push(p); l.last = t; l.miss = null; l.now = { x: p.x, y: p.y, w: d.box.w * p.s, h: d.box.h * p.s, s: p.s };
    if (j.kind === 'fix') rejoin(l, p);
  } else if (l.gone === null && Math.abs(t - (l.miss ??= l.last)) > (l.eye.jump ? 0.2 : 0.5)) { l.gone = l.last; l.hop = l.eye.jump; l.cut = l.eye.jump && l.eye.how === 'away' ? l.eye.cutAt : null; if (!d.refind) l.done = true; }
}
// Putting tracking right stops as soon as it's back on the old path, so later work isn't thrown away.
function rejoin(l, p) {
  const j = l.j, B = j.base; if (!B.seen.length || p.t < B.seen[0].t || p.t > B.seen[B.seen.length - 1].t || B.gaps.some(g => !g[2] && p.t > g[0] && p.t < g[1])) { l.same = null; return; }
  const o = between(B.seen, p.t), w = j.d.box.w, h = j.d.box.h, v = overlap({ x: p.x, y: p.y, w: w * p.s, h: h * p.s }, { x: o.x, y: o.y, w: w * o.s, h: h * o.s });
  if (v < 0.45) l.apart = true;
  if (v < 0.72) l.same = null; else l.same ??= p.t;
  if (l.same !== null && (l.apart || l.back) && Math.abs(p.t - l.same) > 0.4) { l.joined = l.same; l.done = true; l.now = null; }
}
// Two objects that started apart and now sit on the same spot: one of them has jumped to the wrong thing.
function bump(legs, t, me) {
  const on = legs.filter(l => l.now).map(l => ({ d: l.j.d, l, ...l.now }));
  for (const o of proj.items) if (o.mode === 'follow' && o.seen.length > 1 && !me.jobs.some(j => j.d === o) && shown(t, o) && t >= o.seen[0].t && t <= o.seen[o.seen.length - 1].t) { const s = between(o.seen, t); on.push({ d: o, x: s.x, y: s.y, w: o.box.w * s.s, h: o.box.h * s.s }); }
  for (let i = 0; i < on.length; i++) for (let n = i + 1; n < on.length; n++) {
    const a = on[i], b = on[n]; if (!a.l && !b.l) continue;
    const key = pairKey(a.d.id, b.d.id); if (!me.pairs.has(key)) me.pairs.set(key, { apart: false, n: 0, since: null }); const m = me.pairs.get(key), v = overlap(a, b);
    if (v < 0.12) { m.apart = true; m.since = null; m.n = 0; continue; }
    m.since ??= t; m.n = v > 0.5 ? m.n + 1 : 0; if (!m.apart || m.n < 3) continue;
    const fit = q => (q.l ? q.l.eye.tr.like(me.pics[q.l.j.pic]) : 0.8), fa = fit(a), fb = fit(b); if (Math.min(fa, fb) > 0.8 && v < 0.75) continue; // both still look right: they're just close
    const lose = !b.l || (a.l && fa <= fb) ? a : b, other = lose === a ? b : a, l = lose.l; if (!l) continue;
    l.out = l.out.filter(p => (l.back ? p.t > m.since : p.t < m.since)); l.last = l.gone = l.out.length ? l.out[l.out.length - 1].t : l.j.at; l.hit = other.d.id; l.hop = false; l.now = null; l.miss = null; l.cut = null; m.n = 0;
    lose.x = -9; me.crossed.push({ d: lose.d, o: other.d, t: m.since });
  }
  me.on = on.filter(o => o.x > -5);
  for (const l of legs) if (l.gone !== null && !l.hit && !l.done && l.out.length) { const p = l.out[l.out.length - 1], b = { x: p.x, y: p.y, w: l.j.d.box.w * p.s, h: l.j.d.box.h * p.s }, o = me.on.find(o => o.d !== l.j.d && me.pairs.get(pairKey(o.d.id, l.j.d.id))?.apart && overlap(o, b) > 0.25); if (o) { l.hit = o.d.id; if (!me.crossed.some(c => c.d === l.j.d && c.o === o.d)) me.crossed.push({ d: l.j.d, o: o.d, t: l.gone }); } } // out of sight because the other one is in front
}
// What an object's path looks like with the new stretch woven in. Safe to call at any point, as it always starts from how things were.
function weave(j, stopped = false, end = false) {
  const d = j.d, B = j.base, F = j.fwd, R = j.rev && (j.kind !== 'fix' || j.rev.joined !== undefined) ? j.rev : null, e = 0.3 / fps;
  let r0 = -1e9, r1 = 1e9;
  if (j.kind === 'fix') { r0 = R ? R.joined + 1e-5 : j.at - e; if (F?.joined !== undefined) r1 = F.joined - 1e-5; }
  if (j.kind === 'fill') { r0 = j.lo; r1 = j.hi >= d.to - 1e-3 && !B.seen.some(p => p.t > j.hi) ? 1e9 : j.hi; if (j.lo <= d.from + 1e-3 && !B.seen.some(p => p.t < j.lo)) r0 = -1e9; }
  if (j.kind === 'more') { if (j.fwd) r0 = j.at + e; else r1 = j.at - e; }
  const add = [...(R ? R.out.slice().reverse() : []), ...(F ? F.out : [])].filter((p, i, a) => p.t > r0 && p.t < r1 && !(i && p.t - a[i - 1].t < 1e-4)), gaps = [];
  for (const g of B.gaps) { if (g[1] <= r0 + 1e-3 || g[0] >= r1 - 1e-3) gaps.push(g); else { if (r0 - g[0] > 0.02) gaps.push([g[0], r0, ...g.slice(2)]); if (g[1] - r1 > 0.02) gaps.push([r1, g[1], ...g.slice(2)]); } }
  for (const l of [R, F]) {
    if (!l) continue; gaps.push(...l.gaps); if (l.joined !== undefined) continue;
    const from = l.gone ?? (!l.begun || stopped || (l.miss !== null && end) ? l.last : null); if (from === null || Math.abs(l.end - from) < (end ? 0.3 : 0.02) || (!end && !l.begun)) continue;
    if (end && j.kind === 'new' && !l.back && l.gone !== null && l.cut != null && !l.hit && Math.abs(l.cut - l.gone) < 0.4 && !d.invert) { j.endAt = l.cut; continue; } // the video cut to something else and it never came back: its bar just ends there
    const extra = { ...(l.gone === null && stopped ? { stop: 1 } : {}), ...(l.hit ? { hit: l.hit } : {}), ...(l.hint ? { t: l.hint.t, x: l.hint.x, y: l.hint.y, s: l.hint.s } : {}) };
    gaps.push(l.back ? [r0 === -1e9 && l.end <= d.from + 1e-3 ? -1 : l.end, from - 0.4 / fps, 0, extra] : [from + 0.4 / fps, r1 === 1e9 && l.end >= d.to - 1e-3 ? 1e9 : l.end, 0, extra]);
  }
  const join = (old, now) => {
    const all = [...old.filter(p => p.t <= r0), ...now.map(p => ({ ...p })), ...old.filter(p => p.t >= r1).map(p => ({ ...p }))];
    for (const i of [old.filter(p => p.t <= r0).length, old.filter(p => p.t <= r0).length + now.length]) { const a = all[i - 1], b = all[i]; if (a && b && (Math.hypot((a.x - b.x) / d.box.w, (a.y - b.y) / d.box.h) > 0.35 * b.s && b.t - a.t < 3 / fps || gaps.some(g => !g[2] && g[0] >= a.t - 1e-3 && g[1] <= b.t + 1e-3))) b.j = 1; }
    return all;
  };
  d.gaps = gaps.sort((a, b) => a[0] - b[0]); d.seen = join(B.seen, add); d.pts = join(B.pts, add.map(p => ({ ...p, x: p.x + j.ox, y: p.y + j.oy }))); d.dense = true; smoothed.delete(d); camPaths.delete(d);
}
async function track(jobs) {
  if (phase !== 'idle' || !jobs.length || !ready) return;
  const before = snap(), home = T, id = loadId, kind = jobs[0].kind, me = (job = { stop: false, jobs, legs: [], on: [], pairs: new Map(), crossed: [], pics: [] }), seen = new WeakMap(); let fail = null, paint = 0, done = 0;
  me.look = img => { let p = seen.get(img); if (!p) seen.set(img, (p = detect(img))); return p; }; // objects that share a picture share the search for faces
  video.pause(); mend = null;
  // Each object is tracked in a picture shrunk to suit its size. Similar sizes share one.
  const ideal = j => Math.min(1, Tracker.SIZE / Math.max(j.box.w * W, j.box.h * H), 960 / Math.max(W, H)), pics = [];
  for (const j of [...jobs].sort((a, b) => ideal(b) - ideal(a))) { const k = ideal(j), p = pics.find(p => p.k / k < 1.5); if (p) p.k = Math.min(p.k, k); else pics.push({ k, c: document.createElement('canvas') }); j.pic = -1; j.k = k; }
  for (const j of jobs) j.pic = pics.reduce((a, p, i) => (Math.abs(Math.log(p.k / j.k)) < Math.abs(Math.log(pics[a].k / j.k)) ? i : a), 0);
  const leg = (j, back) => ({ j, back, end: back ? j.lo : j.hi, eye: null, out: [], gaps: [], gone: null, miss: null, last: j.at, hop: false, hint: null, hit: null, cut: null, same: null, apart: false, now: null, done: false, begun: false });
  for (const j of jobs) { j.base = { pts: j.d.pts, seen: j.d.seen, gaps: j.d.gaps }; if (j.hi - j.at > 0.3 / fps || j.at - j.lo <= 1.2 / fps) j.fwd = leg(j, false); if (j.at - j.lo > 1.2 / fps) j.rev = leg(j, true); if (!lit(T, j.d)) me.away = true; }
  const windows = back => { const l = jobs.map(j => (back ? j.rev : j.fwd)).filter(Boolean).map(l => (back ? [l.end, l.j.at] : [l.j.at, l.end])).sort((a, b) => a[0] - b[0]), w = []; for (const [a, b] of l) { const p = w[w.length - 1]; if (p && a < p[1] + 1) p[1] = Math.max(p[1], b); else w.push([a, b]); } return back ? w.reverse() : w; };
  const plan = [false, true].flatMap(back => windows(back).map(w => ({ back, a: w[0], b: w[1] }))), total = plan.reduce((v, w) => v + w.b - w.a, 0) || 0.1, show = live.getContext('2d');
  phase = 'following'; progress = 0; ui();
  try {
    for (const w of plan) {
      const legs = (me.legs = jobs.map(j => (w.back ? j.rev : j.fwd)).filter(l => l && !l.j.plain && l.j.at >= w.a - 1e-3 && l.j.at <= w.b + 1e-3)); me.on = []; let prev = null;
      for await (const f of w.back ? backwards(w.a, w.b + 0.6 / fps, pics[0].k, pics[0].c, pics.slice(1)) : frames(w.a, w.b + 0.5 / fps, pics[0].k, pics[0].c, pics.slice(1))) {
        if (me.stop || id !== loadId) break;
        if (prev !== null && (w.back ? f.t >= prev - 1e-4 : f.t <= prev + 1e-4)) continue; prev = f.t; me.pics = f.all;
        for (const l of legs) {
          if (l.done || (w.back ? f.t > l.j.at + 0.3 / fps : f.t < l.j.at - 0.9 / fps)) continue;
          if (w.back ? f.t < l.end - 0.5 / fps : f.t > l.end + 0.5 / fps) { l.done = true; l.now = null; continue; }
          await step(l, f.t, f.all[l.j.pic], pics[l.j.pic].k, me);
        }
        bump(legs, f.t, me);
        if (performance.now() - paint > 30) { // let the person watch it work
          paint = performance.now(); T = f.t; progress = clamp((done + (w.back ? w.b - f.t : f.t - w.a)) / total, 0, 1);
          live.width = pics[0].c.width; live.height = pics[0].c.height; show.drawImage(pics[0].c, 0, 0); live.hidden = false;
          for (const j of jobs) if (!j.plain) weave(j); coachBar(); showTime(); draw(); await breathe();
        }
        if (legs.every(l => l.done)) break;
      }
      done += w.b - w.a; if (me.stop || id !== loadId) break;
    }
  } catch (e) { fail = e; console.error(e); }
  live.hidden = true; if (id !== loadId) return; // another video was opened meanwhile
  phase = 'idle'; job = null;
  const good = jobs.filter(j => !j.plain && (j.fwd?.out.length || j.rev?.out.length)), bad = jobs.filter(j => !good.includes(j));
  if (!good.length || fail) {
    restore(before); touched(); seek(home); ui();
    return toast(fail ? 'Tracking stopped: ' + fail.message : jobs.length > 1 ? 'Those spots are too plain to track. Put each frame around something with edges or detail.' : 'That spot is too plain to track. Put the frame around something with edges or detail.');
  }
  for (const j of good) { weave(j, me.stop, true); if (j.endAt !== undefined) j.d.to = clamp(j.endAt - 0.5 / fps, j.d.from + 0.1, j.d.to); }
  for (const j of bad) Object.assign(j.d, j.base);
  past.push(before); future = []; lastKey = ''; touched(); for (const j of good) smoothed.delete(j.d);
  afterTracking(good, bad, me, home, kind);
}
// Then straight to the first thing that needs a look, with the frame waiting there.
function afterTracking(good, bad, me, home, kind) {
  const mine = good.map(j => j.d), todo = spots().filter(s => mine.includes(s.d)), rest = kind === 'fill' ? spots() : todo, one = mine.length === 1, say = [];
  if (!one) say.push(`Tracked ${mine.length} things together.`);
  if (bad.length) say.push(`${bad.map(j => title(j.d)).join(' and ')} ${bad.length > 1 ? 'are' : 'is'} on a spot too plain to track. Move the frame onto something with detail.`);
  const met = me.crossed.find(c => mine.includes(c.d)), ends = good.filter(j => j.endAt !== undefined);
  if (met) say.push(`${title(met.o)} got in front of ${title(met.d)} at ${clock(met.t)}. They were kept apart, but check that moment.`);
  else if (ends.length && one && !todo.length) say.push(`It ends at ${clock(ends[0].d.to)}, where the video changes to something else.`);
  if (rest.length) { if (!one || kind === 'fill') say.push(rest.length === 1 ? 'One part needs a look. Here it is.' : `${rest.length} parts need a look. Here’s the first.`); goSpot(rest[0]); }
  else { if (kind === 'fill') say.push('Fixed. Nothing else was lost.'); if (!one && bad.length) pick(proj.items.indexOf(bad[0].d)); seek(kind === 'more' ? (good[0].fwd ? doc.to : doc.from) : home); ui(); }
  if (say.length) toast(say.join(' '), false, met ? ['Show me', () => { if (!proj.items.includes(met.d)) return; pick(proj.items.indexOf(met.d)); seek(met.t); ui(); }] : undefined);
}
const trackThis = () => track([newJob(doc)]), trackHere = () => mend && track([mendJob()]);
function resume() { const g = thisGap(); if (!g) return; if (mend.moved || g[1] < doc.to) return trackHere(); track([moreJob(doc, false, 0.7)]); }

/* ---------- Gaps ---------- */
// Stretches where an object is off because it lost what it tracks, leaving out what other objects on its row take care of.
const mates = d => proj.items.filter(o => o !== d && o.row === d.row);
const sumOf = l => l.reduce((v, [a, b]) => v + b - a, 0), clash = (d, row) => proj.items.some(o => o !== d && o.row === row && onAt(o).some(([a, b]) => onAt(d).some(([p, q]) => Math.min(b, q) - Math.max(a, p) > 0.05)));
const mixes = (a, b) => (a.kind === 'sound' ? b.kind === 'sound' : !placeless(a) && !placeless(b)); // which objects can share a row
// Put d on another object's row, in its colour. Where they'd both be on, the others make room.
function joinRow(d, row) {
  const l = proj.items.filter(o => o !== d && o.row === row), mine = onAt(d); if (!l.length || !l.every(o => mixes(o, d))) return false;
  for (const o of l) { if (sumOf(onAt(o).flatMap(([a, b]) => without(a, b, mine))) < 0.15) return false; if (placeless(o) && mine.some(([p, q]) => p > o.from + 0.02 && q < o.to - 0.02)) return false; }
  for (const o of l) { for (const [p, q] of mine) { if (q <= o.from + 0.02 || p >= o.to - 0.02) continue; if (p <= o.from + 0.02) o.from = q; else if (q >= o.to - 0.02) o.to = p; else o.gaps.push([p, q, 0, { ok: 1 }]); } o.gaps.sort((a, b) => a[0] - b[0]); tidy(o); }
  d.row = row; d.hue = l[0].hue; return true;
}
function toRow(row) { // from the timeline or the panel; row = '' for a row of its own
  if (doc.kind === 'none' || busyNow() || row === doc.row) return; commit(); const o = proj.items.find(p => p.row === row && p !== doc);
  if (!row) ownRow(doc); else if (!joinRow(doc, row)) { past.pop(); ui(); return toast(mixes(o, doc) ? `${title(o)} is on the whole time this one is, so they can’t share a row. Shorten one of them first.` : 'Those two can’t share a row.'); }
  touched(); ui(); toast(row ? `Now on the same row as ${title(o)}, in the same colour.` : 'It has its own row and colour now.', true);
}
function without(a, b, cuts) { let l = [[a, b]]; for (const [p, q] of cuts) l = l.flatMap(([x, y]) => (q <= x || p >= y ? [[x, y]] : [[x, p], [q, y]].filter(([m, n]) => n - m > 0.02))); return l; }
const onAt = d => without(d.from, d.to, offGaps(d)); // when it's really showing
const holesOf = d => { const over = mates(d).flatMap(onAt); return offGaps(d).flatMap(g => without(Math.max(g[0], d.from), Math.min(g[1], d.to), over).map(([a, b]) => ({ d, g, a, b }))).filter(h => h.b - h.a > 0.02); };
const spots = () => { const l = proj.items.filter(d => !placeless(d) && d.mode === 'follow'), i = Math.max(0, l.indexOf(doc)); return [...l.slice(i), ...l.slice(0, i)].flatMap(d => holesOf(d).filter(h => !h.g[3]?.ok && h.b - h.a > 0.12).sort((a, b) => a.a - b.a)); }; // the selected object's come first
function goSpot(h) {
  if (!h || phase !== 'idle') return; video.pause(); if (h.d !== doc) pick(proj.items.indexOf(h.d)); mend = null;
  const x = h.g[3]?.x !== undefined && h.g[3].t > h.a && h.g[3].t < h.b ? h.g[3].t : null; // it may have spotted it there
  seek(x ?? Math.min(h.a + 1 / fps, (h.a + h.b) / 2)); ui();
}
function nextSpot() { const l = spots(), own = l.filter(h => h.d === doc); goSpot(own.find(h => h.a > T + 0.01) || (own.length && !own.some(h => T >= h.a && T <= h.b) ? own[0] : l.find(h => !(h.d === doc && T >= h.a && T <= h.b)))); }
const thisGap = () => mend?.g && doc.gaps.find(g => g[0] === mend.g[0] && g[1] === mend.g[1]);
function keepOn(on) { const g = thisGap(); if (!g) return; commit(); g[2] = on ? 1 : 0; g[3] = { ...g[3], ok: 1 }; if (on) for (const l of [doc.pts, doc.seen]) { const p = l.find(p => p.t >= g[1] - 0.6 / fps); if (p) delete p.j; } mend = null; touched(); ui(); toast(on ? 'It stays on through this part now. Drag it if it’s not in the right place.' : 'It’s off for this part now.', true); }
function leaveOff() { const g = thisGap(); if (!g) return; commit(); g[3] = { ...g[3], ok: 1 }; mend = null; touched(); const l = spots(); if (l.length) goSpot(l[0]); else { ui(); toast('OK. Nothing else needs a look.', true); } }
function endHere() { // the bar stops where it was lost, or starts where it was found
  const g = thisGap(); if (!g) return; commit(); if (g[1] >= doc.to - 1e-3) { doc.to = Math.max(doc.from + 0.1, g[0]); } else doc.from = Math.min(doc.to - 0.1, g[1]); doc.gaps = doc.gaps.filter(o => o !== g); mend = null; tidy(doc); touched(); const l = spots(); if (l.length) goSpot(l[0]); else { seek(clamp(T, doc.from, doc.to - 1 / fps)); ui(); }
}
function putHere() { // moved by hand inside a part it was kept on for: it passes through this spot
  const g = thisGap(); if (!g) return; commit();
  const o = boxy() || !doc.seen.length ? { x: 0, y: 0 } : { x: textAt(T).x - between(doc.seen, T).x, y: textAt(T).y - between(doc.seen, T).y }, q = { t: T, x: mend.x, y: mend.y, s: mend.w / doc.box.w };
  const into2 = (l, p) => { const i = l.findIndex(o => o.t > T + 0.3 / fps), keep = l.filter(o => Math.abs(o.t - T) > 0.3 / fps); keep.splice(i < 0 ? keep.length : keep.findIndex(o => o.t > T), 0, p); return keep; };
  doc.pts = into2(doc.pts, { ...q, x: q.x + o.x, y: q.y + o.y }); if (doc.seen.length) doc.seen = into2(doc.seen, q); mend = null; touched();
}
// Off the thing at this moment: the frame comes loose, to be put back and tracked from here.
function startFix() { video.pause(); mend = frameNow(null); mend.fix = true; }
function moveAll() { const m = mend; if (!m) return; const p = boxy() || !doc.seen.length ? textAt(T) : between(doc.seen, T), q = textAt(T); mend = null; commit(); moveText(q.x + m.x - p.x, q.y + m.y - p.y); ui(); }
// Stretching a tracked object's bar tracks the new part by itself.
async function catchUp() {
  if (doc.kind === 'none' || doc.mode !== 'follow' || !doc.seen.length || phase !== 'idle') return;
  const e = 2.5 / fps, d = doc, open = t => gapAt(t, d);
  if (d.to > d.seen[d.seen.length - 1].t + e && !open(d.to - 1 / fps)) await track([moreJob(d, false)]);
  if (phase === 'idle' && d === doc && d.from < d.seen[0].t - e && !open(d.from + 1 / fps)) await track([moreJob(d, true)]);
}
/* ---------- The guide: always says the one next thing to do ---------- */
const noun = () => (doc.kind === 'zoom' ? 'zoom' : boxy() ? 'cover' : doc.kind === 'image' ? 'picture' : 'text');
function guide() {
  syncMend();
  const n = doc.pts.length, B = (t, f, go) => ({ t, f, go });
  if (!ready) return ['', []];
  if (tool) return [tool === 'text' || tool === 'image' ? `Click on the video where the ${tool === 'text' ? 'text' : 'picture'} should go.` : tool === 'focus' ? 'Drag a box around what should stay clear. Everything else gets blurred.' : tool === 'zoom' ? 'Drag a box around what to zoom in on.' : 'Click what you want to hide, or drag a box around it.', [B('Place it for me', () => place(tool, freeSpot(tool))), B('Cancel', () => { tool = pen = null; ui(); })]];
  if (finding) return [`Looking for faces… ${finding.found ? finding.found + ' so far.' : ''}`, [B('Stop', () => { job.stop = true; })]];
  if (doc.kind === 'none' && sizing) return [proj.shape.r ? (proj.shape.on ? 'The frame follows your object. Press play to see it.' : 'Drag the video to choose what stays in the frame.') : 'Pick a shape for the finished video.', [B('Done', () => { sizing = false; ui(); }, 1)]];
  if (writing) return [writing.say, [B('Stop', () => { writing.stop = true; })]];
  if (picking) return ['Fit the frame around it, then choose what goes on it.', [B('Cancel', () => { pick(-1); ui(); })]];
  const list = queue(), all = (go = 1) => B(list.length > 1 ? `Track all ${list.length}` : 'Track it', () => track(list.map(newJob)), go);
  if (doc.kind === 'none' && list.length) return [list.length > 1 ? `${list.length} things are placed. Track them together, or click the video to add more.` : `${title(list[0])} is placed. Track it, or click the video to add more.`, [all()]];
  if (doc.kind === 'none' && spots().length) { const l = spots(); return [`${l.length === 1 ? 'One part needs' : l.length + ' parts need'} a look, where something went out of sight.`, [B('Show me', () => goSpot(l[0]), 1)]]; }
  if (doc.kind === 'none') return [proj.items.length ? 'Click anything in the video to put something on it.' : 'Click anything in the video to hide it, label it or follow it.', proj.items.length ? [] : [B('Hide faces', coverFaces), B('Captions', () => addNow('captions'))]];
  if (phase === 'following') return [job?.jobs?.length > 1 ? `Tracking ${job.jobs.length} things through the video…` : 'Tracking it through the video…', [B('Stop', () => { job.stop = true; })]];
  if (phase === 'recording') return ['Keep moving. Let go to pause.', []];
  if (phase === 'armed') return [T > doc.from + 0.1 && n > 1 ? `Paused. Turn, resize or restyle the ${noun()} if you like, then hold it to carry on.` : `Press and hold the ${noun()}, then move it. The video plays while you hold.`, [B('Done', () => { phase = 'idle'; ui(); }, 1)]];
  if (doc.kind === 'captions') return [doc.lines.length ? 'Fix any words in the list. Play to check the timing.' : 'Caption the speech, or type your own.', doc.lines.length || !SPEECH ? [B('Add a line here', addLine, !doc.lines.length)] : [B('Write them', writeCaptions, 1), B('Add a line', addLine)]];
  if (doc.kind === 'sound') return [T >= doc.from && T <= doc.to ? `The sound is ${doc.how === 'mute' ? 'off' : 'bleeped'} here. Play to hear it.` : 'Move to a moment, then set where it starts and ends.', [B('Add another', () => addNow('sound'))]];
  if (!lit(T, doc)) return [`It's off here. ${T < doc.from ? 'It starts at ' + clock(doc.from) : 'It ended at ' + clock(doc.to)}.`, [B('Turn on here', () => (T < doc.from ? setStart(T) : setEnd(T >= dur - 2 / fps ? dur : T)), 1)]];
  const it = doc.kind === 'zoom' ? 'frame' : boxy() ? 'cover' : 'frame';
  if (mend?.fix) return [mend.moved ? 'Track it from this moment on?' : `Off target? Click the right spot, or drag the ${it} there.`, [B('Track from here', trackHere, 1), ...(mend.moved ? [B('Move all of it', moveAll)] : []), B('Cancel', () => { mend = null; ui(); })]];
  if (mend) {
    const g = mend.g, a = Math.max(g[0], doc.from), b = Math.min(g[1], doc.to), tail = g[1] >= doc.to - 1e-3, lead = g[0] <= doc.from + 1e-3, info = g[3] || {}, met = info.hit && proj.items.find(d => d.id === info.hit), end = tail || lead ? [B(tail ? 'End it here' : 'Start it there', endHere)] : [];
    if (g[2]) return [`Kept on ${clock(a)} to ${clock(b)} without a clear view. Drag it if it’s off.`, [B('Track it here', trackHere, 1), B('Turn it off here', () => keepOn(false))]];
    if (info.stop) return [`Stopped at ${clock(a)}. Carry on from there, or end it.`, [B('Keep tracking', resume, 1), ...end]];
    const why = met ? `It ran into ${title(met)} at ${clock(a)}${tail ? '' : `, until ${clock(b)}`}.` : tail && !lead ? `Lost it at ${clock(a)}.` : `Out of sight ${clock(a)} to ${clock(b)}.`;
    return [mend.moved ? 'Now track it from there.' : mend.maybe ? `${why} Is this it? Track it, or click the right spot.` : `${why} Click it if you see it.`, [B('Track it here', trackHere, 1), ...(end.length ? end : [B(cover() ? 'Keep it on' : 'Keep it showing', () => keepOn(true))]), ...(info.ok || end.length ? [] : [B('Leave it off', leaveOff)])]];
  }
  const m8 = !shown(T) && covering(T); if (m8) return [`${title(m8)} takes over here.`, [B('Go to ' + title(m8), () => { pick(proj.items.indexOf(m8)); ui(); })]];
  if (!shown(T)) return [doc.invert ? 'What it follows is out of sight here, so everything is hidden.' : `It’s off here because what it tracks is out of sight.`, []];
  if (doc.mode === 'follow') {
    const stay = B('Keep it still', () => { commit(); doc.still = true; if (label(doc)) doc.aim = false; touched(); pick(-1); ui(); }), again = go => B(boxy() ? 'Track another' : 'Add another', () => choose(doc.invert ? 'focus' : doc.kind), go);
    if (doc.still && !doc.seen.length) return [`This ${noun()} stays still. Drag it anywhere.`, [B('Make it track something', () => { commit(); doc.still = false; doc.at = T; touched(); ui(); })]];
    if (aiming()) return [`What should the ${noun()} follow? Click it in the video.`, [stay]];
    if (!doc.seen.length) return [list.length > 1 ? `Track all ${list.length} together, or place more first.` : boxy() ? `Drag to adjust it, then track it${doc.to < dur - 0.05 ? ' to ' + clock(doc.to) : ''}. You can place more first.` : `Fit the frame around what the ${noun()} follows, then track it.`, [all(), list.length > 1 ? B('Just this one', trackThis) : stay]];
    const holes = holesOf(doc).filter(h => !h.g[3]?.ok).length; if (holes) return [`Tracked, except ${holes === 1 ? 'one part' : holes + ' parts'} where it was out of sight.`, [B(holes === 1 ? 'Show me' : 'Next one', nextSpot, 1), again()]];
    return [boxy() ? 'Tracked. If it’s ever off, pause there and drag it back.' : 'Tracked. If it’s ever off, pause there and drag its frame back.', [...(list.length ? [all()] : []), again(list.length ? 0 : 1), B('Fix from here', () => { startFix(); ui(); })]];
  }
  if (doc.mode === 'drag') return n > 1
    ? ['Recorded. To change its look partway, pause there and adjust it.', [B('Record from here', arm, 1), B('Add another', () => choose(doc.kind))]]
    : [`Drag the ${noun()} to where it should start, then press Record.`, [B('Record', arm, 1)]];
  const i = near(), go = d => { const p = d > 0 ? doc.pts.find(p => p.t > T + 0.6 / fps) : doc.pts.findLast(p => p.t < T - 0.6 / fps); if (p) seek(p.t + 0.0005); ui(); };
  if (!n) return [`Drag the ${noun()} to where it should be at this moment.`, [B('Set a point here', () => { const p = textAt(T); moveText(p.x, p.y, 'pt' + T); ui(); }, 1)]];
  const nav = n > 1 ? [B('Previous', () => go(-1)), B('Next', () => go(1))] : [];
  return [n < 2 ? `First point set. Now move along the timeline and drag the ${noun()} to its next spot.` : i >= 0 ? `Point ${i + 1} of ${n}. Drag the ${noun()} to change it.` : `Drag the ${noun()} to add a point at this moment.`,
    [...nav, i >= 0 ? B('Delete point', () => { commit(); const p = doc.pts.splice(i, 1)[0]; if (!doc.pts.length) { doc.x = p.x; doc.y = p.y; } touched(); ui(); }) : B('Set a point here', () => { const p = textAt(T); moveText(p.x, p.y, 'pt' + T); ui(); }, 1)]];
}
let lastGuide = '';
const stir = (el, frames, ms, easing = 'cubic-bezier(.2,.8,.2,1)') => { if (!less.matches) el.animate(frames, { duration: ms, easing }); };
function coach() {
  const [say, acts] = guide(), sig = say + acts.map(a => a.t) + (doc.kind === 'none' || tool ? '' : title(doc) + doc.kind + doc.hue);
  coachBar();
  coach.acts = acts; coach.say = say;
  if (sig === lastGuide) return;
  lastGuide = sig; if ($('say').textContent !== say) { $('say').textContent = say; stir($('say'), [{ opacity: 0, translate: '0 5px' }, {}], 280); }
  const who = $('who'); who.hidden = doc.kind === 'none' || !!tool; if (!who.hidden) { who.className = tone(doc); who.querySelector('use').setAttribute('href', '#i-' + (doc.invert ? 'focus' : doc.kind)); who.querySelector('span').textContent = title(doc); }
  const had = $('acts').contains(document.activeElement);
  $('acts').replaceChildren(...acts.map((a, i) => { const b = document.createElement('button'); b.className = 'btn ' + (a.go ? 'go' : 'plain'); b.textContent = a.t; b.onclick = () => coach.acts[i]?.f(); return b; }));
  if (had) ($('acts').firstChild || over).focus({ preventScroll: true });
}
function coachBar() { $('bar').hidden = phase !== 'following'; $('bar').firstChild.style.width = progress * 100 + '%'; }
let toastTimer;
function toast(msg, undo, act) {
  $('toast').textContent = msg; $('toast').hidden = false;
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { $('toast').hidden = true; travel(past, future); }; $('toast').append(b); }
  if (act) { const b = document.createElement('button'); b.textContent = act[0]; b.onclick = () => { $('toast').hidden = true; act[1](); }; $('toast').append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').hidden = true), act ? 9000 : 6000); }

/* ---------- Timeline ---------- */
const ICON = { play: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M5 2.500v15L17.500 10z"/></svg>', pause: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M4 3h4.500v14H4zM11.500 3H16v14h-4.500z"/></svg>' };
let lastClock = '';
function showTime() {
  const c = clock(T);
  if (c !== lastClock) { lastClock = c; $('now').textContent = c; $('clock').innerHTML = c + ' <span>/ ' + clock(dur) + (trimmed() ? `, keeping ${clock(proj.cut.b - proj.cut.a)}` : '') + '</span>'; }
  $('head').style.left = (T / dur) * 100 + '%'; $('head').setAttribute('aria-valuenow', T.toFixed(1)); $('head').setAttribute('aria-valuemax', dur.toFixed(1)); $('head').setAttribute('aria-valuetext', c); flag();
  if (video.paused && phase !== 'following') { coach(); if (doc.mode === 'points') marks(); }
  for (const q of $('lanes').querySelectorAll('.on .gap')) q.classList.toggle('now', T >= +q.dataset.a && T <= +q.dataset.b);
}
function marks() {
  const el = $('lanes').querySelector('.marks'); if (!el) return;
  const p = doc.pts, pc = t => (t / dur) * 100 + '%', i = near();
  if (doc.kind === 'captions') { el.innerHTML = doc.lines.map((l, i) => `<s class="${i === lineSel ? 'on' : ''}" style="left:${pc(l.a)};width:${pc(Math.max(0.05, l.b - l.a))}"></s>`).join(''); return; }
  const off = '';
  if (doc.dense) el.innerHTML = off + (p.length > 1 ? `<u style="left:${pc(Math.max(p[0].t, doc.from))};width:${pc(Math.max(0, Math.min(p[p.length - 1].t + 1 / fps, doc.to) - Math.max(p[0].t, doc.from)))}"></u>` : '');
  else el.innerHTML = p.map((q, j) => `<i class="${j === i ? 'on' : ''}" style="left:${pc(q.t)}"></i>`).join('');
}
function timeAt(e) { const r = $('strip').getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * dur; }
let scrub = null, grab = 0, moveTo = 0, press = null;
// Which row a pulled bar would land on.
function aimRow(y) {
  const rows = [...$('lanes').querySelectorAll('.track')], own = rows.find(r => r.dataset.row === doc.row), over = rows.find(r => { const b = r.getBoundingClientRect(); return y >= b.top - 2 && y < b.bottom + 2; }), o = over && over !== own && proj.items.find(d => d.row === over.dataset.row), ok = o && mixes(o, doc), part = press.pullPart >= 0;
  for (const r of rows) r.classList.toggle('into', !!ok && r === over);
  const drop = ok ? over.dataset.row : part || (over !== own && mates(doc).length) ? '' : null; if (press.drop === drop && press.told) return; press.drop = drop; press.told = true;
  toast(ok ? `Let go to put ${part ? 'this part' : 'it'} on the same row as ${title(o)}.` : part ? 'Let go to give this part its own bar.' : drop === '' ? 'Let go to give it its own row.' : 'Drop it on another row to join them.');
}
const slide = { e: null }, busyNow = () => phase === 'following' || phase === 'recording';
$('tl').addEventListener('pointerdown', e => {
  if (!ready || e.button || scrub || busyNow() || writing || e.target.closest('.lbin,.here')) return;
  const g = e.target.closest('.grip,.cutgrip'), l = e.target.closest('.lane'), pt = e.target.closest('.on .pt'), bar = e.target.closest('.span'); video.pause();
  $('tl').setPointerCapture(e.pointerId); grab = 0; press = { x: e.clientX, y: e.clientY, T, moved: false };
  if (phase === 'armed') phase = 'idle';
  const hole = e.target.closest('.gap'); if (hole) { if (+l.dataset.i !== proj.sel) pick(+l.dataset.i); const a = +hole.dataset.a, b = +hole.dataset.b; scrub = 'time'; seek(clamp(timeAt(e), Math.min(a + 1 / fps, (a + b) / 2), Math.max(b - 1 / fps, (a + b) / 2))); ui(); return e.preventDefault(); } // straight to where it was lost
  if (l && bar && +l.dataset.i !== proj.sel) { pick(+l.dataset.i); ui(); press.chosen = true; }
  if (g) { scrub = g.dataset.e; if (g.isConnected) g.focus({ preventScroll: true }); }
  else if (pt) { scrub = 'part'; press.part = +pt.dataset.p; pt.focus({ preventScroll: true }); }
  else if (l && bar) { scrub = 'bar'; press.from = doc.from; press.len = doc.to - doc.from; } // slide the whole bar, unless it already fills the video
  else if (e.target.closest('#head,#now')) { scrub = 'time'; const r = $('strip').getBoundingClientRect(); grab = r.left + (T / dur) * r.width - e.clientX; document.body.classList.add('held'); } // keep hold of the exact spot that was grabbed
  else { scrub = 'time'; goTo(e); }
  e.preventDefault();
});
function goTo(e) {
  let t = timeAt({ clientX: e.clientX + grab });
  if (!doc.dense) { const px = dur / $('strip').clientWidth, p = doc.pts.find(p => Math.abs(p.t - t) < 7 * px); if (p) t = p.t + 0.0005; } // snap to set points
  if (doc.kind !== 'none') { const near = 5 * dur / $('strip').clientWidth; if (doc.from > 0 && Math.abs(t - doc.from) < near) t = doc.from + 0.5 / fps; else if (doc.to < dur && Math.abs(t - doc.to) < near) t = doc.to - 0.5 / fps; } // and just inside the selected bar's ends
  if (doc.parts) { const near = 5 * dur / $('strip').clientWidth, p = doc.parts.slice(1).find(p => Math.abs(p.t - t) < near); if (p) t = p.t; } // and to where a part starts
  seek(t);
}
// Edges click into place on the playhead, other bars and the ends of the video.
function snapTo(t, also = 0) {
  const near = 8 * dur / $('strip').clientWidth, c = [0, dur, press?.T ?? -9, proj.cut.a, proj.cut.b]; let best = null;
  for (const o of proj.items) if (o !== doc) { c.push(o.from, o.to); for (const g of o.gaps || []) c.push(g[0], g[1]); }
  for (const v of c) for (const w of also ? [v, v - also] : [v]) if (Math.abs(w - t) < near && (!best || Math.abs(w - t) < Math.abs(best - t))) best = w;
  $('tl').classList.toggle('snapped', best !== null); return best ?? t;
}
function dragTo(e) {
  if (scrub === 'time') return goTo(e);
  if (scrub === 'part') return movePart(press.part, snapTo(timeAt(e)));
  if (scrub !== 'bar') return trim(scrub, snapTo(timeAt(e)));
  if (press.len > dur - 0.05) return seek(clamp(press.T + (e.clientX - press.x) / $('strip').clientWidth * dur, 0, dur));
  doc.from = clamp(snapTo(press.from + (e.clientX - press.x) / $('strip').clientWidth * dur, press.len), 0, dur - press.len); doc.to = doc.from + press.len; touched(); lanes(); marks(); showTime(); draw();
}
$('tl').addEventListener('pointermove', e => {
  if (!scrub) return;
  if (scrub === 'bar' && !press.moved) { // pulling a bar up or down: on to another row, or a part of it off this one
    const dy = e.clientY - press.y, lane = $('lanes').querySelector('.on'); if (!press.pull && Math.abs(dy) > 16) { press.pull = true; press.pullPart = doc.parts ? partAt(timeAt({ clientX: press.x })) : -1; lane?.classList.add('pulling'); }
    if (press.pull) { const L = $('lanes'), r = L.getBoundingClientRect(); if (e.clientY < r.top + 8) L.scrollTop -= 6; else if (e.clientY > r.bottom - 8) L.scrollTop += 6; lane.style.translate = `0 ${dy}px`; aimRow(e.clientY); return; }
  }
  if (!press.moved) { if (Math.abs(e.clientX - press.x) < 4) return; press.moved = true; if (scrub !== 'time' && !(scrub === 'bar' && press.len > dur - 0.05)) { lastKey = ''; commit(); } }
  slide.e = { clientX: e.clientX };
  if (!moveTo) moveTo = requestAnimationFrame(() => { moveTo = 0; if (scrub) dragTo(slide.e); }); // once per screen refresh keeps it smooth
});
for (const n of ['pointerup', 'pointercancel']) $('tl').addEventListener(n, e => {
  if (!scrub) return;
  if (moveTo) { cancelAnimationFrame(moveTo); moveTo = 0; dragTo(e); }
  const was = scrub, moved = press.moved, chosen = press.chosen, pulled = press.pull, drop = e.type === 'pointerup' ? press.drop : null, pull = press.pullPart, part = press.part; scrub = null;
  if (pulled) {
    press = null; $('toast').hidden = true; const l = $('lanes').querySelector('.pulling'), dy = l?.style.translate; for (const r of $('lanes').querySelectorAll('.into')) r.classList.remove('into'); if (l) { l.classList.remove('pulling'); l.style.translate = ''; stir(l, [{ translate: dy }, {}], 300); }
    if (drop !== null && drop !== undefined) { if (pull >= 0) ownTrack(pull, drop); else toRow(drop); } ui(); return;
  }
  if (was === 'part' && !moved) seek(doc.parts[part].t);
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
  else { if (t < doc.from + 0.1) doc.from = 0; doc.to = clamp(t, doc.from + 0.1, dur); }
  touched(); ui(); catchUp();
}
function split() {
  if (doc.kind === 'none' || doc.kind === 'captions' || busyNow() || T < doc.from + 0.1 || T > doc.to - 0.1) return toast(doc.kind === 'none' ? 'Select an object first, then split it.' : 'Move to a moment inside its bar to split it.');
  commit(); video.pause(); const d = JSON.parse(JSON.stringify(doc)); d.id = newId(); d.n = nextNo(d); d.from = T; doc.to = T; tidy(d); tidy(doc);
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
  if (id === 'from') doc.from = clamp(t, 0, doc.to - 0.1); else doc.to = clamp(t, doc.from + 0.1, dur); touched(); seek(doc[id]); lanes(); marks(); }
$('lanes').addEventListener('keydown', e => {
  const g = e.target.closest('.grip'), pt = e.target.closest('.on .pt');
  if (pt) { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], i = +pt.dataset.p; if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); commit(); return dropPart(i); } if (!d) return; e.preventDefault(); e.stopPropagation(); commit('part'); return movePart(i, doc.parts[i].t + d * (e.shiftKey ? 1 : 1 / fps)); }
  if (g) { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); commit(g.dataset.e); trim(g.dataset.e, doc[g.dataset.e] + d * (e.shiftKey ? 1 : 1 / fps)); clearTimeout(catchUp.t); catchUp.t = setTimeout(catchUp, 700); }
});
$('lanes').addEventListener('click', e => {
  const l = e.target.closest('.lane'), i = l && +l.dataset.i;
  if (e.target.closest('.lbin')) removeAt(i); else if (l && e.target.closest('.nm') && i !== proj.sel && phase === 'idle') { pick(i); ui(); }
});
let laneKey = '';
const tone = d => (d.kind === 'captions' ? 'words' : d.kind === 'sound' ? 'sound' : 'c' + (d.hue || 0));
// Parts show as shaded stretches with a divider between them. The one being edited is outlined.
function drawCuts(el, d, on) {
  const pc = t => (t / dur) * 100 + '%', parts = (d.parts || []).map((p, i) => ({ i, a: Math.max(d.from, partStart(d, i)), b: Math.min(d.to, partEnd(d, i)) })).filter(p => p.b > p.a + 0.01);
  const holes = placeless(d) ? [] : [...holesOf(d).map(h => [h.a, h.b, 0, h.g[3]]), ...d.gaps.filter(g => g[2]).map(g => [Math.max(g[0], d.from), Math.min(g[1], d.to), 1]).filter(g => g[1] - g[0] > 0.02)];
  const key = parts.length + '|' + on + holes.map(g => (g[2] ? 'k' : g[3]?.ok ? 'd' : 'o')).join(''); if (el.dataset.k !== key) { el.dataset.k = key; el.innerHTML = parts.map(p => `<b></b>`).join('') + parts.slice(1).map(p => `<i class="pt" ${on ? 'role="slider" tabindex="0"' : ''}></i>`).join('') + holes.map(g => `<q class="gap${g[2] ? ' kept' : g[3]?.ok ? ' ok' : ''}" title="${g[2] ? 'Kept on here without a clear view. Click to check it.' : 'Out of sight here, so it’s off. Click to fill it in.'}"></q>`).join(''); }
  const qs = el.querySelectorAll('.gap'); holes.forEach((g, i) => { qs[i].style.left = pc(g[0]); qs[i].style.width = `max(8px, ${pc(g[1] - g[0])})`; qs[i].dataset.a = g[0]; qs[i].dataset.b = g[1]; qs[i].classList.toggle('now', on && T >= g[0] && T <= g[1]); });
  if (!parts.length) return;
  const bs = el.querySelectorAll('b'), is = el.querySelectorAll('.pt');
  parts.forEach((p, j) => { bs[j].className = (j % 2 ? 'alt' : '') + (on && p.i === d.part ? ' now' : ''); bs[j].style.left = pc(p.a); bs[j].style.width = pc(p.b - p.a); if (j) { const e = is[j - 1]; e.style.left = pc(p.a); e.dataset.p = p.i; e.setAttribute('aria-label', `Part ${j + 1} starts`); e.setAttribute('aria-valuemin', 0); e.setAttribute('aria-valuemax', dur.toFixed(1)); e.setAttribute('aria-valuenow', p.a.toFixed(1)); e.setAttribute('aria-valuetext', clock(p.a)); } });
}
function movePart(i, t) { const lo = Math.max(doc.from, partStart(doc, i - 1)) + 2 / fps, hi = Math.min(doc.to, partEnd(doc, i)) - 2 / fps; doc.parts[i].t = clamp(t, lo, Math.max(lo, hi)); touched(); seek(doc.parts[i].t); lanes(); }
const rowsOf = () => { const m = new Map(); proj.items.forEach((d, i) => { if (!m.has(d.row)) m.set(d.row, []); m.get(d.row).push(i); }); return [...m]; };
function lanes() { // one bar per object. Objects that share a row lie on top of each other, shortest in front
  const key = proj.sel + proj.items.map(d => d.kind + d.invert + d.row + d.hue).join();
  if (key !== laneKey) {
    laneKey = key; const was = new Map([...$('lanes').querySelectorAll('.lane')].map(l => [l.dataset.id, [l.parentElement.offsetTop, l.classList.contains('on')]]));
    const grip = (e, l) => `<div class="grip" data-e="${e}" role="slider" tabindex="0" aria-label="${l}"></div>`;
    const bar = i => { const d = proj.items[i]; return `<div class="lane ${tone(d)} ${d.kind === 'captions' ? 'caps' : ''} ${i === proj.sel ? 'on' : ''}" data-i="${i}" data-id="${d.id}"><div class="span"><button class="nm"><svg class="ic"><use href="#i-${d.invert ? 'focus' : d.kind}"/></svg><span></span><em></em></button><button class="lbin"><svg class="ic"><use href="#i-bin"/></svg></button>${i === proj.sel ? grip('from', 'Appears at') + grip('to', 'Disappears at') : ''}</div><div class="cuts"></div>${i === proj.sel ? '<div class="marks"></div>' : ''}</div>`; };
    $('lanes').innerHTML = rowsOf().map(([row, l]) => `<div class="track" data-row="${row}">${l.map(bar).join('')}</div>`).join('');
    if (!proj.items.length) $('lanes').innerHTML = '<p>Everything you add gets its own bar here.</p>';
    for (const l of $('lanes').querySelectorAll('.lane')) { const o = was.get(l.dataset.id), top = l.parentElement.offsetTop; if (!o) { if (was.size || proj.items.length === 1) stir(l, [{ opacity: 0, scale: '.96 .5' }, {}], 340); } else { if (o[0] !== top) stir(l, [{ translate: `0 ${o[0] - top}px` }, {}], 340); if (!o[1] && l.classList.contains('on')) stir(l, [{ filter: 'brightness(1.3)' }, {}], 420); } }
    const on = $('lanes').querySelector('.on')?.parentElement; if (on) $('lanes').scrollTop = Math.max(0, Math.min(on.offsetTop, Math.max($('lanes').scrollTop, on.offsetTop + on.offsetHeight - $('lanes').clientHeight)));
  }
  if (!proj.items.length) return;
  const long = d => proj.items.filter(o => o.row === d.row && o !== d && o.to - o.from > d.to - d.from).length;
  $('lanes').querySelectorAll('.lane').forEach(l => {
    const i = +l.dataset.i, d = proj.items[i]; l.style.zIndex = 1 + 2 * long(d) + (i === proj.sel ? 1 : 0); const sp = l.firstElementChild; sp.style.left = (d.from / dur) * 100 + '%'; sp.style.width = ((d.to - d.from) / dur) * 100 + '%';
    sp.querySelector('span').textContent = title(d); sp.querySelector('em').textContent = status(d); sp.querySelector('.lbin').setAttribute('aria-label', 'Delete ' + title(d));
    drawCuts(l.querySelector('.cuts'), d, i === proj.sel);
    const nm = l.querySelector('.nm'), W1 = $('strip').clientWidth / dur, off = placeless(d) ? [] : [...offGaps(d).map(g => [g[0], g[1]]), ...mates(d).filter(o => o.from > d.from && o.to < d.to).map(o => [o.from, o.to])].sort((p, q) => p[0] - q[0]); nm.style.left = nm.style.right = ''; // the name keeps to a clear stretch of the bar
    if (off.length) { let at = d.from, best = null; for (const g of [...off, [d.to, d.to]]) { const w = (Math.min(g[0], d.to) - at) * W1 - (g[0] >= d.to ? 32 : 0); if (!best || (w > best.w && best.w < 170)) best = { a: at, w }; at = Math.max(at, g[1]); } nm.style.left = Math.max(0, (best.a - d.from) * W1) + 'px'; nm.style.right = Math.max(0, (d.to - best.a) * W1 - best.w) + 'px'; }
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
function set(id, ev, key, read) { $(id).addEventListener(ev, () => { commit(id); doc[key] = read($(id)); if (id === 'font') { doc.bold = null; loadFont(); } touched(); ui(); }); }
set('text', 'input', 'text', e => e.value); set('font', 'change', 'font', e => +e.value); 
set('color', 'input', 'color', e => e.value); set('back2', 'input', 'back', e => e.value); set('smooth', 'input', 'smooth', e => +e.value); set('inside', 'change', 'inside', e => e.checked); set('grow', 'change', 'grow', e => e.checked); set('refind', 'change', 'refind', e => e.checked); set('invert', 'change', 'invert', e => e.checked); set('power', 'input', 'power', e => +e.value);
set('level', 'input', 'level', e => +e.value); set('fill', 'input', 'fill', e => e.value);
for (const [id, key, num] of [['behind', 'behind'], ['speed', 'speed', 1], ['kind', 'kind'], ['shape', 'shape'], ['align', 'align'], ['shadow', 'shadow'], ['enter', 'enter'], ['leave', 'leave'], ['how', 'how'], ['spot', 'spot']]) $(id).addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (!v) return; commit(); doc[key] = num ? +v : v; touched(); ui(); });
$('mode').addEventListener('click', e => {
  const v = e.target.closest('button')?.dataset.v;
  if (!v || v === doc.mode || phase === 'following' || phase === 'recording') return;
  commit(); video.pause(); phase = 'idle'; mend = null; doc.mode = v;
  if (v === 'points' && doc.dense && doc.pts.length > 1) { simplify(); toast(`Its path is now ${doc.pts.length} points you can edit. Undo brings the original back.`); }
  if (v === 'points') { doc.seen = []; doc.gaps = []; }
  if (v === 'follow' && boxy() && !doc.seen.length) { const p = textAt(T); doc.box.x = p.x; doc.box.y = p.y; }
  touched(); ui();
});
// Adding: pick a tool, then click or draw on the video. Nothing lands on top of anything unless it's put there.
let toolPic = '';
function choose(kind, pic) { // kind may also be 'focus', which is a blur turned inside out
  if (!ready || phase === 'following' || phase === 'recording') return;
  closeMenu();
  if (waiting && pic) { const w = waiting; pick(-1); picking = true; Object.assign(doc.box, w); return putOn('image', pic); }
  if (picking && !pic) { if (kind !== 'image') return putOn(kind); waiting = { ...doc.box }; return openPics(); } // the sidebar works on it too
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
  const d = fresh(kind, dur); d.n = nextNo(d); d.row = d.id; d.hue = 0;
  if (kind === 'sound') { d.from = Math.min(T, dur - 0.1); d.to = Math.min(dur, d.from + 1); } else Object.assign(d, { font: 1, size: 0.075, color: '#ffffff', behind: 'edge', back: '#000000', edge: 0.2 });
  proj.items.push(d); pick(proj.items.length - 1); touched(); ui(); if (kind === 'captions') loadFont();
}
const nextNo = d => Math.max(0, ...proj.items.filter(o => (d.face ? o.face : o.kind === 'image' === (d.kind === 'image') && o.kind === 'zoom' === (d.kind === 'zoom') && o.kind === 'sound' === (d.kind === 'sound') && o.invert === d.invert && boxy(o) === boxy(d) && !o.face)).map(o => o.n)) + 1;
function place(kind, b) {
  commit(); tool = pen = null;
  const d = fresh(kind === 'focus' ? 'blur' : kind, dur); if (kind === 'focus') { d.invert = true; d.level = 5; }
  d.n = nextNo(d); d.at = T; d.row = d.id; d.hue = newHue(d); d.from = T > 0.12 && T < dur - 0.12 ? T : 0; // starts at the moment you're looking at
  const host = cover(d) && !d.invert && proj.items.find(o => cover(o) && !o.invert && lit(T, o) && gapAt(T, o) && !gapAt(T, o)[2]), hole = host && gapAt(T, host); // unless another cover has a gap here: then it fills that
  if (hole) { d.row = host.row; d.hue = host.hue; d.from = Math.max(0, hole[0] - 0.1 / fps); d.to = Math.min(dur, hole[1] + 0.1 / fps); toast(`Set to fill the gap in ${title(host)}.`, false, ['Let it run on', () => { if (!proj.items.includes(d)) return; commit(); d.to = dur; if (clash(d, d.row)) ownRow(d); touched(); ui(); catchUp(); }]); }
  if (kind === 'zoom') { const v = baseView(T); d.power = clamp(0.62 / Math.max(b.w / v.w, b.h / v.h), 1.3, 4); }
  if (kind === 'image') { d.pic = toolPic; d.fill = '#ff3b30'; }
  d.x = b.x; d.y = b.y; Object.assign(d.box, label(d) ? plainBox() : { x: b.x, y: b.y, w: b.w, h: b.h });
  proj.items.push(d); pick(proj.items.length - 1); touched(); ui();
  if (kind === 'text') { loadFont(); if (matchMedia('(hover:hover)').matches) { $('text').focus({ preventScroll: true }); $('text').select(); } }
}
// A copy of something tracked by what's in the video is a new thing to place and track. Anything else keeps its movement.
function copyAt(i, along) {
  const o = proj.items[i]; if (!o || phase === 'following' || phase === 'recording') return;
  commit(); video.pause(); if (phase === 'armed') phase = 'idle';
  const d = JSON.parse(JSON.stringify(o)); d.id = newId(); ownRow(d); const at = textAt(T, o), dx = at.x > 0.8 ? -0.05 : 0.05, dy = at.y > 0.8 ? -0.06 : 0.06, anew = !along && o.mode === 'follow' && o.seen.length > 0;
  if (anew) {
    const L = lookAt(T, o), s = between(o.seen, T), z = o.grow || !boxy(o) ? s.s : 1; wear(d, readLook(L)); delete d.parts; delete d.part;
    Object.assign(d, { x: at.x, y: at.y, pts: [], seen: [], gaps: [], at: T, from: T > 0.12 && T < dur - 0.12 ? T : 0, to: dur }); d.box = { ...d.box, x: s.x, y: s.y, w: L.box.w * z, h: L.box.h * z }; if (label(o)) d.size *= o.grow ? at.s : 1;
  } else if (untracked(o)) d.at = T;
  d.x += dx; d.y += dy; d.box.x += dx; d.box.y += dy; for (const q of [...d.pts, ...d.seen]) { q.x += dx; q.y += dy; }
  d.n = nextNo(d); proj.items.splice(i + 1, 0, d); pick(i + 1); touched(); ui();
  if (anew) toast('Copied. Drag it onto something else, then track it.', false, ['Move it with the first one', () => { if (doc !== d || phase !== 'idle') return; travel(past, future); copyAt(proj.items.findIndex(p => p.id === o.id), true); }]);
  else toast(untracked(o) ? 'Copied. Place it, and track them all together.' : 'Copied. It moves the same way as the first one.');
}
/* Pictures and stickers */
$('what').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.v) { where = b.dataset.v; try { localStorage.setItem('where', where); } catch {} whereUi(); return pills(); }
  if (b.dataset.k === 'image') { waiting = { ...doc.box }; return openPics(); } // comes back through choose()
  putOn(b.dataset.k);
});
try { if (localStorage.getItem('where') === 'near') where = 'near'; } catch {}
$('pics').addEventListener('close', () => setTimeout(() => { waiting = null; }, 0));
// The text or picture already covers the thing: follow what's behind it.
$('under').onclick = () => {
  if (!box) return; const w = over.clientWidth, h = over.clientHeight, q = plainBox(); commit();
  Object.assign(doc.box, { x: clamp(box.x / w, 0, 1), y: clamp(box.y / h, 0, 1), w: clamp(box.w / w, q.w * 0.7, 0.5), h: clamp(box.h / h, q.h * 0.8, 0.6), rot: doc.rot }); doc.aim = true; touched(); ui();
};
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
// Look for faces about twice a second, follow them in between, and give each person one cover (see people.js).
async function coverFaces() {
  if (!ready || phase === 'following' || phase === 'recording') return;
  video.pause(); phase = 'idle'; pick(-1); phase = 'following'; progress = 0;
  const me = (job = { stop: false }), id = loadId, { a, b } = proj.cut, k = Math.min(3, 640 / Math.max(W, H)), canvas = document.createElement('canvas'), show = live.getContext('2d'), home = T;
  finding = { found: 0, boxes: [] }; ui(); let painted = 0, fail = null;
  const covered = (t, img, d) => proj.items.some(o => { if (!cover(o) || o.invert || !shown(t, o)) return false; const q = textAt(t, o), z = o.grow ? q.s : 1, l = lookAt(t, o).box; return People.share({ x: q.x * img.width, y: q.y * img.height, w: l.w * img.width * z, h: l.h * img.height * z }, d) > 0.7; }); // already hidden by something
  const people = new People(detect, covered);
  try {
    for await (const f of frames(a, b + 0.5 / fps, k, canvas)) {
      if (me.stop || id !== loadId) break;
      await people.see(f); const { t, img } = f;
      if (performance.now() - painted > 40) {
        painted = performance.now(); T = t; progress = clamp((t - a) / Math.max(0.01, b - a), 0, 1); finding.found = people.all.filter(c => c.hits > 1).length;
        finding.boxes = people.on.map(c => { const q = people.here(c); return { x: q.x / img.width, y: q.y / img.height, w: q.w * 1.3 / img.width, h: q.h * 1.4 / img.height }; });
        live.width = canvas.width; live.height = canvas.height; show.drawImage(canvas, 0, 0); live.hidden = false; coach(); coachBar(); showTime(); draw(); await breathe();
      }
    }
  } catch (e) { fail = e; console.error(e); }
  live.hidden = true; finding = null; if (id !== loadId) return;
  phase = 'idle'; job = null;
  const good = people.finish(), iw = Math.round(W * k), ih = Math.round(H * k);
  if (good.length) {
    commit();
    for (const c of good) {
      const d = fresh('pixelate', dur), e = 1 / fps, t0 = c.pts[0].t, t1 = c.pts[c.pts.length - 1].t; d.face = true; d.level = 8; d.n = nextNo(d); d.aim = true; d.row = d.id; d.hue = newHue(d);
      d.box = { x: 0, y: 0, w: c.w * 1.35 / iw, h: c.h * 1.45 / ih };
      d.pts = c.pts.map(q => ({ t: q.t, x: q.x / iw, y: (q.y - c.h * q.s * 0.06) / ih, s: q.s, ...(q.j ? { j: 1 } : {}) })); d.seen = d.pts.map(q => ({ ...q })); d.x = d.box.x = d.pts[0].x; d.y = d.box.y = d.pts[0].y; d.gaps = c.gaps;
      d.from = t0 - a < e * 1.5 ? 0 : Math.max(0, t0 - e * 0.5); d.to = b - t1 < e * 2.5 && !me.stop ? dur : Math.min(dur, t1 + e * 1.5); if (d.to - d.from < 0.1) d.to = Math.min(dur, d.from + 0.1), d.from = Math.min(d.from, d.to - 0.05);
      proj.items.push(d);
    }
    touched();
  }
  seek(good.length ? clamp(home, a, b) : home); ui();
  toast(fail ? 'Finding faces stopped: ' + fail.message : good.length ? `${me.stop ? 'Stopped. ' : ''}Covered ${good.length === 1 ? '1 person' : good.length + ' people'}. Play it through: faces turned away or very small can be missed.` : 'No faces found. Use Pixelate or Blur to cover them by hand.', good.length > 0);
}
const LOOK = ['kind', 'level', 'shape', 'fill'];
$('allFaces').onclick = () => { commit(); let n = 0; for (const o of proj.items) if (o.face && o !== doc) { for (const k of LOOK) { o[k] = doc[k]; for (const p of o.parts || []) if (p.v) p.v[k] = doc[k]; } n++; } touched(); ui(); toast(`${n + 1} faces now look the same.`); };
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
function openMenu() { const m = $('menu'), on = m.hidden; if (!on) return closeMenu(); const b = $('hideBtn').getBoundingClientRect(); m.hidden = false; $('hideBtn').setAttribute('aria-expanded', 'true'); const side = innerWidth > 899; m.style.left = clamp(side ? b.right + 12 : b.left - 60, 8, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = clamp(side ? b.top - 40 : b.top - m.offsetHeight - 10, 8, innerHeight - m.offsetHeight - 8) + 'px'; m.style.setProperty('--ox', side ? '0' : b.left + b.width / 2 - m.offsetLeft + 'px'); m.style.setProperty('--oy', side ? b.top + b.height / 2 - m.offsetTop + 'px' : '100%'); m.querySelector('button').focus({ preventScroll: true }); }
$('menu').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.add; closeMenu(); if (k === 'faces') coverFaces(); else if (k) choose(k); });
addEventListener('pointerdown', e => { if (!$('menu').hidden && !e.target.closest('#menu,#hideBtn')) closeMenu(); }, true);
$('shape9').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v === undefined) return; commit(); proj.shape.r = +v; sizing = true; touched(); ui(); });
$('keepOn').addEventListener('change', e => { commit(); proj.shape.on = e.target.value; touched(); ui(); });
$('row').addEventListener('change', e => toRow(e.target.value));
$('dup').onclick = $('dupe').onclick = () => copyAt(proj.sel);
$('del').onclick = $('bin').onclick = () => { remove(); over.focus({ preventScroll: true, focusVisible: false }); };
$('clear').onclick = () => { commit(); const p = textAt(T); Object.assign(doc, { x: p.x, y: p.y, pts: [], seen: [], dense: true }); delete doc.parts; delete doc.part; if (boxy()) { doc.box.x = p.x; doc.box.y = p.y; } doc.gaps = []; doc.at = T; mend = null; phase = 'idle'; touched(); ui(); };
async function loadFont() { try { await document.fonts.load(`${weight(doc)} 40px "${FONTS[doc.font][1]}"`, doc.text || 'A'); } catch {} draw(); }
const loadFonts = () => Promise.all(proj.items.filter(d => d.kind === 'text' || d.kind === 'captions').map(d => document.fonts.load(`${weight(d)} 40px "${FONTS[d.font][1]}"`, d.text || 'A').catch(() => {}))).then(draw);
const HOW = { follow: ['It sticks to something in the video.', 'The cover sticks to something in the video.'], drag: ['Move it by hand while the video plays.', 'Move the cover by hand while the video plays.'], points: ['Place it at a few moments. The gaps fill in.', 'Place the cover at a few moments. The gaps fill in.'] };

$('scope').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v) { scope = v; ui(); } });
$('glide').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (!v || !doc.part) return; commit(); doc.parts[doc.part].cut = v === 'cut'; touched(); ui(); });
$('partDrop').onclick = () => { if (doc.part) { commit(); dropPart(doc.part); toast('That change is gone. The look before it carries on.', true); } };
$('partOwn').onclick = () => { if (doc.parts) ownTrack(doc.part); };
function partUi() {
  $('partSec').hidden = !canPart(); if ($('partSec').hidden) return;
  for (const b of $('scope').children) b.setAttribute('aria-pressed', b.dataset.v === scope);
  const n = doc.parts?.length || 1, i = doc.part || 0;
  $('partSay').textContent = n > 1 ? `Part ${i + 1} of ${n}, ${clock(Math.max(doc.from, partStart(doc, i)))} to ${clock(Math.min(doc.to, partEnd(doc, i)))}.` : scope === 'here' ? 'Pause anywhere and change its angle, size or style. The change starts there.' : 'Changes to its angle, size or style apply from start to end.';
  $('rowGlide').hidden = $('partDrop').hidden = !i; $('partBtns').hidden = n < 2; for (const b of $('glide').children) b.setAttribute('aria-pressed', (b.dataset.v === 'cut') === !!doc.parts?.[i].cut);
}
function ui() {
  const busy = phase === 'following' || phase === 'recording' || !!writing, c = boxy(), has = doc.kind !== 'none';
  const v = (id, x) => { if ($(id).value !== String(x)) $(id).value = x; };
  for (const k of ['text', 'font', 'color', 'smooth', 'level', 'fill', 'track', 'lead', 'edge', 'backA', 'round', 'pad', 'alpha', 'shade']) v(k, doc[k]);
  v('power', doc.power); $('refind').checked = doc.refind; $('inside').checked = doc.inside !== false; $('invert').checked = doc.invert; v('palpha', doc.alpha); v('pfill', doc.fill);
  v('back2', doc.back); $('grow').checked = doc.grow; $('levelOut').textContent = doc.level;
  for (const r of document.querySelectorAll('#panel input[type=range]')) r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
  showTurn(); showSize(); partUi();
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
  { const l = has && !caps ? proj.items.filter((o, i) => o !== doc && mixes(o, doc) && proj.items.findIndex(p => p !== doc && p.row === o.row) === i) : []; $('rowRow').hidden = !l.length; const ks = doc.id + doc.row + l.map(o => o.row + title(o)).join('|'); if ($('row').dataset.k !== ks) { $('row').dataset.k = ks; $('row').replaceChildren(...[{ v: '', t: 'Its own' }, ...l.map(o => ({ v: o.row, t: 'With ' + title(o) }))].map(o => { const e = document.createElement('option'); e.value = o.v; e.textContent = o.t.slice(0, 40); return e; })); } $('row').value = l.some(o => o.row === doc.row) ? doc.row : ''; }
  $('rowInside').hidden = doc.kind !== 'text' || doc.mode !== 'follow'; $('rowRefind').hidden = doc.mode !== 'follow'; $('split').disabled = !has || busy || caps; $('dup').hidden = !has || caps; $('picLook').hidden = doc.kind !== 'image'; $('rowPfill').hidden = doc.pic[0] !== 's'; $('coverLook').hidden = !cover();
  $('rowLevel').hidden = doc.kind === 'block'; $('rowFill').hidden = doc.kind !== 'block'; $('weak').hidden = doc.kind === 'block' || doc.level > 5 || doc.invert;
  $('rowSpeed').hidden = doc.mode !== 'drag'; $('fine').hidden = doc.mode === 'points'; $('rowGrow').hidden = doc.mode !== 'follow'; $('clear').hidden = !doc.pts.length;
  $('clear').disabled = phase !== 'idle'; $('lblBack').hidden = doc.behind === 'none'; $('del').disabled = busy;
  for (const b of $('rail').children) if (b.dataset.add) { b.disabled = !ready || busy; b.setAttribute('aria-pressed', tool === b.dataset.add || (b.dataset.add === 'hide' && (!!finding || ['pixelate', 'blur', 'block', 'focus'].includes(tool))) || (b.dataset.add === 'size' && sizing && !has)); }
  const icon = video.paused ? 'play' : 'pause'; if ($('play').dataset.i !== icon) { $('play').dataset.i = icon; $('play').innerHTML = ICON[icon]; $('play').setAttribute('aria-label', icon === 'play' ? 'Play' : 'Pause'); }
  $('play').disabled = !ready || phase !== 'idle'; $('back').disabled = $('fwd').disabled = !ready || phase === 'following' || phase === 'recording';
  $('undo').disabled = !past.length || busy; $('redo').disabled = !future.length || busy; $('save').disabled = !ready || busy;
  whereUi(); pills(); lanes(); marks(); cutUi(); lastClock = ''; showTime(); coach(); draw();
}
const less = matchMedia('(prefers-reduced-motion:reduce)');
function pills() { // where each group's sliding pill sits
  for (const g of document.querySelectorAll('#panel .seg:not(#styles),#where')) {
    const all = [...g.children], i = all.findIndex(b => b.getAttribute('aria-pressed') === 'true'); g.classList.toggle('one', i >= 0); if (i < 0) { g.classList.remove('set'); continue; }
    g.style.setProperty('--n', all.length); g.style.setProperty('--i', i); if (!g.classList.contains('set') && g.offsetParent) requestAnimationFrame(() => g.classList.add('set')); // the first time it's just there
  }
  const look = ['font', 'color', 'behind', 'back', 'shadow', 'shade', 'edge', 'backA', 'round', 'pad', 'caps', 'italic', 'under']; [...$('looks').children].forEach((b, i) => { const l = { ...PLAIN, ...LOOKS[i] }; b.setAttribute('aria-pressed', look.every(k => l[k] === undefined || l[k] === doc[k] || (k === 'back' && l.behind === 'none'))); });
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
  if (e.key === 'Escape' && phase === 'idle') { if (tool) tool = pen = null; else if (mend?.fix) mend = null; else pick(-1); return ui(); }
  const quick = { i: () => setStart(T), o: () => setEnd(T), s: split, t: () => { const g = coach.acts?.find(a => /^(Track|Keep tracking)/.test(a.t)); g?.f(); } }[e.key.toLowerCase()];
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
  const id = ++loadId; ready = false; writing = null; sizing = false; phase = 'idle'; media = null; tool = pen = null; mend = null; past = []; future = [];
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
    const and = l => l.map(title).join(', ').replace(/, ([^,]*)$/, ' and $1'), stuck = proj.items.filter(d => cover(d) && untracked(d)), off = proj.items.filter(d => cover(d) && !d.invert && holesOf(d).some(h => !h.g[3]?.ok));
    $('dp').textContent = (stuck.length ? `${and(stuck)} ${stuck.length > 1 ? 'aren’t tracked, so they stay' : 'isn’t tracked, so it stays'} in one spot. ` : '') + (off.length ? `${and(off)} ${off.length > 1 ? 'have' : 'has'} gaps where ${off.length > 1 ? 'they were' : 'it was'} out of sight, so check that nothing shows there. ` : '') + `${r.w} × ${r.h}, ${(r.blob.size / 1e6).toFixed(1)} MB.` + (r.silent ? ' The sound couldn’t be copied from this file.' : '') + (r.codec !== 'avc' ? ' This browser saved it in a newer format, so an older player may not open it.' : '');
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
