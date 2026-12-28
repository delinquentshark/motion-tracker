'use strict';
{
const $ = id => document.getElementById(id);
const LIB = ['./lib/mediabunny.min.mjs'];
const SPEECH = 'speech/worker.js';
const reel1 = $('video'), video = new Player(reel1), over = $('over'), live = $('live'), octx = over.getContext('2d');
const newId = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fine = t => { t = Math.max(0, t) + 1e-4; return Math.floor(t / 60) + ':' + (Math.floor(t % 60 * 100) / 100).toFixed(2).padStart(5, '0'); }; // zoomed in, single frames show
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
let proj = { items: [], sel: -1, media: [{ id: '0', name: '', kind: 'video', off: 0, len: 1, w: 16, h: 9, fps: 30, sound: false, hue: 0, fit: 'blur', turn: { q: 0, flip: false }, level: { v: 1, pts: [] } }], clips: [{ id: '0', a: 0, b: 1 }], over: [], order: [], names: {}, sounds: [], turn: { q: 0, flip: false }, view: { cx: 0.5, cy: 0.5, w: 1, h: 1, ang: 0, r: 0, on: '', fit: false, back: 'black' } }, doc = fresh('none', 1), past = [], future = [], lastKey = '', lastAt = 0;
const cover = (d = doc) => d.kind === 'pixelate' || d.kind === 'blur' || d.kind === 'block'; // hides something
const boxy = (d = doc) => cover(d) || d.kind === 'zoom'; // sits exactly on what it tracks
const placeless = (d = doc) => d.kind === 'sound' || d.kind === 'captions'; // has times but nothing to drag on the video
/* Every object has its own color, on its bar and on the video. Objects that share a row on the timeline share a color. */
const HUES = ['#2fe3cc', '#8ea2ff', '#ff7ac4', '#8be05a', '#c3a6ff', '#ffd54a', '#ff8a7d', '#66d2ff']; // the bright versions for drawing on the video; index.html has the ones for bars
const bright = d => (d.kind === 'none' || placeless(d) ? '#ff7d1f' : HUES[d.hue || 0]);
function newHue(d) { // the one used least so far
  const used = new Map(); for (const o of proj.items) if (o !== d && o.hue !== undefined && !placeless(o)) used.set(o.row, o.hue);
  const n = HUES.map((_, i) => [...used.values()].filter(h => h === i).length); return n.indexOf(Math.min(...n));
}
function ownRow(d) { d.row = newId(); d.hue = newHue(d); }
const frameKey = d => [d.box.x, d.box.y, d.box.w, d.box.h].map(v => v.toFixed(4)).join(); let frameKeys = new WeakMap(); // to notice when a frame has been moved
let picking = false, where = 'on', waiting = null; // picking = something in the video is framed and nothing is on it yet
let sizing = false, tuning = false, writing = null, lineSel = -1, hasSound = false;
function pick(i) { frameKeys = new WeakMap(); picking = false; mend = null; clipSel = null; if (i >= 0) sizing = tuning = false; lineSel = -1; tool = pen = null; proj.sel = clamp(i, -1, proj.items.length - 1); doc = proj.items[proj.sel] || fresh('none', dur); frameKeys.set(doc, frameKey(doc)); if (phase === 'armed') phase = 'idle'; learn(); }
function restore(json) {
  const p = JSON.parse(json);
  proj = p.items ? p : { items: [{ ...fresh('text', dur), aim: true, ...p }], sel: 0 }; // projects from before there were several objects
  if (!proj.media) { first.level = proj.level || freshLevel(); proj.media = [first]; } // projects from before there could be several files
  proj.media = proj.media.filter((m, i) => !i || files.has(m.id)); const has = t => { const m = homeOf(t); return t >= m.off - 0.5 && t <= endOf(m) + 0.5; }; settleMedia();
  proj.items.forEach((d, i) => { d.aim ??= true; d.n ??= i + 1; d.rot ??= 0; const base = fresh(d.kind, dur); for (const k of ['id', 'invert', 'gaps', 'refind', 'enter', 'leave', 'power', 'how', 'lines', 'spot']) if (d[k] === undefined) d[k] = base[k]; for (const k in PLAIN) if (d[k] === undefined) d[k] = PLAIN[k];
    if (d.lost != null) d.gaps.push([d.lost, 1e9, 0, d.halt ? { stop: 1 } : {}]); delete d.lost; delete d.halt; d.row ??= d.id; d.hue ??= newHue(d); });
  proj.clips ??= proj.cut ? [{ id: newId(), ...proj.cut }] : wholeVideo(); delete proj.cut; proj.clips = proj.clips.filter(c => has(c.a)); for (const c of proj.clips) c.b = Math.min(c.b, hi(c.a)); proj.clips = proj.clips.filter(c => c.b - c.a > 0.02); proj.over = (proj.over || []).filter(c => has(c.a)); proj.order ??= []; proj.names ??= {}; if (!proj.clips.length && !proj.over.length) proj.clips = wholeVideo();
  if (proj.audio) { for (const c of proj.clips) c.split = true; proj.sounds = proj.audio.map(p => ({ ...p, row: 's1' })); } proj.sounds = (proj.sounds || []).filter(p => has(p.a)); proj.items = proj.items.filter(d => has(d.from)); delete proj.audio; delete proj.level;
  proj.turn ??= { q: 0, flip: false }; orient(); if (!proj.view) { const o = proj.shape; proj.view = wholeView(); if (o?.r) { Object.assign(proj.view, { cx: o.x, cy: o.y, on: o.on }); shapeTo(o.r); } } delete proj.shape;
  planKey = ''; settleRows(); pick(proj.sel);
}
const title = d => d.name || (d.kind === 'text' ? d.text.trim().replace(/\s+/g, ' ') || 'Text' : d.kind === 'captions' ? 'Captions' : `${d.face ? 'Face' : d.invert ? 'Focus' : d.kind === 'sound' ? (d.how === 'mute' ? 'Mute' : 'Bleep') : NAMES[d.kind]} ${d.n}`);
const status = d => (!(d.kind === 'sound' ? segS(d.from, d.to) : seg(d.from, d.to)).length ? (isDark(d.from) ? 'Its black space is gone' : 'In a part you removed') : d.kind === 'sound' ? clock(d.to - d.from) + ' long' : d.kind === 'captions' ? (d.lines.length ? d.lines.length + (d.lines.length === 1 ? ' line' : ' lines') : 'Empty') : d.seen.length ? (l => (l.length ? (l.length === 1 && l[0].g[3]?.stop ? `Stopped at ${when(l[0].a)}` : `Tracked, ${l.length} gap${l.length > 1 ? 's' : ''}`) : 'Tracked'))(holesOf(d)) + (l => (l ? `, ${l} guess${l > 1 ? 'es' : ''}` : ''))(guesses(d).length) : d.pts.length > 1 ? (d.dense ? 'Moved by hand' : d.pts.length + ' points') : untracked(d) ? 'Not tracked yet' : 'Stays still');

let fileName = '';
let W = 16, H = 9, dur = 1, fps = 30, T = 0;      // T = time of the frame on screen
let file = null, isSample = false;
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
    const d = doc, at = T; toast(`Changed from ${when(T)} on.`, false, ['Change all of it', () => wholeThing(d, at)]);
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

/* ---------- The cut ----------
   proj.clips are the pieces of the original video that are kept, in the order they play: {id, a, b}, in the original's own time.
   Everything placed on the video uses the original's time too, so effects always go wherever their piece of video goes.
   u is time in the finished video. The original here means the long clock that all files share, see below. */
const isVideo = r => r === 'v' || r.startsWith('o:'), isL = r => r === 'l' || r.startsWith('l:'), linkOf = r => (r === 'v' ? 'l' : 'l:' + r.slice(2)), filmOf = r => (r === 'l' ? 'v' : 'o:' + r.slice(2));
/* proj.clips is the film: its clips follow each other, and one can have a gap (in seconds) of black before it. proj.over holds clips on rows of their own, {id, a, b, u, row}, which start at u.
   Where rows overlap, the one higher up is what's seen. The sound of all of them is heard. */
const vclips = () => { const out = []; let u = 0; for (const c of proj.clips) { u += c.gap || 0; out.push({ c, id: c.id, a: c.a, b: c.b, u, row: 'v' }); u += c.b - c.a; } for (const c of proj.over) out.push({ c, id: c.id, a: c.a, b: c.b, u: c.u, row: c.row }); return out; };
const filmEnd = () => proj.clips.reduce((v, c) => v + (c.gap || 0) + c.b - c.a, 0);
const total = () => Math.max(filmEnd(), ...proj.over.map(c => c.u + c.b - c.a)) || 0.01;
const uAt = i => { let u = 0; for (let k = 0; k < i; k++) u += (proj.clips[k].gap || 0) + proj.clips[k].b - proj.clips[k].a; return u + (proj.clips[i]?.gap || 0); };
function layFilm(l) { // l = [{c, u}] in order: puts these clips on the film, each at its own moment
  let e = 0; proj.clips = l.map(({ c, u }) => { const g = u - e; if (g > 1e-3) c.gap = g; else delete c.gap; delete c.u; delete c.row; e += (c.gap || 0) + c.b - c.a; return c; });
}
const onFilm = () => vclips().filter(c => c.row === 'v').map(({ c, u }) => ({ c, u }));
const clipById = id => proj.clips.find(c => c.id === id) || proj.over.find(c => c.id === id), listV = row => (row === 'v' ? proj.clips : proj.over.filter(c => c.row === row).sort((a, b) => a.u - b.u));
let planKey = '', planned = [];
function plan() { // what's seen from start to end, one piece after the other
  const l = vclips(); if (!proj.over.length && !proj.clips.some(c => c.gap)) return l; const key = l.map(c => [c.id, c.a, c.b, c.u, c.row].join()).join(';') + proj.order; if (key === planKey) return planned;
  const rank = new Map(videoRows().map((r, i) => [r, i])), cuts = [...new Set([0, ...l.flatMap(c => [c.u, c.u + c.b - c.a])].map(v => Math.round(v * 1e5) / 1e5))].sort((a, b) => a - b), out = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const x = cuts[i], y = cuts[i + 1], m = (x + y) / 2; if (y - x < 2e-4) continue; const top = l.filter(c => m > c.u && m < c.u + c.b - c.a).sort((a, b) => rank.get(a.row) - rank.get(b.row))[0], p = out[out.length - 1]; if (!top) { if (p?.id === 'blank') p.b = DARK + y; else out.push({ c: { id: 'blank' }, id: 'blank', row: '', a: DARK + x, b: DARK + y, u: x }); continue; }
    if (p && p.id === top.id && Math.abs(p.u + p.b - p.a - x) < 1e-3) p.b = Math.min(top.b, top.a + y - top.u); else out.push({ c: top.c, id: top.id, row: top.row, a: top.a + Math.max(0, x - top.u), b: Math.min(top.b, top.a + y - top.u), u: x });
  }
  planKey = key; return (planned = out);
}
const whole = id => { if (!proj.over.length) return true; const c = clipById(id); return plan().some(p => p.id === id && Math.abs(p.a - c.a) < 2e-3 && Math.abs(p.b - c.b) < 2e-3); }; // nothing lies in front of it
function clipAt(t) { // which clip holds this moment of the original, or -1 if it's been cut out
  const l = vclips(), e = 0.6 / fps; let i = l.findIndex(c => t >= c.a - 1e-6 && t < c.b - 1e-6);
  if (i < 0) i = l.findIndex(c => t >= c.a - e && t <= c.b + 1e-3); return i;
}
const clipOf = t => vclips()[clipAt(t)];
function uOf(t) {
  if (isDark(t)) return clamp(t - DARK, 0, total());
  const l = vclips(), i = clipAt(t); if (i >= 0) return l[i].u + clamp(t - l[i].a, 0, l[i].b - l[i].a);
  let best = -1; l.forEach((c, k) => { if (c.a > t && (best < 0 || c.a < l[best].a)) best = k; }); if (best >= 0) return l[best].u;
  l.forEach((c, k) => { if (best < 0 || c.b > l[best].b) best = k; }); return l[best].u + l[best].b - l[best].a;
}
function front(u) { const l = plan(); let c = l[0]; for (const k of l) if (u >= k.u - 1e-6) c = k; else break; return clamp(c.a + u - c.u, c.a, c.b); } // what's seen at u
function tOf(u) { // the moment to show at u: what's in front, or the clip that's being worked on
  if (proj.over.length && video.paused) { const c = held(u); if (c) return clamp(c.a + u - c.u, c.a, c.b); } return front(u);
}
function held(u) { // the clip that's selected, or that the selected effect is on, if it plays at u
  const p = picked(), l = vclips(), on = c => u >= c.u - 1e-6 && u < c.u + c.b - c.a - 1e-6; if (p && isClip(p)) return l.find(c => c.id === p.c.id && on(c)); if (doc.kind === 'none' || placeless(doc)) return null; return l.find(c => on(c) && c.b > doc.from + 1e-3 && c.a < doc.to - 1e-3);
}
const hiddenBy = () => { if (!proj.over.length) return null; const c = clipOf(T), u = uOf(T), f = plan().findLast(p => u >= p.u - 1e-6); return c && f && f.id !== c.id ? f : null; }; // what's in front of the moment on screen
const kept = t => (clipAt(t) >= 0 ? t : tOf(uOf(t))); // the nearest moment that's still in the video
function seg(a, b, row) { // where a stretch of the original shows up in the finished video: one piece, or several if the video was cut up inside it
  const out = []; if (isDark(a)) { if (!row || row === 'v') for (const c of plan()) if (c.id === 'blank') { const x = Math.max(a, c.a), y = Math.min(b, c.b); if (y - x > 1e-3) out.push({ a: x, b: y, u: x - DARK, row: 'v' }); } return out; }
  for (const c of vclips()) { if (row && c.row !== row) continue; const x = Math.max(a, c.a), y = Math.min(b, c.b); if (y - x > 1e-3) { const p = out[out.length - 1], at = c.u + x - c.a; if (p && p.row === c.row && Math.abs(p.b - x) < 1e-3 && Math.abs(p.u + p.b - p.a - at) < 1e-3) p.b = y; else out.push({ a: x, b: y, u: at, row: c.row }); } }
  return out;
}
/* The rows, from top to bottom. proj.order is the order the person chose; anything new gets a sensible place. */
function groups() {
  const vids = [...(proj.clips.length ? ['v'] : []), ...new Set(proj.over.map(c => c.row))], auds = audioRows().map(r => r[0]), all = new Set([...vids, ...auds]), l = proj.order.filter(r => all.has(r));
  for (const r of vids) if (!l.includes(r)) { const i = l.findIndex(isVideo); l.splice(i < 0 ? 0 : r === 'v' ? l.findLastIndex(isVideo) + 1 : i, 0, r); }
  for (const r of auds) if (!l.includes(r)) isL(r) ? l.splice(l.findLastIndex(q => isVideo(q) || isL(q)) + 1, 0, r) : l.push(r); return l;
}
const videoRows = () => { const s = new Set(['v', ...proj.over.map(c => c.row)]), l = proj.order.filter(r => s.has(r)), miss = [...s].filter(r => !l.includes(r)); return [...miss.filter(r => r !== 'v'), ...l, ...(miss.includes('v') ? ['v'] : [])]; }; // the ones in front come first
const rowOfItem = d => isDark(d.from) ? 'v' : vclips().find(c => c.b > d.from + 1e-3 && c.a < d.to - 1e-3)?.row;
function settleRows() { // after every change: no holes, nothing overlapping on a row, and every effect on the row of its own clip
  proj.over = proj.over.filter(c => c.b - c.a > 0.02); const say = (r, q) => { proj.order = proj.order.map(x => (x === r ? q : x)); if (proj.names[r]) { proj.names[q] = proj.names[r]; delete proj.names[r]; } };
  for (const c of proj.clips) if (c.gap !== undefined && !(c.gap > 1e-3)) delete c.gap;
  if (!proj.clips.length && proj.over.length) { const r = videoRows().filter(isVideo).findLast(q => q !== 'v'), l = listV(r); proj.over = proj.over.filter(c => c.row !== r); layFilm(l.map(c => ({ c, u: c.u }))); const L = linkOf(r); proj.order = proj.order.filter(q => q !== 'v' && q !== 'l'); say(r, 'v'); say(L, 'l'); for (const s of proj.sounds) if (s.row === L) s.row = 'l'; if (clipSel?.row === 'o' && l.some(c => c.id === clipSel.id)) clipSel.row = 'v'; }
  for (const c of proj.over) c.u = Math.max(0, c.u);
  if (proj.sounds.some(s => isL(s.row))) { const l = linked(); for (const s of proj.sounds) if (isL(s.row) && l.some(p => p.row === s.row && p.u < s.u + s.b - s.a - 0.01 && p.u + p.b - p.a > s.u + 0.01)) s.row = 's:' + newId(); }
  if (proj.over.length) { const seen = new Map(); for (const d of proj.items) { if (placeless(d)) continue; const r = rowOfItem(d); if (!r) continue; if (!seen.has(d.row)) seen.set(d.row, new Map()); const m = seen.get(d.row); if (!m.has(r)) m.set(r, m.size ? newId() : d.row); d.row = m.get(r); } }
}
const spans = () => { const l = vclips().map(c => [c.a, c.b]).sort((p, q) => p[0] - q[0]), out = []; for (const [a, b] of l) { const p = out[out.length - 1]; if (p && a - p[1] < 0.05) p[1] = Math.max(p[1], b); else out.push([a, b]); } return out; }; // the kept parts, in the original's order
const when = t => clock(uOf(t)); // how a moment of the original is shown to the person
const edited = () => { const c = proj.clips[0]; return proj.sounds.length > 0 || proj.over.length > 0 || proj.clips.length > 1 || !c || c.gap || c.view || c.split || c.a > lo(c.a) + 0.02 || c.b < hi(c.a) - 0.02; };
const wholeVideo = () => [{ id: newId(), a: 0, b: main().len }];

/* ---------- Clips and files ----------
   proj.media lists every file in the project: {id, name, kind: video | image | audio, off, len, ...}. Each has its own stretch of one long clock,
   starting at off, with empty time in between. So a time says which file it belongs to, and an effect always stays with its own clip.
   files keeps what can't be saved as text: the file itself, its reader, its frame times and how loud it is. */
const files = new Map(), GAP = 10; let first = null, axis = 0;
const freshLevel = () => ({ v: 1, pts: [] }), main = () => proj.media[0];
const newMedia = (name, kind, off, len, more) => ({ id: newId(), name, kind, off, len, w: 16, h: 9, fps: 30, sound: false, hue: 0, fit: 'blur', turn: { q: 0, flip: false }, level: freshLevel(), ...more });
/* Where nothing plays, the film is black. That's a stretch of its own, far behind all the files: moment u of the finished video is DARK + u. */
const DARK = 1e6, isDark = t => t >= DARK - 0.5, dark = { id: 'blank', name: 'Black', kind: 'image', off: DARK, len: 36000, w: 16, h: 9, fps: 30, sound: false, hue: 0, fit: 'fill', turn: { q: 0, flip: false }, level: freshLevel() };
function homeOf(t) { if (isDark(t)) return dark; const l = proj.media; let m = l[0]; for (let i = 1; i < l.length; i++) if (l[i].off <= t + 0.5) m = l[i]; return m; }
const endOf = m => m.off + m.len, blackAt = t => plan().find(p => p.id === 'blank' && t >= p.a - 0.01 && t <= p.b + 0.01), lo = t => (isDark(t) ? blackAt(t)?.a ?? DARK : homeOf(t).off), hi = t => (isDark(t) ? blackAt(t)?.b ?? endOf(dark) : endOf(homeOf(t))), rate = t => homeOf(t)?.fps || 30;
const shortName = m => m.name.replace(/\.[^.]+$/, '');
const clipName = m => (m.kind === 'image' ? 'Photo' : 'Video') + ' ' + (proj.media.filter(o => o.kind !== 'audio').indexOf(m) + 1);
function settleMedia() { const l = proj.media[proj.media.length - 1]; dur = endOf(l); hasSound = proj.media.some(m => m.sound); dark.fps = main().fps; fps = rate(T); }
function turnOf(m) { // how an added clip is turned. It came in upright, so only turns made since then count
  const a = m.turn, b = proj.turn, flip = a.flip !== b.flip; return { q: (((b.q + (flip ? a.q : -a.q)) % 4) + 4) % 4, flip };
}
// Draws one frame of a clip into a picture the size of the project. Other shapes get blurred or black edges, or fill it.
const tiny = document.createElement('canvas');
function paintSource(g, s, w, h, t = T) {
  const m = homeOf(t), own = m === proj.media[0], { q, flip } = own ? proj.turn : turnOf(m), odd = q % 2;
  const put = (g, w, h, dw, dh) => { g.save(); g.translate(w / 2, h / 2); g.rotate(q * Math.PI / 2); if (flip) g.scale(-1, 1); const a = odd ? dh : dw, b = odd ? dw : dh; paint1(g, s, -a / 2, -b / 2, a, b); g.restore(); };
  if (own) return !q && !flip ? paint1(g, s, 0, 0, w, h) : put(g, w, h, w, h);
  const nw = odd ? m.h : m.w, nh = odd ? m.w : m.h, near = Math.abs(nw / nh / (w / h) - 1) < 0.012, big = Math.max(w / nw, h / nh), small = Math.min(w / nw, h / nh); g.imageSmoothingQuality = 'high';
  if (near) return put(g, w, h, w, h); if (m.fit === 'fill') return put(g, w, h, nw * big, nh * big);
  if (m.fit === 'blur') { tiny.width = 120; tiny.height = Math.max(8, Math.round(120 * h / w)); const k = Math.max(120 / nw, tiny.height / nh); put(tiny.getContext('2d'), 120, tiny.height, nw * k, nh * k); blurFill(g, w, h, tiny, 120, tiny.height); } else { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
  put(g, w, h, nw * small, nh * small);
}
async function reader(m) { // opens a file for reading frame by frame
  const f = files.get(m.id); if (f.reader) return f.reader; let MB, err;
  for (const u of LIB) try { MB = await import(u); break; } catch (e) { err = e; }
  if (!MB) throw Object.assign(new Error('The video reader could not load. Check your connection and try again.'), { cause: err });
  const input = new MB.Input({ source: new MB.BlobSource(f.blob), formats: MB.ALL_FORMATS }), track = await input.getPrimaryVideoTrack();
  if (!track && m.kind === 'video') throw new Error('No picture was found in this file.');
  return (f.reader = { MB, input, track, off: m.off, m });
}
const openMedia = (t = 0) => reader(homeOf(t));
const VIDEO = /\.(mp4|mov|webm|m4v|mkv|avi)$/i, SOUND = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba)$/i, PHOTO = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
const kindOf = f => (/^audio\//.test(f.type) || SOUND.test(f.name) ? 'audio' : /^image\//.test(f.type) || PHOTO.test(f.name) ? 'image' : 'video');
async function attach(m, blob) { // makes a file playable. m gets its real length, size and so on
  const f = { blob, url: URL.createObjectURL(blob) }; files.set(m.id, f);
  try {
    if (m.kind === 'image') {
      const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = f.url; }); const iw = img.naturalWidth || 1280, ih = img.naturalHeight || 720, k = Math.min(1, 1920 / Math.max(iw, ih)), c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(iw * k)); c.height = Math.max(2, Math.round(ih * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); Object.assign(m, { w: c.width, h: c.height, len: m.len || 60, fps: 30 }); f.el = new Still(c, m.len); f.pic = c;
    } else if (m.kind === 'video') {
      const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.className = 'spare'; $('view').prepend(v);
      try { await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('unplayable')); setTimeout(() => (v.readyState > 1 ? ok() : no(new Error('slow'))), 20000); v.src = f.url; }); if (!v.videoWidth) throw new Error('nopicture'); } catch (e) { v.remove(); throw e; }
      m.w = v.videoWidth; m.h = v.videoHeight; f.el = v; const r = await reader(m); m.len ||= isFinite(v.duration) ? v.duration : await r.input.computeDuration(); m.sound = !!(await r.input.getPrimaryAudioTrack());
      const st = await r.track.computePacketStats(120); if (st.averagePacketRate > 1) m.fps = clamp(st.averagePacketRate, 5, 240); ears && wire(v);
    } else { const r = await reader(m), a = await r.input.getPrimaryAudioTrack(); if (!a) throw new Error('nosound'); m.len ||= await r.input.computeDuration(); m.sound = true; }
    if (f.el) video.add(m.id, f.el, m.off, m.len); return m;
  } catch (e) { files.delete(m.id); URL.revokeObjectURL(f.url); throw e; }
}
let adding = false;
const holeAt = u => { const q = plan().find(p => p.id === 'blank' && u >= p.u - 1e-3 && u < p.u + p.b - p.a + 1e-3); if (!q) return null; const l = onFilm(), a = Math.max(0, ...l.filter(o => o.u <= q.u + 1e-3).map(o => o.u + o.c.b - o.c.a)), b = Math.min(...l.filter(o => o.u >= q.u + 1e-3).map(o => o.u), q.u + q.b - q.a); return { a: Math.max(a, q.u), b }; };
function adopt(c, u) { // what was on the black goes onto the clip that's put there
  for (const d of proj.items) if (!placeless(d) && isDark(d.from)) { const m = (d.from + d.to) / 2 - DARK; if (m < u || m >= u + c.b - c.a) continue; const by = c.a - u - DARK; d.from = clamp(d.from + by, c.a, c.b - 0.1); d.to = clamp(d.to + by, d.from + 0.1, c.b); for (const q of [...d.pts, ...d.seen, ...(d.parts || []).slice(1)]) q.t += by; smoothed.delete(d); camPaths.delete(d); }
}
async function addMedia(list, kindOnly, where) { // clips go after the last one, sound goes to the playhead
  list = [...list].filter(Boolean); if (!list.length) return; if (!ready) return openFile(list[0]); if (busyNow() || writing || adding) return toast('Finish or stop what’s running first.');
  adding = true; video.pause(); const id = loadId, before = snap(), got = [], bad = [];
  for (const [i, blob] of list.entries()) {
    const kind = kindOf(blob); if (kindOnly === 'audio' && kind === 'image') { bad.push(blob.name); continue; }
    toast(list.length > 1 ? `Adding ${i + 1} of ${list.length}…` : `Adding ${blob.name}…`);
    const what = kindOnly === 'audio' ? 'audio' : kind, off = Math.ceil(axis) + GAP, m = newMedia(blob.name, what, off, 0, { hue: nextHue(), turn: { ...proj.turn } });
    try { await attach(m, blob); if (!(m.len > 0.05)) throw new Error('empty'); axis = endOf(m); got.push(m); if (id === loadId) proj.media.push(m); if (!isSample) store('media:' + m.id, { blob, name: blob.name }); } catch (e) { console.warn(e); bad.push(blob.name); }
    if (id !== loadId) { adding = false; return; }
  }
  adding = false; const no = bad.length ? ` ${bad.join(', ')} couldn’t be opened.` : ''; if (!got.length) return toast(no.trim() + (kindOnly === 'audio' ? ' MP3, WAV and M4A files work.' : ' MP4 videos, photos, MP3 and WAV files work.'));
  past.push(before); future = []; lastKey = ''; const was = dur; for (const d of proj.items) if (d.kind === 'captions' && d.to >= was - 0.05) d.to = 1e9;
  let to = null, piece = null, room = typeof where === 'number' ? holeAt(where) : (!where || where === 'v') && isDark(T) ? holeAt(uOf(T)) : null, cutTo = false, filled = 0; if (typeof where === 'number') where = 'v'; for (const m of got) { if (m.kind === 'audio') piece = layAudio(m, where); else { const c = { id: newId(), a: m.off, b: m.off + (m.kind === 'image' ? 4 : m.len) }; if (room && room.b - room.a > 0.1) { // into the black space, for as long as it lasts
      const space = room.b - room.a, len = m.kind === 'image' ? Math.min(space, m.len) : Math.min(space, m.len); cutTo ||= m.kind !== 'image' && len < m.len - 0.02; c.b = len >= m.len - 1e-3 ? endOf(m) : m.off + len; layFilm([...onFilm(), { c, u: room.a }].sort((p, q) => p.u - q.u)); adopt(c, room.a); room = { a: room.a + c.b - c.a, b: room.b }; filled++;
    } else if (!where || where === 'v') proj.clips.push(c); else { const l = listV(where); if (where === 'new') where = 'o:' + newId(); proj.over.push({ ...c, row: where, u: l.length ? Math.max(...l.map(q => q.u + q.b - q.a)) : uOf(T) }); } to ??= c; } }
  settleMedia(); pick(-1); ticks.clear(); marked.clear(); sizing = tuning = false; if (to) clipSel = { row: proj.over.some(c => c.id === to.id) ? 'o' : 'v', id: to.id }; else if (piece) clipSel = { row: 's', id: piece.id }; touched(); if (to) seek(to.a); ui();
  const pics = got.filter(m => m.kind !== 'audio').length; toast((filled ? (cutTo ? 'Added in the black space, and cut to fit it. Pull its end to use more.' : 'Added in the black space.') : pics ? `${where && where !== 'v' ? 'Added on that row. It’s in front of what’s below it.' : 'Added to the end.'} Hold ${pics > 1 ? 'a clip' : 'it'} to pick it up and move it.` : 'Your sound is in. Hold it to pick it up and move it.') + no, true);
  for (const m of got) listen(id, m).then(() => study(id, m));
}
const nextHue = () => { const n = Array(6).fill(0); for (const m of proj.media) n[m.hue]++; return n.indexOf(Math.min(...n)); };
function layAudio(m, where) { // at the playhead, on the row that was asked for if there's room, or on one of its own
  const end = total(); let u = uOf(T), row = null; if (end - u < 0.4) u = 0; const fits = (r, u) => { const l = piecesOn(r), n = l.filter(q => q.u >= u - 1e-3).reduce((v, q) => Math.min(v, q.u), end), len = Math.min(m.len, n - u); return !l.some(q => goes(q, u + 1e-3)) && len >= Math.min(m.len, 0.4) - 1e-3 && (len >= m.len - 1e-3 || n >= end - 1e-3) ? len : 0; };
  let len = 0; if (where && where !== 'new') { const l = piecesOn(where), last = Math.max(0, ...l.map(q => q.u + q.b - q.a)); len = fits(where, u); if (!len && end - last > 0.4) { u = last; len = fits(where, u); } if (len) row = where; else u = uOf(T) > end - 0.4 ? 0 : uOf(T); }
  if (!row) { row = 's:' + newId(); len = Math.min(m.len, end - u); if (where && where !== 'new') { const l = groups(); l.splice(l.indexOf(where) + 1, 0, row); proj.order = l; } } const s = { id: newId(), a: m.off, b: m.off + len, u, row, mode: 'over' }; proj.sounds.push(s); return s;
}
let wanted = '', wantRow; const pickMedia = (kind, row) => { wanted = kind; wantRow = row; $('extra').accept = kind === 'audio' ? 'audio/*,video/*,.mp3,.wav,.m4a' : 'video/*,image/*,.mp4,.mov,.webm,.m4v,.mkv'; $('extra').click(); };
$('extra').onchange = e => { const l = [...e.target.files]; e.target.value = ''; addMedia(l, wanted === 'audio' ? 'audio' : '', wantRow); wantRow = undefined; };
$('audAdd').onclick = () => pickMedia('audio');
for (const b of $('fitClip').children) b.onclick = () => { const p = picked(); if (!p) return; commit(); homeOf(p.c.a).fit = b.dataset.v; thumbs.clear(); reelKey = ''; touched(); ui(); };
for (const b of $('mixMode').children) b.onclick = () => { const p = picked(); if (p?.row !== 's') return; commit(); p.c.mode = b.dataset.v; touched(); ui(); toast({ over: 'Both play together.', lower: 'The video’s own sound gets quieter while this plays.', replace: 'This plays instead of the video’s own sound.' }[b.dataset.v]); };

/* ---------- Sound ----------
   Every file has its own volume: level = v at the start, then points {t, v} recorded while it plays. Mutes and bleeps are objects on the same clock.
   So sound edits belong to the sound, and go wherever it goes. A clip's sound follows the clip (row 'l') until it's split off.
   Then it's a piece in proj.sounds, {id, a, b, u, row}, which starts at u in the finished video. Added music is the same kind of piece. */
let loud = 1; try { loud = clamp(+(localStorage.getItem('loud') ?? 1), 0, 1); } catch {}
const linked = () => vclips().filter(c => !c.c.split && homeOf(c.a).sound).map(c => ({ id: c.id, a: c.a, b: c.b, u: c.u, row: linkOf(c.row) }));
const heard = () => [...linked(), ...proj.sounds], added = p => homeOf(p.a).kind === 'audio', goes = (p, u) => u >= p.u - 1e-6 && u < p.u + p.b - p.a;
const audioRows = () => { const m = new Map(); for (const p of [...linked(), ...proj.sounds.filter(s => !added(s)), ...proj.sounds.filter(added)]) { if (!m.has(p.row)) m.set(p.row, []); m.get(p.row).push(p); } for (const v of m.values()) v.sort((a, b) => a.u - b.u); return [...m]; };
const isAudio = row => audioRows().some(r => r[0] === row), isClip = p => p.row === 'v' || p.row === 'o', isLink = p => p.row === 'l';
function segS(a, b, l = heard()) { // where a stretch of sound is heard in the finished video
  const out = []; for (const p of [...l].sort((x, y) => x.u - y.u)) { const x = Math.max(a, p.a), y = Math.min(b, p.b); if (y - x > 1e-3) { const u = p.u + x - p.a, q = out[out.length - 1]; if (q && q.row === p.row && Math.abs(q.b - x) < 1e-3 && Math.abs(q.u + q.b - q.a - u) < 1e-3) q.b = y; else out.push({ a: x, b: y, u, row: p.row }); } } return out;
}
const pieceOf = d => { const l = heard().filter(p => p.b > d.from + 1e-3 && p.a < d.to - 1e-3), u = uOf(T); return l.find(p => goes(p, u)) || l[0]; };
const sAt = (u, p) => clamp(p.a + u - p.u, p.a, p.b), hereOf = d => { const u = uOf(T); if (d.kind === 'sound') { const p = pieceOf(d); return p ? sAt(u, p) : T; } if (!proj.over.length || d.kind === 'captions') return T; const c = vclips().find(c => u >= c.u - 1e-6 && u < c.u + c.b - c.a && c.b > d.from + 1e-3 && c.a < d.to - 1e-3); return c ? c.a + u - c.u : T; }; // the playhead, in the time of what's being edited
function levelAt(t) {
  const { v, pts } = homeOf(t).level; if (!pts.length || t <= pts[0].t) return v;
  let a = 0, b = pts.length - 1; if (t >= pts[b].t) return pts[b].v;
  while (b - a > 1) { const m = (a + b) >> 1; pts[m].t <= t ? (a = m) : (b = m); }
  return pts[a].v + (pts[b].v - pts[a].v) * (t - pts[a].t) / (pts[b].t - pts[a].t || 1e-6);
}
const flatM = m => !m.level.pts.length && Math.abs(m.level.v - 1) < 0.005, flat = () => proj.media.every(flatM);
const hushed = t => proj.items.find(d => d.kind === 'sound' && t >= d.from && t < d.to);
const duck = (u, p) => { if (added(p)) return 1; let k = 1; for (const s of proj.sounds) if (s.mode && s.mode !== 'over' && goes(s, u) && added(s)) k = Math.min(k, s.mode === 'replace' ? 0 : 0.25); return k; }; // added sound can lower or replace the clips' own
const gainAt = (u, p) => { const t = p.a + u - p.u; return hushed(t) ? 0 : levelAt(t) * duck(u, p); };
let ears = null; const tapes = new Map(); // tapes play the sound that's on rows of its own
function wire(el) { if (el.gain || el instanceof Still) return; el.gain = ears.c.createGain(); el.gain.gain.value = 0; ears.c.createMediaElementSource(el).connect(el.gain).connect(ears.c.destination); }
function openEars() { // needs a click first, so it's called from play()
  if (ears) { if (ears.c.state === 'suspended') ears.c.resume(); return; }
  try {
    const c = new AudioContext(), o = c.createOscillator(), beep = c.createGain(); beep.gain.value = 0; o.frequency.value = 1000; o.connect(beep).connect(c.destination); o.start(); ears = { c, beep };
    for (const r of video.reels) wire(r.el);
  } catch (e) { console.warn('Simple sound only:', e); ears = null; }
}
function tapeOf(p) { const m = homeOf(p.a), k = p.row + m.id; let a = tapes.get(k); if (!a) { a = new Audio(); a.preload = 'auto'; a.src = files.get(m.id).url; tapes.set(k, a); if (ears) wire(a); } return a; }
function sound(t) { // called for every frame that's shown
  const on = !video.paused && phase === 'idle', u = uOf(t), l = on ? heard().filter(p => goes(p, u)) : [], own = l.find(p => isL(p.row) && clipById(p.id) && !proj.sounds.includes(p) && whole(p.id) && homeOf(p.a).id === video.now?.id), used = new Set(), at = ears?.c.currentTime; let beep = 0;
  const vol = (el, v) => { if (el.gain) { el.volume = 1; el.gain.gain.setTargetAtTime(v * loud, at, 0.012); } else el.volume = clamp(v * loud, 0, 1); };
  if (phase === 'idle') { video.muted = !on; if (video.el.gain || !(video.el instanceof Still)) vol(video.el, own ? gainAt(u, own) : 0); }
  for (const p of l) {
    if (hushed(p.a + u - p.u)?.how === 'bleep' && duck(u, p) > 0) beep = 0.18; if (p === own) continue; const a = tapeOf(p), want = p.a + u - p.u - lo(p.a); used.add(a); vol(a, gainAt(u, p));
    if (a.paused) { a.currentTime = want; a.play().catch(() => {}); } else if (Math.abs(a.currentTime - want) > 0.12 && !a.seeking) a.currentTime = want;
  }
  for (const a of tapes.values()) if (!used.has(a) && !a.paused) a.pause();
  if (ears) ears.beep.gain.setTargetAtTime(beep * loud, at, 0.005);
  if (fader) fade(t); if (on && tuning) showLevel();
}
/* The volume slider works on one sound: the selected one, or what's heard at the playhead. Sliding it while the video plays records it, like a fader on a mixing desk. */
let fader = null;
function theSound() {
  const p = picked(), u = uOf(T), l = heard(); if (p) { const q = isClip(p) ? l.find(o => isL(o.row) && o.id === p.c.id) || l.find(o => !added(o) && o.b > p.c.a && o.a < p.c.b) : p.c; if (q) return q; }
  if (doc.kind === 'sound') return pieceOf(doc); const now = l.filter(o => goes(o, u)); return now.find(o => !added(o)) || now[0] || l[0] || null;
}
const alone = p => heard().every(o => o.id === p.id || homeOf(o.a) !== homeOf(p.a)); // nothing else comes from the same file
function startFader() { const p = theSound(); if (fader || !p || video.paused || phase !== 'idle') return; lastKey = ''; commit(); const t = sAt(uOf(T), p), m = homeOf(p.a), v = levelAt(t); fader = { p, m, v, got: [{ t: Math.max(m.off, t - 0.02), v }], old: JSON.parse(JSON.stringify(m.level)) }; $('rec').hidden = false; coach(); }
function fade(T1) {
  const { p, m, got: g, old: o } = fader, u = uOf(T1); if (!goes(p, u)) return endFader(); const t = p.a + u - p.u, last = g[g.length - 1]; if (t < last.t - 1e-3) { endFader(); return startFader(); } // jumped back: a new recording
  g.push({ t, v: fader.v }); const from = g[0].t, next = o.pts.find(q => q.t > t + 0.05);
  m.level = { v: from <= m.off + 0.05 ? g[0].v : o.v, pts: [...o.pts.filter(q => q.t < from), ...g, ...(next ? [{ t: next.t - 0.02, v: fader.v }] : []), ...o.pts.filter(q => q.t > t + 0.05)] }; // it stays where you leave it, up to the next recorded part
  paintWaves();
}
function endFader() {
  if (!fader) return; const m = fader.m; fader = null; $('rec').hidden = true; const p = m.level.pts, keep = new Set([0, p.length - 1]), todo = [[0, p.length - 1]]; // only the points that shape it
  while (todo.length) { const [a, b] = todo.pop(); let far = 0.015, at = -1; for (let i = a + 1; i < b; i++) { const v = p[a].v + (p[b].v - p[a].v) * (p[i].t - p[a].t) / (p[b].t - p[a].t || 1e-6), e = Math.abs(p[i].v - v); if (e > far) { far = e; at = i; } } if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); } }
  m.level.pts = p.filter((_, i) => keep.has(i)); touched(); ui(); toast('Volume recorded.', true);
}
function reshape(p, f) { // changes the volume of one sound. If other pieces come from the same file, only this piece changes
  const m = homeOf(p.a), l = m.level; if (alone(p)) { l.v = f(l.v); for (const q of l.pts) q.v = f(q.v); return; }
  const e = 0.002, a = p.a, b = p.b, mid = [{ t: a, v: f(levelAt(a)) }, ...l.pts.filter(q => q.t > a + e && q.t < b - e).map(q => ({ t: q.t, v: f(q.v) })), { t: b - e, v: f(levelAt(b - e)) }];
  const before = a > m.off + 0.01 ? [...l.pts.filter(q => q.t < a - e), { t: a - e, v: levelAt(a - e) }] : [], after = b < endOf(m) - 0.01 ? [{ t: b, v: levelAt(b) }, ...l.pts.filter(q => q.t > b)] : []; if (!before.length) l.v = mid[0].v; l.pts = [...before, ...mid, ...after];
}
function setLevel(v) { // while it's paused: all of it, keeping the shape of anything recorded
  const p = theSound(); if (!p) return; const now = levelAt(sAt(uOf(T), p)), k = now > 0.01 ? v / now : null, bent = homeOf(p.a).level.pts.some(q => q.t > p.a + 0.01 && q.t < p.b - 0.01); reshape(p, x => (!bent ? v : clamp(k === null ? x + v : x * k, 0, 2)));
}
function showLevel() { const p = theSound(), v = fader ? fader.v : p ? levelAt(sAt(uOf(T), p)) : 1, e = $('vol'); if (!fader) e.value = v; e.style.setProperty('--p', v * 50 + '%'); $('volN').textContent = Math.round(v * 100) + '%'; }
$('vol').addEventListener('pointerdown', () => { if (!video.paused) startFader(); });
$('vol').addEventListener('input', () => { const v = +$('vol').value; if (!video.paused && phase === 'idle') { startFader(); if (fader) fader.v = Math.abs(v - 1) < 0.03 ? 1 : v; } else { commit('level'); setLevel(Math.abs(v - 1) < 0.03 ? 1 : v); touched(); lanes(); paintWaves(); $('volReset').hidden = !theSound() || flatM(homeOf(theSound().a)); } showLevel(); });
for (const n of ['pointerup', 'pointercancel', 'change', 'blur']) $('vol').addEventListener(n, () => endFader());
function levelOff(p) { commit(); if (alone(p)) homeOf(p.a).level = freshLevel(); else reshape(p, () => 1); const m = homeOf(p.a); if (m.level.v === 1 && m.level.pts.every(q => q.v === 1)) m.level.pts = []; touched(); ui(); toast('Back to the original volume.', true); }
$('volReset').onclick = () => { const p = theSound(); if (p) levelOff(p); };
$('ear').onclick = () => { const on = $('earBox').hidden; $('earBox').hidden = !on; $('ear').setAttribute('aria-expanded', on); if (on) $('loud').focus({ preventScroll: true }); };
$('loud').addEventListener('input', () => { loud = +$('loud').value; try { localStorage.setItem('loud', loud); } catch {} showLoud(); sound(T); });
function showLoud() { $('loud').value = loud; $('loud').style.setProperty('--p', loud * 100 + '%'); $('ear').querySelector('use').setAttribute('href', loud ? '#i-loud' : '#i-sound'); }
addEventListener('pointerdown', e => { if (!$('earBox').hidden && !e.target.closest('#earBox,#ear')) { $('earBox').hidden = true; $('ear').setAttribute('aria-expanded', false); } }, true);
// Splitting the sound off gives it a row of its own, with its volume changes, mutes and bleeps still on it.
function splitSound(ids) { // ids = the clips it comes from. Returns the row
  const l = linked().filter(p => ids.includes(p.id)); if (!l.length) return null; const row = 's:' + newId(), order = groups(); order.splice(order.indexOf(l[0].row) + 1, 0, row); proj.order = order;
  for (const p of l) { const q = proj.sounds.findLast(s => s.row === row); if (q && Math.abs(q.b - p.a) < 1e-3 && Math.abs(q.u + q.b - q.a - p.u) < 1e-3) q.b = p.b; else proj.sounds.push({ id: newId(), a: p.a, b: p.b, u: p.u, row }); clipById(p.id).split = true; } return row;
}
const joined = () => { const p = picked(), all = vclips().map(c => c.c); if (p?.row === 's' && !added(p.c)) return all.filter(c => c.split && c.b > p.c.a && c.a < p.c.b); if (p && isClip(p)) return p.c.split ? [p.c] : []; return p ? [] : linked().length ? [] : all.filter(c => c.split); }; // the clips whose sound can be put back
$('unlink').onclick = () => {
  const p = picked(), back = joined(); commit();
  if (back.length) { relink(back); clipSel = null; touched(); ui(); return toast('The sound follows the video again.', true); }
  const row = splitSound(p && p.row !== 's' ? [p.c.id] : vclips().map(c => c.id)); if (!row) { past.pop(); return toast('There’s no sound to split off here.'); }
  const s = proj.sounds.find(q => q.row === row); pick(-1); tuning = false; clipSel = { row: 's', id: s.id }; touched(); ui(); toast('The sound has its own row now, with its edits still on it.', true);
};
$('muteAdd').onclick = () => addNow('sound'); $('bleepAdd').onclick = () => addNow('sound', 'bleep');
// How loud each hundredth of a second is, for drawing the sound.
async function listen(id, m) {
  if (!m.sound) return;
  try {
    const r = await reader(m), f = files.get(m.id), track = await r.input.getPrimaryAudioTrack(); if (!track || !(await track.canDecode())) return; const p = new Float32Array(Math.ceil(m.len * 100) + 2); let buf = new Float32Array(0), n = 0;
    for await (const s of new r.MB.AudioSampleSink(track).samples()) {
      if (id !== loadId) { s.close(); return; }
      const need = s.allocationSize({ planeIndex: 0, format: 'f32-planar' }) / 4; if (buf.length < need) buf = new Float32Array(need); s.copyTo(buf.subarray(0, need), { planeIndex: 0, format: 'f32-planar' });
      const k = 100 / s.sampleRate, t0 = s.timestamp * 100; for (let i = 0; i < need; i += 3) { const j = t0 + i * k | 0, v = Math.abs(buf[i]); if (j >= 0 && v > p[j]) p[j] = v; } s.close();
      if (++n % 400 === 0) { f.peaks = p; paintWaves(); await breathe(); }
    }
    f.peaks = p; paintWaves();
  } catch (e) { console.warn('No sound picture:', e); }
}

/* ---------- Where is an object at time t? ---------- */
let smoothed = new WeakMap();
function touched() { settleRows(); sameShape(); const k = frameKey(doc), was = frameKeys.get(doc); if (was !== undefined && was !== k && untracked(doc)) doc.at = T; frameKeys.set(doc, k); sortParts(); smoothed.delete(doc); camPaths.delete(doc); saveSoon(); }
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
const lit = (t, d) => { if (t < d.from - 1e-3) return false; if (t < d.to - 1e-3) return true; const e = hi(d.from); return d.to >= e - 1e-3 && t < e + 0.5; }; // inside its bar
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
const unflip = (g, x) => { g.translate(x, 0); g.scale(-1, 1); g.translate(-x, 0); }; // words stay readable when the picture under them is mirrored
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
  if (d.seen?.length && d.inside !== false) { // text that follows something stays readable at the edges of the frame
    const v = baseView(tNow), a = rad(d.rot - tilt), c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)), ex = (bw * c + bh * n) / 2 + w * 0.012, ey = (bw * n + bh * c) / 2 + w * 0.012, k = rad(v.ang), C1 = Math.cos(k), S1 = Math.sin(k), hold = (q, half, e) => (e > half ? 0 : clamp(q, e - half, half - e));
    const fl = v.flip ? -1 : 1, dx = (x - v.cx * w) * fl, dy = y - v.cy * h, X = hold(dx * C1 - dy * S1, v.w * w / 2, ex), Y = hold(dx * S1 + dy * C1, v.h * h / 2, ey); x = v.cx * w + (X * C1 + Y * S1) * fl; y = v.cy * h - X * S1 + Y * C1;
  }
  const top = y - bh / 2, spin = d.rot - tilt; // text stays level however the picture is tilted
  turn(g, x, y, spin); if (mirrored) unflip(g, x);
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
  return { x, y, w: bw, h: bh, rot: spin };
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
  g.save(); g.globalAlpha = d.alpha; turn(g, x, y, d.rot); if (!!d.mirror !== (mirrored && !/^s:(arrow|bubble)$/.test(d.pic))) unflip(g, x);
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
const hasCaptions = () => proj.items.find(d => d.kind === 'captions');
// Captions sit on the finished frame (x, y, w, h), so cropping and zooming never move them.
function drawCaptions(g, x, y, w, h, t) {
  const d = hasCaptions(); if (!d || !lit(t, d)) return;
  const at = (t, l = d.lines.find(l => t >= l.a - 1e-3 && t < l.b)) => l?.s.trim() && l; let l = at(t); if (!l && proj.over.length) { const u = uOf(t); for (const c of vclips()) if (!l && u >= c.u && u < c.u + c.b - c.a) l = at(c.a + u - c.u); } if (!l) return; // someone who's talking behind another clip still gets captions
  const lean = tilt, was = mirrored; tilt = 0; mirrored = false; g.save(); g.translate(x, y); drawText(g, w, h, { x: 0.5, y: { top: 0.13, middle: 0.5, bottom: 0.87 }[d.spot], s: 1 }, { ...d, text: l.s, grow: false }); g.restore(); tilt = lean; mirrored = was;
}
/* ---------- Framing ----------
   proj.turn is how the original is turned and mirrored: q quarter turns, flip = mirrored first. W and H are the picture's size after that,
   and everything on the video is kept in those terms, so turning or mirroring moves every effect along with it.
   proj.view is the frame of the finished video: its middle (cx, cy) and size (w, h) as shares of the picture, and ang, how far the picture is tilted in it.
   r = its shape (0 = like the video, -1 = free), on = an object it follows, fit = show everything, with bars.
   from = the crop that was applied before this one: the picture that this one is cut from. With on, it follows that object, ox and oy off its middle.
   A clip can have a view of its own, c.view, in the same shape as the video's. It can also be mirrored (flip) and turned (q degrees, part of ang). */
let VW = 16, VH = 9; // the original's own size
const wholeView = () => ({ cx: 0.5, cy: 0.5, w: 1, h: 1, ang: 0, r: 0, on: '', fit: false, back: 'black' });
const paint1 = (g, s, x, y, w, h) => (s.draw ? s.draw(g, x, y, w, h) : g.drawImage(s, x, y, w, h));
function orient() { const q = proj.turn.q % 2, w = q ? VH : VW, h = q ? VW : VH; W = w; H = h; thumbs.clear(); still0.width = 1; }
const norm = a => ((a + 180) % 360 + 360) % 360 - 180;
function turnAll(op) { // 'cw' = a quarter turn to the right, 'flip' = mirror left and right
  const cw = op === 'cw', at = p => ({ ...p, x: cw ? 1 - p.y : 1 - p.x, y: cw ? p.x : p.y }), t = proj.turn;
  if (cw) t.q = (t.q + 1) % 4; else { t.q = (4 - t.q) % 4; t.flip = !t.flip; }
  for (const d of proj.items) {
    if (placeless(d)) continue; stow(d); const rot = r => (cw ? (d.kind === 'image' ? norm(r + 90) : r) : -r); // text stays upright; everything else goes with the picture
    Object.assign(d, at({ x: d.x, y: d.y })); d.box = { ...at(d.box), ...(cw ? { w: d.box.h, h: d.box.w } : {}), rot: cw ? d.box.rot || 0 : -(d.box.rot || 0) }; d.rot = rot(d.rot || 0);
    for (const p of d.parts || []) if (p.v) { if (p.v.rot !== undefined) p.v.rot = rot(p.v.rot); if (cw && p.v.bw !== undefined) [p.v.bw, p.v.bh] = [p.v.bh, p.v.bw]; }
    if (!cw && /^s:(arrow|bubble)$/.test(d.pic)) d.mirror = !d.mirror;
    d.pts = d.pts.map(at); d.seen = d.seen.map(at); for (const g of d.gaps) if (g[3]?.x !== undefined) g[3] = at(g[3]); smoothed.delete(d); camPaths.delete(d);
  }
  const v = proj.view, all = [v, ...partViews().map(c => c.view)]; for (const o of all) for (const q of [o, o.from]) if (q) { Object.assign(q, at2(q, cw)); if (cw) { [q.w, q.h] = [q.h, q.w]; if (o.flip) q.ang = norm(q.ang + 180); if (q.on) [q.ox, q.oy] = [-(q.oy || 0), q.ox || 0]; } else { q.ang = -q.ang; if (q.on) q.ox = -(q.ox || 0); } } for (const o of all) if (o !== v) { if (!cw) o.q = -(o.q || 0); else if (o.flip) o.q = norm((o.q || 0) + 180); }
  orient(); if (cw && v.r > 0) shapeTo(v.r); sameShape(); learn();
}
const at2 = (v, cw) => ({ cx: cw ? 1 - v.cy : 1 - v.cx, cy: cw ? v.cx : v.cy });
const WHOLE = { cx: 0.5, cy: 0.5, w: 1, h: 1, ang: 0 };
const spin2 = (x, y, a) => { const c = Math.cos(rad(a)), n = Math.sin(rad(a)); return { x: x * c - y * n, y: x * n + y * c }; };
const inside2 = (v, B, x = v.cx, y = v.cy) => spin2((x - B.cx) * W * (v.flip ? -1 : 1), (y - B.cy) * H, B.ang), out2 = (v, B, q) => { const p = spin2(q.x, q.y, -B.ang); return { cx: B.cx + p.x * (v.flip ? -1 : 1) / W, cy: B.cy + p.y / H }; }; // a spot measured from the middle of B, as B looks when it's upright, and back
const size2 = B => ({ w: B.w * W, h: B.h * H });
function reach(v, B) { const a = rad(v.ang - B.ang), c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), fw = v.w * W, fh = v.h * H; return { x: (fw * c + fh * s) / 2, y: (fw * s + fh * c) / 2 }; } // how far the frame's corners go from its middle, in B's directions
function settle(v, shrink = true, B = v.from || WHOLE) { // keeps the frame on the picture it's cut from
  const b = size2(B); let e = reach(v, B); if (!v.fit && shrink) { const k = Math.min(1, b.w / 2 / e.x, b.h / 2 / e.y); if (k < 0.99999) { v.w *= k; v.h *= k; e = reach(v, B); } }
  const q = inside2(v, B), lim = (x, half, e) => (e >= half - 0.01 ? 0 : clamp(x, e - half, half - e)); return Object.assign(v, out2(v, B, { x: lim(q.x, b.w / 2, e.x), y: lim(q.y, b.h / 2, e.y) }));
}
function shapeTo(r, v = proj.view, B = v.from || WHOLE) { // give the frame a shape, as big as it can be
  const b = size2(B), A = r === 'video' ? shapeNow() : r || b.w / b.h, d = rad(v.ang - B.ang), c = Math.abs(Math.cos(d)), n = Math.abs(Math.sin(d)), ew = b.w * c + b.h * n, eh = b.w * n + b.h * c; if (r !== 'video') v.r = r; if (r < 0) return;
  const fw = Math.max(ew, eh * A); v.w = fw / W; v.h = fw / A / H; settle(v, true, B);
}
const framed = () => { const v = proj.view; return Math.abs(v.w - 1) > 0.001 || Math.abs(v.h - 1) > 0.001 || Math.abs(v.ang) > 0.01; };
const bars = v => [[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([i, j]) => { const q = spin2(i * v.w * W / 2, j * v.h * H / 2, -v.ang), x = v.cx * W + q.x * (v.flip ? -1 : 1), y = v.cy * H + q.y; return x < -0.6 || y < -0.6 || x > W + 0.6 || y > H + 0.6; }); // does the frame go past the picture?
const shapeNow = () => proj.view.w * W / (proj.view.h * H); // width over height of the finished video
function fromAt(v, t) { // the picture v is cut from, at this moment
  const B = v.from; if (!B) return WHOLE; const o = B.on && proj.items.find(d => d.id === B.on); if (!o) return B; const c = camAt(o, t), r = { ...B, flip: v.flip, cx: c.x + (B.ox || 0), cy: c.y + (B.oy || 0) }; return settle(r, false, WHOLE);
}
const viewOf = t => clipOf(t)?.c.view || proj.view; // a part of the video can have a view of its own
function baseView(t, v0 = viewOf(t)) { const v = { ...v0 }, B = fromAt(v0, t), o = v.on && proj.items.find(d => d.id === v.on); if (o) { const c = camAt(o, t); v.cx = c.x; v.cy = c.y; } else if (v.from) { v.cx += B.cx - v.from.cx; v.cy += B.cy - v.from.cy; } v.from = B === WHOLE ? undefined : B; return settle(v, true, B); }
const partViews = () => [...proj.clips, ...proj.over].filter(c => c.view);
function sameShape() { // parts with a view of their own keep the shape of the video
  const S1 = shapeNow(); for (const { view: v } of partViews()) if (Math.abs(v.w * W / (v.h * H) / S1 - 1) > 0.002) { if (v.fit) shapeTo('video', v); else { const a = Math.sqrt(v.w * W * v.h * H * S1); v.w = a / W; v.h = a / S1 / H; settle(v); } }
}
function viewAt(t) { // the same, with the zooms on top
  const v = baseView(t);
  for (const d of proj.items) if (d.kind === 'zoom' && lit(t, d)) {
    const len = Math.min(0.6, (d.to - d.from) / 2), k = ease(Math.min(d.from <= lo(d.from) + 0.02 ? 1 : clamp((t - d.from) / len, 0, 1), d.to >= hi(d.from) - 0.02 ? 1 : clamp((d.to - t) / len, 0, 1))), c = camAt(d, t), z = 1 + (lookAt(t, d).power - 1) * k;
    v.cx += (c.x - v.cx) * k; v.cy += (c.y - v.cy) * k; v.w /= z; v.h /= z;
  }
  return settle(v, false);
}
function drawBack(g, w, h, src, sw, sh, v = proj.view) { // what fills the bars
  if (v.back === 'blur' && src) return blurFill(g, w, h, src, sw, sh); g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
}
function blurFill(g, w, h, src, sw, sh) {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const k = Math.max(w / sw, h / sh), a = w / k, b = h / k, nx = 26, ny = Math.max(4, Math.round(nx * h / w)), o = shrink(src, sw, sh, (sw - a) / 2, (sh - b) / 2, a, b, nx + 16, ny + 16); soften(o, nx + 16, ny + 16);
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalAlpha = 0.72; g.drawImage(o.c, 8, 8, nx, ny, 0, 0, w, h); g.restore();
}
/* Where the picture sits on screen. C.vw and C.vh are its full size in screen pixels; all positions on the video are worked out in those. */
let C = { fw: 1, fh: 1, vw: 1, vh: 1, cx: 0.5, cy: 0.5, ang: 0 }, cropK = 1, tilt = 0, mirrored = false; // tilt and mirrored: how the picture is drawn, so text can stay level and readable
const vw = () => C.vw, vh = () => C.vh;
function cam() {
  const fw = $('fit').clientWidth || 1, fh = $('fit').clientHeight || 1; if (sizing) { const v = V(), B = fromAt(v, T); return { fw, fh, vw: W * cropK, vh: H * cropK, cx: B.cx, cy: B.cy, ang: v.ang, flip: !!v.flip }; }
  const v = !video.paused && phase === 'idle' ? viewAt(T) : baseView(T), k = fw / (v.w * W); return { fw, fh, vw: W * k, vh: H * k, cx: v.cx, cy: v.cy, ang: v.ang, flip: !!v.flip };
}
const toFit = q => { const a = rad(C.ang), c = Math.cos(a), s = Math.sin(a), x = (q.x - C.cx * C.vw) * (C.flip ? -1 : 1), y = q.y - C.cy * C.vh; return { ...q, x: C.fw / 2 + x * c - y * s, y: C.fh / 2 + x * s + y * c }; };
const toPic = (x, y) => { const a = rad(-C.ang), c = Math.cos(a), s = Math.sin(a); x -= C.fw / 2; y -= C.fh / 2; return { px: (x * c - y * s) * (C.flip ? -1 : 1) + C.cx * C.vw, py: x * s + y * c + C.cy * C.vh }; };
function seen4() { const n = Math.abs(Math.sin(rad(C.ang))), hx = Math.max(20, C.fw / 2 - n * C.fh / 2), hy = Math.max(20, C.fh / 2 - n * C.fw / 2), x = C.cx * C.vw, y = C.cy * C.vh; return { x0: Math.max(0, x - hx), y0: Math.max(0, y - hy), x1: Math.min(C.vw, x + hx), y1: Math.min(C.vh, y + hy) }; } // the part of the picture that's in view
let base = { w: 0, h: 0, key: '' };
function showView() {
  C = cam(); const b = !video.paused && base.w ? base : { w: C.vw, h: C.vh }, el = $('view').style, key = [b.w.toFixed(1), b.h.toFixed(1), proj.turn.q, proj.turn.flip].join();
  if (key !== base.key) { base = { ...b, key }; el.width = b.w + 'px'; el.height = b.h + 'px'; const q = proj.turn.q % 2; Object.assign(reel1.style, { left: '50%', top: '50%', right: 'auto', bottom: 'auto', width: (q ? b.h : b.w) + 'px', height: (q ? b.w : b.h) + 'px', transform: `translate(-50%,-50%) rotate(${proj.turn.q * 90}deg)${proj.turn.flip ? ' scaleX(-1)' : ''}` }); }
  $('reel').hidden = onFirst(); const k = C.vw / base.w; el.transform = `translate(${C.fw / 2}px,${C.fh / 2}px) rotate(${C.ang}deg) scale(${C.flip ? -k : k},${k}) translate(${-C.cx * base.w}px,${-C.cy * base.h}px)`;
  { const B = sizing && V().from ? fromAt(V(), T) : null; el.clipPath = B ? `polygon(${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const q = spin2(i * B.w * W / 2, j * B.h * H / 2, -B.ang); return `${(B.cx + q.x * (C.flip ? -1 : 1) / W) * base.w}px ${(B.cy + q.y / H) * base.h}px`; }).join()})` : ''; }
  const m = $('mat'), v = baseView(T, sizing ? V() : viewOf(T)), on = bars(v); m.hidden = !on; if (on) { const s = sizing ? cropBox() : { x: C.fw / 2, y: C.fh / 2, w: C.fw, h: C.fh }; Object.assign(m.style, { left: s.x - s.w / 2 + 'px', top: s.y - s.h / 2 + 'px', width: s.w + 'px', height: s.h + 'px' }); m.width = 90; m.height = Math.max(8, Math.round(90 * s.h / s.w)); const f = plainFrame(true); drawBack(m.getContext('2d'), m.width, m.height, f, f?.width || 1, f?.height || 1, v); }
  const c = $('cap'), r = devicePixelRatio || 1; c.hidden = !hasCaptions(); if (!c.hidden) { const s = sizing ? cropBox() : { x: C.fw / 2, y: C.fh / 2, w: C.fw, h: C.fh }; c.width = Math.round(C.fw * r); c.height = Math.round(C.fh * r); const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); drawCaptions(g, s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, T); }
  if (sizing) drawCrop();
}
function fit() {
  const s = $('stage'), sw = s.clientWidth, sh = s.clientHeight, pad = sw < 600 ? 0 : 16; let w, h;
  if (sizing) { w = sw; h = sh; cropZoom(); } else { const A = shapeNow(), k = Math.min(sw - pad * 2, (sh - pad * 2) * A); w = Math.round(k); h = Math.round(k / A); }
  document.body.classList.toggle('cropping', sizing); $('crop').hidden = !sizing; Object.assign($('fit').style, { width: w + 'px', height: h + 'px', left: (sw - w) / 2 + 'px', top: (sh - h) / 2 + 'px' }); base.w = 0; base.key = ''; fit.key = [sizing, shapeNow().toFixed(4), W, H].join(); fit.id = cropId(); draw();
}
const refit = () => { if (ready && fit.key !== [sizing, shapeNow().toFixed(4), W, H].join()) fit(); };

/* ---------- Cropping, right on the video ---------- */
let cropPart = false; // is it for the whole video, or just the part under the line?
const several = () => proj.clips.length + proj.over.length > 1, partHere = () => (cropPart && several() ? clipOf(T)?.c : null) || null, V = () => partHere()?.view || proj.view;
function own() { const c = partHere(); if (c && !c.view) { c.view = structuredClone(proj.view); c.view.r = 0; } return V(); } // the first change to a part gives it a view of its own
const cropId = () => (sizing ? partHere()?.id || 'all' : '');
function cropZoom() { // the whole picture and the whole frame fit on the stage
  const s = $('stage'), v = V(), B = fromAt(v, T), b = size2(B), a = rad(v.ang - B.ang), c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)), q = spin2((v.cx - (v.from || B).cx) * W, (v.cy - (v.from || B).cy) * H, v.ang), ox = Math.abs(q.x), oy = Math.abs(q.y);
  cropK = Math.min((s.clientWidth - 48) / Math.max(b.w * c + b.h * n, v.w * W + 2 * ox), (s.clientHeight - (s.clientHeight < 300 ? 72 : 92)) / Math.max(b.w * n + b.h * c, v.h * H + 2 * oy));
}
function cropBox() { const v = baseView(T, V()), B = fromAt(V(), T), q = spin2((v.cx - B.cx) * W * cropK * (v.flip ? -1 : 1), (v.cy - B.cy) * H * cropK, v.ang); return { x: C.fw / 2 + q.x, y: C.fh / 2 + q.y, w: v.w * W * cropK, h: v.h * H * cropK }; }
const cropCtx = $('crop').getContext('2d'); let cropHold = null;
const knobAt = b => ({ x: b.x, y: Math.min(C.fh - 17, b.y + b.h / 2 + 27) });
function drawCrop() {
  const c = $('crop'), r = devicePixelRatio || 1, g = cropCtx, b = cropBox(), x = b.x - b.w / 2, y = b.y - b.h / 2; c.width = Math.round(C.fw * r); c.height = Math.round(C.fh * r); g.setTransform(r, 0, 0, r, 0, 0);
  g.save(); g.beginPath(); const B0 = fromAt(V(), T); for (const [i, p] of [[-1, -1], [1, -1], [1, 1], [-1, 1]].entries()) { const z = spin2(p[0] * B0.w * W / 2, p[1] * B0.h * H / 2, -B0.ang), q = toFit({ x: (B0.cx + z.x * (C.flip ? -1 : 1) / W) * C.vw, y: (B0.cy + z.y / H) * C.vh }); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); } g.closePath(); g.clip(); g.beginPath(); g.rect(0, 0, C.fw, C.fh); g.rect(x, y, b.w, b.h); g.fillStyle = '#0b0c10b5'; g.fill('evenodd'); g.restore();
  if (cropHold) { g.beginPath(); for (const k of [1 / 3, 2 / 3]) { g.moveTo(x + b.w * k, y); g.lineTo(x + b.w * k, y + b.h); g.moveTo(x, y + b.h * k); g.lineTo(x + b.w, y + b.h * k); } g.lineWidth = 1; g.strokeStyle = '#ffffff80'; g.stroke(); }
  g.lineWidth = 3; g.strokeStyle = '#0b0c1080'; g.strokeRect(x, y, b.w, b.h); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.strokeRect(x, y, b.w, b.h);
  const L = Math.min(24, b.w / 4, b.h / 4), hand = () => { g.beginPath(); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const px = x + i * b.w, py = y + j * b.h, sx = i ? -1 : 1, sy = j ? -1 : 1; g.moveTo(px + sx * L, py); g.lineTo(px, py); g.lineTo(px, py + sy * L); } if (!cropPart || !several()) for (const [px, py, h] of [[b.x, y, 1], [b.x, y + b.h, 1], [x, b.y, 0], [x + b.w, b.y, 0]]) { g.moveTo(px - (h ? L / 2 : 0), py - (h ? 0 : L / 2)); g.lineTo(px + (h ? L / 2 : 0), py + (h ? 0 : L / 2)); } };
  { hand(); g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 8; g.strokeStyle = '#0b0c1090'; g.stroke(); hand(); g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke(); }
  const k = knobAt(b), ang = lean1(), say = Math.abs(ang) > 0.05 ? (ang > 0 ? '+' : '') + ang.toFixed(1).replace('.0', '') + '°' : 'Tilt', on = cropHold?.what === 'tilt'; g.font = '600 13px Onest, system-ui, sans-serif'; const tw = g.measureText(say).width + 40; g.beginPath(); g.roundRect(k.x - tw / 2, k.y - 14, tw, 28, 14); g.fillStyle = on ? '#ff7d1f' : '#fff'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#0b0c1050'; g.stroke(); g.fillStyle = '#10142b'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(say, k.x - tw / 2 + 28, k.y + 1);
  g.beginPath(); g.arc(k.x - tw / 2 + 16, k.y, 5, -2.4, 2.2); g.lineWidth = 1.8; g.strokeStyle = '#10142b'; g.stroke(); g.beginPath(); g.moveTo(k.x - tw / 2 + 9, k.y - 5); g.lineTo(k.x - tw / 2 + 13, k.y - 6); g.lineTo(k.x - tw / 2 + 12.6, k.y - 1.4); g.closePath(); g.fill();
}
const lean1 = (v = V()) => norm(v.ang - (v.from ? v.from.ang : v.q || 0)); // how far it's tilted, apart from turns and what was applied before
function cropHit(x, y) {
  const b = cropBox(), k = knobAt(b), l = b.x - b.w / 2, t = b.y - b.h / 2; if (Math.abs(x - k.x) < 40 && Math.abs(y - k.y) < 18) return { what: 'tilt' };
  const near = 20, i = Math.abs(x - l) < near ? -1 : Math.abs(x - l - b.w) < near ? 1 : 0, j = Math.abs(y - t) < near ? -1 : Math.abs(y - t - b.h) < near ? 1 : 0, inX = x > l - near && x < l + b.w + near, inY = y > t - near && y < t + b.h + near;
  if ((i && j || ((i || j) && !partHere())) && inX && inY) return { what: 'size', i, j }; return inX && inY ? { what: 'move' } : null;
}
const cropAt = e => { const r = $('crop').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }, holds = v => { const B = v.from || WHOLE, e = reach(v, B), q = inside2(v, B), b = size2(B); return Math.abs(q.x) + e.x < b.w / 2 + 0.05 && Math.abs(q.y) + e.y < b.h / 2 + 0.05; };
function frameFrom(b, v) { const B = v.from || WHOLE, q = spin2((b.x - C.fw / 2) / cropK, (b.y - C.fh / 2) / cropK, -v.ang); return { ...v, cx: B.cx + q.x * (v.flip ? -1 : 1) / W, cy: B.cy + q.y / H, w: b.w / cropK / W, h: b.h / cropK / H }; }
$('crop').addEventListener('pointerdown', e => {
  if (e.button || !ready || cropHold?.ids?.size > 1) return; const p = cropAt(e); $('crop').focus({ preventScroll: true, focusVisible: false });
  if (cropHold) { cropHold.ids.set(e.pointerId, p); if (cropHold.ids.size === 2) { const [a, b] = [...cropHold.ids.values()]; Object.assign(cropHold, { what: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), v: { ...V() } }); } return; }
  const h = cropHit(p.x, p.y); if (!h) return; e.preventDefault(); $('crop').setPointerCapture(e.pointerId); video.pause(); lastKey = ''; const b = cropBox();
  cropHold = { ...h, x: p.x, y: p.y, b, v: { ...V(), ...(({ cx, cy, w, h, from }) => ({ cx, cy, w, h, from }))(baseView(T, V())) }, ids: new Map([[e.pointerId, p]]), a0: Math.atan2(p.y - b.y, p.x - b.x), before: snap() }; draw();
});
$('crop').addEventListener('pointermove', e => {
  const p = cropAt(e); if (!cropHold) { const h = cropHit(p.x, p.y); $('crop').style.cursor = !h ? '' : h.what === 'tilt' ? 'grab' : h.what === 'move' ? 'move' : h.i && h.j ? (h.i === h.j ? 'nwse-resize' : 'nesw-resize') : h.i ? 'ew-resize' : 'ns-resize'; return; }
  const q = cropHold; if (!q.ids.has(e.pointerId)) return; q.ids.set(e.pointerId, p); if (!q.moved && Math.hypot(p.x - q.x, p.y - q.y) < 3 && q.what !== 'pinch') return;
  if (!q.moved) { q.moved = true; past.push(q.before); if (past.length > 60) past.shift(); future = []; own(); if (q.what === 'move' && V().on) { V().on = ''; toast('It stays where you put it now, instead of following.', true); } }
  const v0 = q.v, b = q.b; let v;
  if (q.what === 'pinch') { const [m, n] = [...q.ids.values()], k = q.d / Math.max(20, Math.hypot(m.x - n.x, m.y - n.y)); v = settle({ ...v0, w: Math.max(0.05, v0.w * k), h: Math.max(0.05, v0.h * k) }); }
  else if (q.what === 'move') v = settle(frameFrom({ ...b, x: b.x + p.x - q.x, y: b.y + p.y - q.y }, v0), false);
  else if (q.what === 'tilt') { const z = v0.ang - lean1(v0); let a = lean1(v0) - (p.x - q.x) * 0.12; a = clamp(a, -45, 45); if (Math.abs(a) < 0.8) a = 0; v = settle({ ...v0, ang: z + Math.round(a * 10) / 10 }); }
  else {
    if ((!q.i || !q.j) && V().r >= 0) V().r = v0.r = -1; // pulling one side makes it a shape of its own
    const lock = partHere() || V().r >= 0 ? b.w / b.h : 0, L = b.x - b.w / 2, R = b.x + b.w / 2, U = b.y - b.h / 2, D = b.y + b.h / 2, dx = p.x - q.x, dy = p.y - q.y, lim = 44;
    let l = q.i < 0 ? Math.min(L + dx, R - lim) : L, r = q.i > 0 ? Math.max(R + dx, L + lim) : R, u = q.j < 0 ? Math.min(U + dy, D - lim) : U, d = q.j > 0 ? Math.max(D + dy, U + lim) : D;
    if (!v0.fit && !lean1(v0) && !(v0.q % 180)) { const z = size2(v0.from || WHOLE), X0 = C.fw / 2 - z.w * cropK / 2, X1 = X0 + z.w * cropK, Y0 = C.fh / 2 - z.h * cropK / 2, Y1 = Y0 + z.h * cropK; l = Math.max(l, X0); r = Math.min(r, X1); u = Math.max(u, Y0); d = Math.min(d, Y1); }
    if (lock) { let w = r - l, h = d - u; if (w / h > lock) w = h * lock; else h = w / lock; if (q.i < 0) l = r - w; else r = l + w; if (q.j < 0) u = d - h; else d = u + h; }
    const want = frameFrom({ x: (l + r) / 2, y: (u + d) / 2, w: r - l, h: d - u }, v0); v = want;
    if (!v0.fit && !holds(want)) { let a = 0, z = 1; for (let n = 0; n < 14; n++) { const m = (a + z) / 2, t = { ...v0 }; for (const k of ['cx', 'cy', 'w', 'h']) t[k] = v0[k] + (want[k] - v0[k]) * m; if (holds(t)) a = m; else z = m; } v = { ...v0 }; for (const k of ['cx', 'cy', 'w', 'h']) v[k] = v0[k] + (want[k] - v0[k]) * a; }
  }
  { const o = V(); for (const k of ['cx', 'cy', 'w', 'h', 'ang']) o[k] = v[k]; if (o.from && v0.from && o.from !== v0.from) { o.cx += o.from.cx - v0.from.cx; o.cy += o.from.cy - v0.from.cy; } } cropUi(); draw();
});
for (const n of ['pointerup', 'pointercancel']) $('crop').addEventListener(n, e => { if (!cropHold) return; cropHold.ids.delete(e.pointerId); if (cropHold.ids.size) return; const moved = cropHold.moved; cropHold = null; if (moved) { touched(); fit(); ui(); } else draw(); });
$('crop').addEventListener('wheel', e => { e.preventDefault(); commit('wheel'); const v = own(), k = Math.exp(e.deltaY * (e.deltaMode ? 0.04 : 0.0014)), n = settle({ ...v, w: Math.max(0.05, v.w * k), h: Math.max(0.05, v.h * k) }); Object.assign(v, { cx: n.cx, cy: n.cy, w: n.w, h: n.h }); touched(); cropUi(); draw(); }, { passive: false });
$('crop').addEventListener('keydown', e => { const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!a) return; e.preventDefault(); e.stopPropagation(); commit('crop'); const k = e.shiftKey ? 0.05 : 0.005, v = own(), d = spin2(a[0] * k * W, a[1] * k * H, -v.ang); v.on = ''; Object.assign(v, settle({ ...v, cx: v.cx + d.x * (v.flip ? -1 : 1) / W, cy: v.cy + d.y / H }, false)); touched(); ui(); });
const cropDo = f => { commit(); f(own()); touched(); fit(); ui(); };
$('shape9').addEventListener('click', e => { const r = e.target.closest('button')?.dataset.v; if (r !== undefined) cropDo(v => { if (+r === 0) { const B = v.from || WHOLE; Object.assign(v, { cx: B.cx, cy: B.cy, fit: false }); } shapeTo(+r); }); });
$('keepOn').addEventListener('change', e => cropDo(v => { v.on = e.target.value; }));
$('fitSeg').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.v; if (k) cropDo(v => { const B = v.from || WHOLE; v.fit = k === 'fit'; v.cx = B.cx; v.cy = B.cy; shapeTo(partHere() ? 'video' : v.r, v); }); });
$('backs').addEventListener('click', e => { const v = e.target.closest('button')?.dataset.v; if (v) cropDo(o => { o.back = v; }); });
// Turning a part turns its view. The rest of the video, and the shape of it, stays as it is.
function turnPart(v, by) { const all = [v, v.from].filter(Boolean); if (by === 'flip') { for (const q of all) q.ang = -q.ang; v.q = -(v.q || 0); v.flip = !v.flip; } else { for (const q of all) { q.ang = norm(q.ang + by); if (by % 180) [q.w, q.h] = [q.h * H / W, q.w * W / H]; } v.q = norm((v.q || 0) + by); } if (v.fit || by % 180) shapeTo('video', v); }
const turnBy = (part, all) => cropDo(v => (partHere() ? part.forEach(k => turnPart(v, k)) : all.forEach(turnAll)));
$('turnL').onclick = () => turnBy([-90], ['cw', 'cw', 'cw']); $('turnR').onclick = () => turnBy([90], ['cw']); $('flipH').onclick = () => turnBy(['flip'], ['flip']); $('flipV').onclick = () => turnBy(['flip', 180], ['flip', 'cw', 'cw']);
$('tilt').addEventListener('input', () => { commit('tilt'); const a = +$('tilt').value, v = own(), z = v.ang - lean1(v); if (!tiltFrom || tiltFrom.key !== lastKey + past.length) tiltFrom = { key: lastKey + past.length, w: v.w, h: v.h }; Object.assign(v, settle({ ...v, w: tiltFrom.w, h: tiltFrom.h, ang: z + (Math.abs(a) < 0.8 ? 0 : a) })); touched(); cropUi(); draw(); });
$('tilt').addEventListener('change', () => { tiltFrom = null; fit(); ui(); }); let tiltFrom = null;
$('tilt').nextElementSibling.onclick = () => cropDo(v => { v.ang -= lean1(v); if (partHere()) shapeTo('video', v); else if (v.r >= 0) shapeTo(v.r); });
$('cropReset').onclick = () => { const c = partHere(); if (c) { commit(); delete c.view; touched(); fit(); ui(); return toast('This part looks like the rest again.', true); } cropDo(() => { while (proj.turn.flip || proj.turn.q) turnAll(proj.turn.flip ? 'flip' : 'cw'); proj.view = wholeView(); }); };
const unapplied = (v = V()) => { const B = v.from || WHOLE; return !!v.on || ['cx', 'cy', 'w', 'h'].some(k => Math.abs(v[k] - B[k]) > 6e-4) || Math.abs(lean1(v)) > 0.05; };
$('cropApply').onclick = () => { // what's cropped now becomes the picture to go on with
  if (!unapplied()) return; cropDo(v => { const n = baseView(T, v), on = v.on || v.from?.on, o = on && proj.items.find(d => d.id === on), c = o && camAt(o, T); v.from = { cx: n.cx, cy: n.cy, w: n.w, h: n.h, ang: n.ang, ...(c ? { on, ox: v.on ? 0 : n.cx - c.x, oy: v.on ? 0 : n.cy - c.y } : {}) }; Object.assign(v, { cx: n.cx, cy: n.cy, w: n.w, h: n.h, on: '', r: 0, fit: false }); }); toast('Applied. Go on from here, or press Start over to go back to the whole picture.', true);
};
$('cropScope').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.v; if (!k) return; cropPart = k === 'part'; fit(); ui(); });
function cropUi() {
  const v = V(), c = partHere(), B = v.from || WHOLE, b = size2(B), A = c ? shapeNow() : v.r > 0 ? v.r : 0, sideways = Math.abs((v.q || 0) % 180) === 90; $('cropScope').hidden = !several(); for (const k of $('cropScope').children) k.setAttribute('aria-pressed', (k.dataset.v === 'part') === !!(cropPart && several())); $('shape9').hidden = !!c;
  $('cropWho').hidden = !(cropPart && several()); if (cropPart && several()) $('cropWho').textContent = c ? `${proj.media.length > 1 ? codeOf(homeOf(c.a)) + ', ' : ''}${clock(uOf(c.a + 0.001))} to ${clock(uOf(c.a + 0.001) + c.b - c.a)}. Move the line to another part to change that one.` : 'The line is on black space. Move it onto a part of the video.'; for (const e of $('turns').children) e.disabled = cropPart && several() && !c; $('tilt').disabled = cropPart && several() && !c; for (const b of $('shape9').children) b.setAttribute('aria-pressed', Math.abs(b.dataset.v - v.r) < 0.001); for (const b of $('fitSeg').children) b.setAttribute('aria-pressed', (b.dataset.v === 'fit') === v.fit); for (const b of $('backs').children) b.setAttribute('aria-pressed', b.dataset.v === v.back);
  const ln = lean1(v); $('rowFit').hidden = !A || Math.abs(A / (sideways && !v.from ? b.h / b.w : b.w / b.h) - 1) < 0.01; $('rowBacks').hidden = !bars(v); $('tilt').value = ln; $('tilt').style.setProperty('--p', (ln + 45) / 0.9 + '%'); $('tilt').nextElementSibling.textContent = (Math.round(ln * 10) / 10) + '°'; $('tilt').nextElementSibling.disabled = Math.abs(ln) < 0.05; $('cropApply').disabled = !unapplied();
  $('cropReset').disabled = c ? !c.view : cropPart && several() ? true : !framed() && !proj.turn.q && !proj.turn.flip && !v.r && !v.from; const vw0 = Math.round(v.w * W), vh0 = Math.round(v.h * H); $('cropSay').textContent = `${vw0} × ${vh0} of ${Math.round(b.w)} × ${Math.round(b.h)}`;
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
const open4pick = () => ready && !isDark(T) && doc.kind === 'none' && !tool && phase === 'idle' && !sizing && !fader && !finding && !writing && !picking;
// A new text first needs to be shown what to track.
const aiming = () => label(doc) && doc.mode === 'follow' && !doc.aim && !doc.still && !doc.seen.length && phase === 'idle' && !tool && shown(T);
// The picture to make covers from. The player gives nothing while it jumps to a new moment,
// so the last still frame is kept: a cover must never blink off.
const still0 = document.createElement('canvas'), onFirst = () => !video.now || video.now === video.reels[0]; let reelKey = '';
function reelFrame() { // added clips are drawn into a picture of the project's size, so what's on screen is what's saved
  const c = $('reel'), k = Math.min(1, 1280 / Math.max(W, H)), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)), key = [video.now.id, video.currentTime, w, h, proj.turn.q, proj.turn.flip].join();
  if (key === reelKey || video.readyState < 2 || video.seeking) return c; reelKey = key; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } paintSource(c.getContext('2d'), video.pic, w, h, video.currentTime); return c;
}
function plainFrame(small) {
  if (phase === 'following' && !live.hidden) return live; if (!onFirst()) return reelFrame();
  if (video.readyState < 2) return still0.width > 1 ? still0 : null;
  const turned = proj.turn.q || proj.turn.flip; if (small || turned || (video.paused && proj.items.some(d => cover(d)))) { const k = Math.min(1, 960 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)); if (still0.width !== w || still0.height !== h) { still0.width = w; still0.height = h; } paintSource(still0.getContext('2d'), video.pic, w, h, 0); }
  return small || turned ? still0 : video.pic;
}
// The tracking frame can be turned to fit a tilted thing. A cover is its own frame, so it has just the one angle.
const frameRot = () => (boxy() ? doc.rot : (mend || doc.box).rot || 0);
// The tracking frame is sized for when following first started; later the thing may look bigger or smaller.
const zoom = () => (doc.seen.length && (!boxy() || doc.grow) ? between(doc.seen, T).s : 1);
const frameBox = () => { if (mend) return { x: mend.x, y: mend.y, w: mend.w, h: mend.h, z: 1 }; const z = zoom(), b = doc.box; return { x: b.x, y: b.y, w: b.w * z, h: b.h * z, z }; };
function draw() {
  if (!over.clientWidth || !ready) return; if (sizing && fit.id !== cropId()) { fit.id = cropId(); queueMicrotask(ui); return fit(); }
  if (syncPart()) queueMicrotask(ui);
  syncMend(); showView(); const r = devicePixelRatio || 1, w = C.vw, h = C.vh; tilt = C.flip ? -C.ang : C.ang; mirrored = !!C.flip;
  if (over.width !== Math.round(C.fw * r)) over.width = Math.round(C.fw * r);
  if (over.height !== Math.round(C.fh * r)) over.height = Math.round(C.fh * r);
  octx.setTransform(r, 0, 0, r, 0, 0); octx.clearRect(0, 0, C.fw, C.fh); octx.translate(C.fw / 2, C.fh / 2); octx.rotate(rad(C.ang)); if (C.flip) octx.scale(-1, 1); octx.translate(-C.cx * w, -C.cy * h);
  const away = doc.kind !== 'none' && !placeless() && homeOf(T) !== homeOf(doc.from), still = video.paused && phase !== 'following' && phase !== 'recording' && !away;
  if (still && doc.pts.length > 1) trail(w, h);
  if (still && doc.kind === 'zoom' && lit(T, doc) && phase === 'idle' && !sizing) { const v = baseView(T), z = lookAt(T, doc), q = textAt(T, doc), n = settle({ ...v, cx: q.x, cy: q.y, w: v.w / z.power, h: v.h / z.power }, false); octx.save(); octx.setLineDash([7, 5]); octx.strokeStyle = '#fff'; octx.lineWidth = 2; turn(octx, n.cx * w, n.cy * h, v.flip ? v.ang : -v.ang); octx.strokeRect((n.cx - n.w / 2) * w, (n.cy - n.h / 2) * h, n.w * w, n.h * h); octx.restore(); }
  const armed = armedBox(), src = plainFrame();
  // While a cover's frame is being placed, show the cover inside the frame.
  outlines = drawAll(octx, w, h, T, src, src?.videoWidth || src?.width, src?.videoHeight || src?.height, d => (armed && boxy() && d === doc ? { x: frameBox().x, y: frameBox().y, s: mend ? mend.w / doc.box.w : zoom() } : null));
  box = outlines.get(doc) || null;
  const k = landing(still && !tool && (doc.kind !== 'none' || picking) ? doc.id + (doc.aim && armed ? 'f' : '') : '');
  if (box && armed && label(doc) && still && !outside(box) && !outside(framePx())) tie(frameBox(), w, h, k);
  if (box && still && !tool && !(armed && boxy())) {
    outline(box, k);
    if (!outside(box)) { const c = cornerSpot(box, w, h); knob(c.x, c.y, '#fff'); }
  }
  if (box && still && !tool && (phase === 'idle' || phase === 'armed') && doc.kind !== 'zoom' && !outside(box)) spinner(box, w, h);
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
  placeTools(box || off, still && phase === 'idle' && !tool && !hold, w, h); const away1 = strays(); if (away1 !== strayed) { strayed = away1; queueMicrotask(ui); }
}
const plainBox = () => { const h = clamp(0.16 * W / H, 0.1, 0.3); return { w: h * H / W, h }; };
function penBox() { // a drag gives its own size, a click gives the usual one
  const w = Math.abs(pen.x1 - pen.x0), h = Math.abs(pen.y1 - pen.y0), big = tool !== 'text' && tool !== 'image' && pen.down && w * vw() > 14 && h * vh() > 14;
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
  w = C.fw; h = C.fh; const dock = innerWidth < 900 && h < 420; el.classList.toggle('dock', dock); el.classList.toggle('slim', w < 372 && !dock);
  if (dock) { const r = $('rail').getBoundingClientRect(); el.style.width = r.width + 'px'; el.style.minHeight = $('coach').getBoundingClientRect().bottom - r.top + 4 + 'px'; el.style.translate = `${Math.round(r.left)}px ${Math.round(r.top)}px`; el.style.setProperty('--ox', '50%'); el.style.setProperty('--oy', '0'); return; } // a small picture has no room for them, so they cover the tool row
  el.style.width = el.style.minHeight = '';
  const b = frameBox(), a = toFit(around({ x: b.x * C.vw, y: b.y * C.vh, w: b.w * C.vw, h: b.h * C.vh, rot: frameRot() })), tw = el.offsetWidth, th = el.offsetHeight, m = 6, dots = [frameSpot(C.vw, C.vh), frameSpin(C.vw, C.vh)].map(toFit), X = x => clamp(x, m, Math.max(m, w - tw - m)), Y = y => clamp(y, m, Math.max(m, h - th - m)); let best = null;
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
  const W1 = vw(), H1 = vh(), o = around({ x: b.x * W1, y: b.y * H1, w: b.w * W1, h: b.h * H1, rot: b.rot }), sw = (kind === 'text' ? 0.3 : 0.26 * H / W) * W1, sh = (kind === 'text' ? 0.13 : 0.26) * H1, gap = 16;
  const V = seen4(), at = [[o.x, o.y - o.h / 2 - gap - sh / 2], [o.x + o.w / 2 + gap + sw / 2, o.y], [o.x - o.w / 2 - gap - sw / 2, o.y], [o.x, o.y + o.h / 2 + gap + sh / 2]].map(([x, y]) => ({ x, y, out: Math.max(0, V.x0 + sw / 2 - x) + Math.max(0, x + sw / 2 - V.x1) + 2 * Math.max(0, V.y0 + sh / 2 - y) + 2 * Math.max(0, y + sh / 2 - V.y1) }));
  const c = at.reduce((m, q) => (q.out < m.out - 24 ? q : m)); const mx = (V.x0 + V.x1) / 2, my = (V.y0 + V.y1) / 2; return { x: clamp(c.x, Math.min(V.x0 + sw / 2, mx), Math.max(V.x1 - sw / 2, mx)) / W1, y: clamp(c.y, Math.min(V.y0 + sh / 2, my), Math.max(V.y1 - sh / 2, my)) / H1 };
}
function putOn(kind, pic) {
  const b = { ...doc.box }; if (!picking) return; picking = false; waiting = null; toolPic = pic || '';
  const lab = kind === 'text' || kind === 'image'; place(kind, lab && where === 'near' ? { ...b, ...nearSpot(b, kind) } : b);
  if (label(doc)) { Object.assign(doc.box, b); doc.aim = true; } else if (cover(doc)) doc.rot = b.rot || 0; else doc.box.rot = 0;
  touched(); learn(); ui();
}
// The toolbar stays inside the picture too, wherever it covers the least: handles first, then the object.
function dodge() { // a message never covers the toolbar: it goes to the bottom of the picture instead
  const t = $('toast'), l = $('tools'); if (t.hidden) return; const a = l.hidden ? null : (l.style.translate.match(/[-\d.]+/g) || []).map(Number), y = a ? (a[1] ?? 1e9) : 1e9; t.classList.toggle('low', y < t.offsetHeight + 20);
}
function placeTools(o, on, w, h) {
  w = C.fw; h = C.fh; const el = $('tools'), go = coach.acts?.find(a => a.go) || coach.acts?.[0], b = $('goTool'); el.hidden = !on || !o;
  if (el.hidden) return document.body.classList.remove('near');
  const ask = aiming(); $('tip').hidden = $('under').hidden = !ask; $('dupe').hidden = ask; el.classList.toggle('asking', ask);
  if (go && b.textContent !== go.t) b.textContent = go.t;
  b.hidden = !go; let slim = go && el.offsetWidth > w - 12; if (slim && ask) { $('tip').hidden = true; slim = el.offsetWidth > w - 12; } b.hidden = !go || slim; document.body.classList.toggle('near', !b.hidden); // a narrow picture gets just the icons; the main button stays below
  const f = $('fit'), a = toFit(around(o)), tw = el.offsetWidth, th = el.offsetHeight, m = 6, dots = [], f0 = armedBox() && !boxy() ? frameBox() : null, fb = f0 && toFit({ x: f0.x * C.vw, y: f0.y * C.vh, w: f0.w * C.vw, h: f0.h * C.vh });
  if (box) { if (doc.kind !== 'zoom') dots.push(toFit(spinSpot(box, C.vw, C.vh))); if (!(armedBox() && boxy())) dots.push(toFit(cornerSpot(box, C.vw, C.vh))); }
  if (armedBox()) dots.push(toFit(frameSpot(C.vw, C.vh))); if (frameTurnable()) dots.push(toFit(frameSpin(C.vw, C.vh)));
  const X = x => clamp(x, m, Math.max(m, w - tw - m)), Y = y => clamp(y, m, Math.max(m, h - th - m)), overlap = (x, y, r) => Math.max(0, Math.min(x + tw, r.x + r.w / 2) - Math.max(x, r.x - r.w / 2)) * Math.max(0, Math.min(y + th, r.y + r.h / 2) - Math.max(y, r.y - r.h / 2)) / (tw * th);
  const top = a.y - a.h / 2, bot = a.y + a.h / 2, mid = a.x - tw / 2; let best = null;
  for (const y of [bot + 16, top - th - 16, bot + 52, top - th - 52, m, h - th - m]) for (const x of [mid, a.x + a.w / 2 + 24, a.x - a.w / 2 - tw - 24, m, w - tw - m]) {
    const l = X(x), t = Y(y), far = Math.hypot(l + tw / 2 - a.x, t + th / 2 - a.y) / 4000;
    let n = far + overlap(l, t, a) + (fb ? overlap(l, t, fb) * 2 : 0);
    for (const q of dots) if (q.x > l - 15 && q.x < l + tw + 15 && q.y > t - 15 && q.y < t + th + 15) n += 5;
    if (!best || n < best.n - 1e-9) best = { n, l, t };
  }
  el.style.translate = `${Math.round(f.offsetLeft + best.l)}px ${Math.round(f.offsetTop + best.t)}px`; dodge();
}
// Handles never leave the picture. The corner one uses whichever corner is in view, or slides along the edge if none is.
const RIM = 13, inView = (q, r = RIM) => { const f = toFit(q); return f.x >= r && f.x <= C.fw - r && f.y >= r && f.y <= C.fh - r; }, pull = (q, r = RIM) => { const f = toFit(q), p = toPic(clamp(f.x, r, Math.max(r, C.fw - r)), clamp(f.y, r, Math.max(r, C.fh - r))); return { x: p.px, y: p.py }; };
function cornerSpot(o, w, h, gap = 4) {
  const c = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([i, j]) => from(o, i * (o.w / 2 + gap), j * (o.h / 2 + gap)));
  const seen1 = c.find(q => inView(q)); if (seen1) return seen1;
  const a = o.w / 2 + gap, b = o.h / 2 + gap; let best = null; for (let i = 0; i <= 48; i++) { const k = i / 24 - 1; for (const [x, y] of [[k * a, b], [a, k * b], [k * a, -b], [-a, k * b]]) { const q = from(o, x, y), n = Math.min(...c.map((z, j) => Math.hypot(z.x - q.x, z.y - q.y) + j * 6)); if (inView(q) && (!best || n < best.n)) best = { q, n }; } } // no corner in sight: the visible bit of its outline that's nearest to one
  if (best) return best.q; const f = toFit(c[0]), k = toPic(f.x > C.fw / 2 ? 1e6 : -1e6, f.y > C.fh / 2 ? 1e6 : -1e6); return pull({ x: k.px, y: k.py }); // it covers the whole screen: the corner of the screen
}
function sizeCursor(o, q) { // points the way the handle pulls, as it looks on the screen: turned object, tilted picture or not
  const a = into(o, q.x, q.y), x = Math.abs(a.x) / (o.w / 2 + 4), y = Math.abs(a.y) / (o.h / 2 + 4), p0 = toFit(from(o, 0, 0)), p1 = toFit(from(o, y > 0.97 && x < 0.9 ? 0 : 20 * Math.sign(a.x), x > 0.97 && y < 0.9 ? 0 : 20 * Math.sign(a.y)));
  return ['ew', 'nwse', 'ns', 'nesw'][((Math.round(Math.atan2(p1.y - p0.y, p1.x - p0.x) / (Math.PI / 4)) % 4) + 4) % 4] + '-resize';
}
const frameSpot = (w, h) => { const b = frameBox(); return cornerSpot({ x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() }, w, h, 0); };
// Where the orange turning handle goes, for objects whose tracking frame is separate from them.
const frameTurnable = () => armedBox() && !boxy();
function frameSpin(w, h) {
  const b = frameBox(), o = { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() }, keep = [frameSpot(w, h), ...(box ? [spinSpot(box, w, h), cornerSpot(box, w, h)] : [])];
  const free = q => inView(q, 16) && keep.every(k => Math.hypot(q.x - k.x, q.y - k.y) > 32), off = q => { if (!box) return true; const i = into(box, q.x, q.y); return Math.abs(i.x) > box.w / 2 + 12 || Math.abs(i.y) > box.h / 2 + 12; };
  const c = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1]].map(([i, j]) => from(o, i * (o.w / 2 + 28), j * (o.h / 2 + 28)));
  return c.find(q => free(q) && off(q)) || c.find(free) || [[-1e6, -1e6], [1e6, -1e6], [-1e6, 1e6], [1e6, 1e6]].map(([x, y]) => pull({ x, y }, 17)).find(free) || pull({ x: 0, y: 0 }, 17);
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
  const ok = q => inView(q, 16) && clear(q) && apart(q), d = o.h / 2 + 30, e = o.w / 2 + 30;
  return [from(o, 0, d), from(o, 0, -d), from(o, -e, 0), from(o, e, 0), from(o, 0, o.h / 2 - 16)].find(ok) || [[0, 0], [-44, 0], [0, -44], [44, 0], [0, 44], [-44, -44]].map(([x, y]) => pull({ x: o.x + x, y: o.y + y }, 16)).find(apart) || pull({ x: 0, y: 0 }, 16);
}
function spinner(o, w, h, orange) {
  const q = orange ? frameSpin(w, h) : spinSpot(o, w, h), me = hold?.what === (orange ? 'boxturn' : 'turn'), a = into(o, q.x, q.y), k = Math.min(1, (Math.abs(a.x) > Math.abs(a.y) ? o.w : o.h) / 2 / (Math.hypot(a.x, a.y) || 1)), e = from(o, a.x * k, a.y * k);
  octx.save();
  octx.beginPath(); octx.moveTo(e.x, e.y); octx.lineTo(q.x, q.y); octx.lineWidth = 1.5; octx.strokeStyle = orange ? bright(doc) : '#fff'; octx.stroke();
  octx.translate(q.x, q.y); if (C.flip) octx.scale(-1, 1); octx.rotate(-rad(C.ang)); octx.translate(-q.x, -q.y); // the handle itself stays level
  octx.beginPath(); octx.arc(q.x, q.y, 12, 0, 7); octx.fillStyle = me || orange ? bright(doc) : '#fff'; octx.fill(); octx.lineWidth = 2; octx.strokeStyle = '#10142b'; octx.stroke();
  octx.beginPath(); octx.arc(q.x, q.y, 5.5, -2.4, 2.2); octx.lineWidth = 1.8; octx.lineCap = 'round'; octx.stroke();
  octx.beginPath(); octx.moveTo(q.x - 7.6, q.y - 5.6); octx.lineTo(q.x - 3.4, q.y - 6.6); octx.lineTo(q.x - 3.6, q.y - 1.6); octx.closePath(); octx.fillStyle = '#10142b'; octx.fill();
  if (me) { octx.font = '600 14px Onest, system-ui, sans-serif'; octx.textAlign = 'center'; const t = Math.round(orange ? doc.box.rot || 0 : doc.rot) + '°', f = toFit(q), ty = f.y > 48 ? q.y - 24 : q.y + 32, tx = q.x + clamp(f.x, 30, C.fw - 30) - f.x; octx.fillStyle = '#17191ee6'; octx.beginPath(); octx.roundRect(tx - 26, ty - 15, 52, 22, 11); octx.fill(); octx.fillStyle = '#fff'; octx.fillText(t, tx, ty + 1); }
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
  if (active && !outside(framePx())) { if (frameTurnable()) spinner({ x: b.x * w, y: b.y * h, w: bw, h: bh, rot: frameRot() }, w, h, true); const c = frameSpot(w, h); knob(c.x, c.y, ink); }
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
let want = null;
function seek(t) {
  if (!isDark(t)) t = clamp(t, 0, Math.max(0, dur - 0.5 / fps)); if (phase === 'idle' || phase === 'armed') t = kept(t);
  T = t; fps = rate(t); showTime(); draw();
  if (video.seeking) want = t; else video.currentTime = t;
}
video.addEventListener('seeked', () => { if (want !== null) { const t = want; want = null; video.currentTime = t; } else draw(); });
video.addEventListener('canplay', () => draw());
// A tiny, soft copy of the picture glows behind the glass panels.
let glowAt = 0;
function glow() {
  const n = performance.now(); if (n - glowAt < 160 || video.readyState < 2) return; glowAt = n;
  const g = $('glow').getContext('2d'); g.globalAlpha = 0.45; g.drawImage(video.pic, 0, 0, 24, 14);
}
let cur = 0, hopping = null; // the piece that's playing, and the jump to the next one while it's under way
function tick(t) {
  glow(); fps = rate(t);
  if (!video.paused && (phase === 'idle' || phase === 'recording')) {
    if (hopping) { if (Math.abs(t - hopping.a) > 0.25 && performance.now() - hopping.at < 1500) return; hopping = null; }
    const P = plan(); let c = P[cur]; if (!c || t < c.a - 0.3 || t > c.b + 0.3) { const i = P.findIndex(q => t >= q.a - 0.6 / fps && t < q.b); if (i >= 0) c = P[(cur = i)]; }
    if (c && P[cur + 1] && t > c.b - 1.6) video.cue(P[cur + 1].a + 0.001); // the next file gets ready
    if (c && t >= c.b - 0.6 / fps) {
      const n = P[cur + 1];
      if (n) { cur++; if (Math.abs(n.a - c.b) > 1.2 / fps) { hopping = { a: n.a, at: performance.now() }; video.currentTime = n.a + 0.001; T = n.a; if (phase === 'recording') { record.from = n.a; record.last = undefined; } showTime(); return; } }
      else if (c.b < hi(c.a) - 0.02) { video.pause(); T = Math.min(t, c.b - 0.5 / fps); sound(T); showTime(); if (phase === 'recording') { hold = null; stopRecording(); } return draw(); }
    }
  }
  if (!video.paused || (!video.seeking && want === null && Math.abs(t - T) < 1.5 / fps)) T = t;
  sound(T); if (phase === 'recording') record();
  showTime(); draw();
}
video.onframe = t => { if (phase !== 'following') tick(t); }; video.onreel = () => { base.key = ''; reelKey = ''; };
if (!Player.frames) { const f = () => { if (!video.paused && !(video.el instanceof Still)) tick(video.currentTime); requestAnimationFrame(f); }; requestAnimationFrame(f); }
const planAt = u => { const l = plan(); let k = 0; l.forEach((c, i) => { if (u >= c.u - 1e-6) k = i; }); return k; };
function play() {
  if (picking) pick(-1);
  if (phase !== 'idle' || !ready || writing) return;
  if (!video.paused) return video.pause();
  if (uOf(T) >= total() - 1.5 / fps) seek(tOf(0));
  if (proj.over.length) { const t = front(uOf(T)); if (Math.abs(t - T) > 1e-3) seek(t); } openEars(); cur = planAt(uOf(T)); hopping = null; video.playbackRate = 1;
  video.play().catch(() => {});
}
for (const e of ['play', 'pause', 'ended']) video.addEventListener(e, () => { const n = e === 'ended' && (phase === 'idle' || phase === 'recording') && plan()[cur]?.b >= hi(plan()[cur].a) - 0.3 && plan()[cur + 1]; if (n) { cur++; hopping = { a: n.a, at: performance.now() }; video.currentTime = n.a + 0.001; T = n.a; return void video.play().catch(() => {}); } if (video.paused) endFader(); sound(T); if (e === 'ended' && phase === 'recording') stopRecording(); ui(); });
const frame = n => { if (phase !== 'idle' && phase !== 'armed') return; video.pause(); const u = uOf(T) + n / fps; seek(!proj.over.length && clipAt(T) === clipAt(T + n / fps) ? T + n / fps + (n > 0 ? 0.001 : 0.0005) : tOf(clamp(u, 0, total())) + 0.0005); ui(); };

/* ---------- Moving things on the picture ---------- */
let hold = null, finger = null, hovered = null;
function at(e) { const r = over.getBoundingClientRect(), q = toPic((e.clientX - r.left) / r.width * C.fw, (e.clientY - r.top) / r.height * C.fh); return { x: q.px / C.vw, y: q.py / C.vh, ...q }; }
function hit(p) {
  const reach = 20, w = vw(), h = vh();
  if (phase === 'following') return null;
  if (tool) return 'pen';
  const armed = armedBox() && (shown(T) || !!mend), b = frameBox(), near = (q, r = reach) => Math.hypot(p.px - q.x, p.py - q.y) < r;
  const inside = o => { if (!o) return false; const q = into(o, p.px, p.py); return Math.abs(q.x) < Math.max(18, o.w / 2 + 5) && Math.abs(q.y) < Math.max(18, o.h / 2 + 5); };
  const calm = phase === 'idle' || phase === 'armed';
  if (calm && box && doc.kind !== 'zoom' && !outside(box) && near(spinSpot(box, w, h), 17)) return 'turn';
  const f = { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h, rot: frameRot() };
  const lost = outside(f); if (armed && !lost && near(frameSpot(w, h))) return 'boxsize';
  if ((shown(T) || mend) && frameTurnable() && !lost && near(frameSpin(w, h), 17)) return 'boxturn';
  if (mend && inside(f)) return 'box';
  if (box && !(armed && boxy())) {
    if (calm && !outside(box) && near(cornerSpot(box, w, h))) return 'size';
    if (inside(box)) return 'item';
  }
  if (armed && inside(f)) return 'box';
  if (!mend && label(doc) && doc.mode === 'follow' && doc.seen.length && phase === 'idle' && video.paused && shown(T) && lit(T, doc)) { const q = between(doc.seen, T); if (inside({ x: q.x * w, y: q.y * h, w: doc.box.w * q.s * w, h: doc.box.h * q.s * h, rot: frameRot() })) return 'loose'; } // the frame of something tracked: grab it to put it right
  if (mend) { for (const [d, o] of [...outlines].reverse()) if (d !== doc && inside(o)) return d; return 'boxto'; } // click where it is
  if (aiming()) return 'pen';
  if (picking) return null; // clicking anywhere else lets go of it
  if (phase === 'idle') for (const [d, o] of [...outlines].reverse()) if (d !== doc && inside(o)) return d; // another object: select it
  if (open4pick()) return 'pen';
  return null;
}
function keepIn(x, y, hw = 12 - RIM, hh = 12 - RIM) { // the nearest spot in the part of the picture you can see. hw, hh = how much room to leave on each side
  const f = toFit({ x: x * vw(), y: y * vh() }), a = RIM + hw, b = RIM + hh, q = toPic(a * 2 > C.fw ? C.fw / 2 : clamp(f.x, a, C.fw - a), b * 2 > C.fh ? C.fh / 2 : clamp(f.y, b, C.fh - b)); return { x: clamp(q.px / vw(), 0, 1), y: clamp(q.py / vh(), 0, 1) };
}
function outside(o) { // not a bit of it is in view
  const seen1 = q => { const f = toFit(q); return f.x > 0 && f.x < C.fw && f.y > 0 && f.y < C.fh; }, m = toPic(C.fw / 2, C.fh / 2), i = into(o, m.px, m.py); if (seen1(o) || (Math.abs(i.x) < o.w / 2 && Math.abs(i.y) < o.h / 2)) return false;
  for (let k = -1; k <= 1.001; k += 1 / 12) if ([[k, -1], [k, 1], [-1, k], [1, k]].some(([x, y]) => seen1(from(o, x * o.w / 2, y * o.h / 2)))) return false; return true;
}
const framePx = () => { const b = frameBox(); return { x: b.x * vw(), y: b.y * vh(), w: b.w * vw(), h: b.h * vh(), rot: frameRot() }; };
function strays() { // which of the selected object's parts can't be seen right now: itself, the frame it's to follow
  if (!video.paused || phase !== 'idle' || tool || hold || mend || sizing || doc.kind === 'none' || placeless() || !box || !shown(T)) return ''; const q = textAt(T);
  return (outside(box) && outside({ ...box, x: q.x * vw(), y: q.y * vh() }) ? 'o' : '') + (armedBox() && !boxy() && !aiming() && outside(framePx()) ? 'f' : '');
}
function bringBack() {
  const s = strays(); if (!s) return; lastKey = ''; commit(); const fits = (o, x, y) => { const a = around({ ...o, rot: (o.rot || 0) + C.ang }); return keepIn(x, y, a.w / 2, a.h / 2); };
  if (s.includes('o')) { const q = textAt(T), k = fits(box, q.x, q.y); moveText(k.x, k.y); } if (s.includes('f')) Object.assign(doc.box, fits(framePx(), doc.box.x, doc.box.y)); touched(); ui();
}
let strayed = '';
function moveText(x, y, key) { // x, y = where the object's middle should be right now
  ({ x, y } = keepIn(x, y)); // never let it get lost off the edge of what you can see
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
  const cur = textAt(T);
  hold = { what, id: e.pointerId, dx: cur.x - p.x, dy: cur.y - p.y, moved: false, x: p.px, y: p.py };
  if (what === 'loose') { startFix(); hold.what = what = 'box'; }
  if (what === 'item' && boxy() && doc.mode === 'follow' && doc.seen.length && phase === 'idle' && !mend) hold.loose = true; // a tracked cover that's dragged is being put right
  if (what === 'boxto') { hold.tap = mend; mend.x = clamp(p.x, 0, 1); mend.y = clamp(p.y, 0, 1); mend.moved = true; hold.what = what = 'box'; }
  const fb = mend || doc.box;
  if (what === 'box') { hold.dx = fb.x - p.x; hold.dy = fb.y - p.y; }
  if (what === 'boxturn') { const w = vw(), h = vh(); hold.rot = fb.rot || 0; hold.a = Math.atan2(p.py - fb.y * h, p.px - fb.x * w); }
  if (what === 'turn') { hold.rot = doc.rot; hold.a = Math.atan2(p.py - box.y, p.px - box.x); }
  if (what === 'size') { hold.size = doc.size; hold.d = Math.hypot(p.px - box.x, p.py - box.y); hold.more = Math.max(0, 40 - hold.d); }
  if (what === 'boxsize' || (what === 'size' && boxy())) { const c = what === 'size' ? cur : fb, m = what === 'size' ? doc.box : fb, z = what === 'size' ? (doc.grow ? cur.s : 1) : mend ? 1 : zoom(), w = vw(), h = vh(), q = into({ x: c.x * w, y: c.y * h, rot: what === 'size' ? doc.rot : frameRot() }, p.px, p.py); hold.ox = m.w * w * z / 2 - Math.abs(q.x); hold.oy = m.h * h * z / 2 - Math.abs(q.y); hold.d0 = Math.hypot(q.x, q.y) || 1; hold.w0 = m.w; hold.h0 = m.h; }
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
    over.style.cursor = !h ? '' : h === 'pen' ? 'crosshair' : typeof h === 'object' ? 'pointer' : h === 'turn' || h === 'boxturn' ? 'grab' : h === 'size' && box ? sizeCursor(box, cornerSpot(box, vw(), vh())) : h === 'boxsize' ? sizeCursor({ x: frameBox().x * vw(), y: frameBox().y * vh(), w: frameBox().w * vw(), h: frameBox().h * vh(), rot: frameRot() }, frameSpot(vw(), vh())) : phase === 'armed' ? 'grab' : 'move'; return;
  }
  if (phase === 'recording') { finger = keepIn(p.x + hold.dx, p.y + hold.dy); return; }
  if (phase === 'armed' && hold.what === 'item') return;
  if (!hold.moved) { if (Math.hypot(p.px - hold.x, p.py - hold.y) < 3) return; hold.moved = true; if (hold.loose) { startFix(); hold.what = 'box'; } if (mend && /^box/.test(hold.what)) mend.moved = true; else { lastKey = ''; commit(); } }
  const b = mend && /^box/.test(hold.what) ? mend : doc.box, w = vw(), h = vh();
  if (hold.what === 'item') moveText(p.x + hold.dx, p.y + hold.dy);
  if (hold.what === 'box') { Object.assign(b, keepIn(p.x + hold.dx, p.y + hold.dy)); if (!mend) follower(); }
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
    const quick = !pen.down || Math.hypot((pen.x1 - pen.x0) * vw(), (pen.y1 - pen.y0) * vh()) < 14;
    if (tool) { const k = tool; place(k, b); if (quick && k !== 'text' && k !== 'image') snugFace(doc.box); return; }
    if (open4pick()) { const tap = Math.abs(pen.x1 - pen.x0) * vw() < 14; pen = null; picking = true; Object.assign(doc.box, b, { rot: 0 }); ui(); return tap && snugFace(doc.box); }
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
  const z = b === mend ? Math.sqrt(f.w * f.h / (doc.box.w * doc.box.h)) : 0; Object.assign(b, { x: f.x, y: f.y - f.h * 0.04, w: z ? doc.box.w * z : f.w, h: z ? doc.box.h * z : f.h }); if (b === mend) mend.moved = true; else if (d.kind !== 'none') { if (boxy(d)) { d.x = b.x; d.y = b.y; } frameKeys.set(d, frameKey(d)); saveSoon(); } land.id = ''; draw(); placeWhat(vw(), vh());
}
over.addEventListener('pointerup', letGo); over.addEventListener('pointercancel', letGo);

/* ---------- Drag it myself ---------- */
function arm() { commit(); if (doc.dense === false) densify(); if (T >= doc.to - 0.15 || !shown(T)) seek(doc.from); phase = 'armed'; video.pause(); ui(); }
function startRecording() {
  if (T >= doc.to - 1.5 / fps) return;
  phase = 'recording'; record.from = T;
  if (!doc.pts.length) { doc.pts = [{ t: T, x: finger.x, y: finger.y, s: 1 }]; doc.dense = true; }
  doc.seen = []; doc.gaps = [];
  cur = planAt(uOf(T)); hopping = null; video.playbackRate = doc.speed; video.muted = true; video.play().catch(() => {}); ui();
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
function stopRecording() { video.pause(); video.playbackRate = 1; phase = T >= doc.to - 2 / fps ? 'idle' : 'armed'; record.last = undefined; ui(); }

/* ---------- Follow something ---------- */
// Frames in order from a to b. Falls back to stepping the player if the file can't be read directly.
async function* frames(a, b, k, canvas, more = []) { // more = other sizes wanted of the same pictures
  const all = [{ k, c: canvas }, ...more].map(o => { const g = o.c.getContext('2d', { willReadFrequently: true }), w = Math.round(W * o.k), h = Math.round(H * o.k); o.c.width = w; o.c.height = h; return { g, w, h }; });
  const read = (t, paint) => { const l = all.map(o => { paint(o.g, o.w, o.h); return o.g.getImageData(0, 0, o.w, o.h); }); return { t, img: l[0], all: l }; };
  const M = homeOf(a); let m = null; b = Math.min(b, endOf(M) + 0.01);
  if (M.kind === 'image') { for (let t = a; t < b; t += 0.1) { yield read(t, (g, w, h) => paintSource(g, files.get(M.id).pic, w, h, t)); await breathe(); } return; }
  try { m = await reader(M); if (!(await m.track.canDecode())) m = null; } catch { m = null; }
  if (m) {
    const it = new m.MB.VideoSampleSink(m.track).samples(Math.max(0, a - M.off), b - M.off);
    try { for await (const s of it) { const t = s.timestamp + M.off, f = read(t, (g, w, h) => paintSource(g, s, w, h, t)); s.close(); yield f; } }
    finally { await it.return?.(); }
  } else {
    for (let t = a; t < b; t += 1 / fps) {
      await new Promise(r => { video.addEventListener('seeked', r, { once: true }); video.currentTime = t + 0.001; setTimeout(r, 2500); });
      yield read(t, (g, w, h) => paintSource(g, video.pic, w, h, t));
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
  const at = clamp(d.at ?? (lit(T, d) ? T : d.from), lo(d.from), Math.max(lo(d.from), hi(d.from) - 0.5 / fps)), b = d.box; // from the moment the frame was put there, wherever the playhead is now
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
  let halt = false, ring; const bell = new Promise(r => (ring = r)).then(() => []); Object.defineProperty(me, 'stop', { get: () => halt, set: v => { halt = v; if (v) ring(); } }); // Stop answers at once, even in the middle of a search for faces
  me.look = img => { let p = seen.get(img); if (!p) seen.set(img, (p = Promise.race([detect(img), bell]))); return p; }; // objects that share a picture share the search for faces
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
  for (const j of good) { weave(j, me.stop, true); if (j.endAt !== undefined) j.d.to = clamp(stampAt(j.endAt), j.d.from + F1(), j.d.to); }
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
  if (met) say.push(`${title(met.o)} got in front of ${title(met.d)} at ${when(met.t)}. They were kept apart, but check that moment.`);
  else if (ends.length && one && !todo.length) say.push(`It ends at ${when(ends[0].d.to)}, where the video changes to something else.`);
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
// Put d on another object's row, in its color. Where they'd both be on, the others make room.
function joinRow(d, row) {
  const l = proj.items.filter(o => o !== d && o.row === row), mine = onAt(d); if (!l.length || !l.every(o => mixes(o, d))) return false;
  for (const o of l) { if (sumOf(onAt(o).flatMap(([a, b]) => without(a, b, mine))) < 0.15) return false; if (placeless(o) && mine.some(([p, q]) => p > o.from + 0.02 && q < o.to - 0.02)) return false; }
  for (const o of l) { for (const [p, q] of mine) { if (q <= o.from + 0.02 || p >= o.to - 0.02) continue; if (p <= o.from + 0.02) o.from = q; else if (q >= o.to - 0.02) o.to = p; else o.gaps.push([p, q, 0, { ok: 1 }]); } o.gaps.sort((a, b) => a[0] - b[0]); tidy(o); }
  d.row = row; d.hue = l[0].hue; return true;
}
function toRow(row) { // from the timeline or the panel; row = '' for a row of its own
  if (doc.kind === 'none' || busyNow() || row === doc.row) return; commit(); const o = proj.items.find(p => p.row === row && p !== doc);
  if (!row) ownRow(doc); else if (!joinRow(doc, row)) { past.pop(); ui(); return toast(mixes(o, doc) ? `${title(o)} is on the whole time this one is, so they can’t share a row. Shorten one of them first.` : 'Those two can’t share a row.'); }
  touched(); ui(); toast(row ? `Now on the same row as ${title(o)}, in the same color.` : 'It has its own row and color now.', true);
}
function without(a, b, cuts) { let l = [[a, b]]; for (const [p, q] of cuts) l = l.flatMap(([x, y]) => (q <= x || p >= y ? [[x, y]] : [[x, p], [q, y]].filter(([m, n]) => n - m > 0.02))); return l; }
const onAt = d => without(d.from, d.to, offGaps(d)); // when it's really showing
const holesOf = d => { const over = mates(d).flatMap(onAt); return offGaps(d).flatMap(g => without(Math.max(g[0], d.from), Math.min(g[1], d.to), over).flatMap(([a, b]) => spans().map(([p, q]) => ({ d, g, a: Math.max(a, p), b: Math.min(b, q) })))).filter(h => h.b - h.a > 0.02); };
const guesses = d => (placeless(d) ? [] : d.gaps.filter(g => g[2] && !g[3]?.ok).flatMap(g => seg(Math.max(g[0], d.from), Math.min(g[1], d.to)).map(q => ({ d, g, a: q.a, b: q.b }))).filter(h => h.b - h.a > 0.02)); // on, but only a guess: there was no clear view
const spots = () => { const l = proj.items.filter(d => !placeless(d) && d.mode === 'follow'), i = Math.max(0, l.indexOf(doc)); return [...l.slice(i), ...l.slice(0, i)].flatMap(d => holesOf(d).filter(h => !h.g[3]?.ok && h.b - h.a > 0.12).sort((a, b) => a.a - b.a)); }; // the selected object's come first
function goSpot(h) {
  if (!h || phase !== 'idle') return; video.pause(); if (h.d !== doc) pick(proj.items.indexOf(h.d)); mend = null;
  const x = h.g[3]?.x !== undefined && h.g[3].t > h.a && h.g[3].t < h.b ? h.g[3].t : null; // it may have spotted it there
  seek(x ?? Math.min(h.a + 1 / fps, (h.a + h.b) / 2)); ui();
}
function nextSpot() { const l = spots(), own = l.filter(h => h.d === doc); goSpot(own.find(h => h.a > T + 0.01) || (own.length && !own.some(h => T >= h.a && T <= h.b) ? own[0] : l.find(h => !(h.d === doc && T >= h.a && T <= h.b)))); }
const thisGap = () => mend?.g && doc.gaps.find(g => g[0] === mend.g[0] && g[1] === mend.g[1]);
function keepOn(on) { const g = thisGap(); if (!g) return; commit(); g[2] = on ? 1 : 0; g[3] = { ...g[3], ok: 1 }; if (on) for (const l of [doc.pts, doc.seen]) { const p = l.find(p => p.t >= g[1] - 0.6 / fps); if (p) delete p.j; } mend = null; touched(); ui(); toast(on ? 'It stays on through this part now. Drag it if it’s not in the right place.' : 'It’s off for this part now.', true); }
function fine1() { const g = thisGap(); if (!g) return; commit(); g[3] = { ...g[3], ok: 1 }; mend = null; touched(); ui(); toast('Good. That part isn’t marked any more.', true); }
function leaveOff() { const g = thisGap(); if (!g) return; commit(); g[3] = { ...g[3], ok: 1 }; mend = null; touched(); const l = spots(); if (l.length) goSpot(l[0]); else { ui(); toast('OK. Nothing else needs a look.', true); } }
function endHere() { // the bar stops where it was lost, or starts where it was found
  const g = thisGap(); if (!g) return; commit(); if (g[1] >= doc.to - 1e-3) { doc.to = Math.max(doc.from + F1(), stampAt(g[0], 1)); } else doc.from = Math.min(doc.to - F1(), stampAt(g[1], 1)); doc.gaps = doc.gaps.filter(o => o !== g); mend = null; tidy(doc); touched(); const l = spots(); if (l.length) goSpot(l[0]); else { seek(clamp(T, doc.from, doc.to - 1 / fps)); ui(); }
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
  if (phase === 'idle' && !tool && !picking && (boxing || marked.size)) { const n = marked.size; return [n ? `${n === 1 ? 'One effect is' : n + ' effects are'} highlighted.` : 'Drag a box over the effects you want to highlight.', [...(n ? [B('Delete all highlighted', dropMarked, 1)] : []), B('Cancel', () => { marked.clear(); boxing = false; ui(); })]]; }
  if (ticked().length && phase === 'idle' && !tool && !picking && !(mend?.g && doc.kind !== 'none')) { const m = mergePlan(), n = ticks.size; return [`${n === 1 ? 'One row' : n + ' rows'} ticked. Split ${n === 1 ? 'it' : 'them'} at the line${m ? ', or merge the pieces' : ''}.`, [B('Split', () => split()), ...(m ? [B('Merge', merge)] : []), ...(n === 1 ? [B('Rename', () => { const r = ticked()[0], e = [...$('glAll').querySelectorAll('.gl,.gr')].find(q => q.dataset.row === r); if (e) rename(r, e); })] : []), B('Untick', () => { ticks.clear(); ui(); })]]; }
  { const f = phase === 'idle' && !tool && !picking && ((picked() && isClip(picked())) || (doc.kind !== 'none' && !placeless())) && hiddenBy(); if (f) return [`${clipName(homeOf(f.a))} is in front here, so this won’t show.`, [B('Bring this row to the front', () => { const r = clipOf(T).row, l = groups().filter(q => q !== r); commit(); l.splice(l.findIndex(isVideo), 0, r); proj.order = l; clearRows(); touched(); ui(); toast('That row is in front now.', true); }, 1), B('See the front', () => { pick(-1); ui(); })]]; }
  { const s = strays(), own = s && (!doc.seen.length || boxy() === false) && (!doc.pts.length || doc.mode === 'points'); if (s) return own ? [s === 'f' ? 'What it should follow is outside the picture.' : `The ${noun()} is outside the picture.`, [B('Bring it back', bringBack, 1)]] : [`The ${noun()} is outside the picture at this moment.`, []]; }
  if (isDark(T) && doc.kind === 'none' && !picked() && !sizing && !picking) return ['It’s black here. Add a clip or a photo, or put text on it.', [B('Add a clip here', () => pickMedia('clip', uOf(T) + 0.001), 1)]];
  if (doc.kind === 'none' && fader) return ['Recording the volume. Slide it up and down as it plays.', []];
  if (doc.kind === 'none' && picked()) {
    const p = picked(), m = homeOf(p.c.a), own = p.row === 's' && added(p.c), hush = hushedWhole(p), mute = B(hush ? 'Unmute it' : 'Mute it', muteClip);
    if (p.row === 'l') return ['This sound follows the video. Pick it up, or split it off, to move it on its own.', [B('Split it off', () => $('unlink').onclick(), 1), mute]];
    if (p.row === 's') return ['Drag it to any row or moment, or its ends to trim. Its edits go along.', [B('Delete it', dropClip), mute]];
    return [proj.clips.length + proj.over.length < 2 ? 'Drag its ends to trim it.' : 'Drag it to any row or moment, or its ends to trim.', [...(proj.clips.length + proj.over.length > 1 ? [B('Delete it', dropClip)] : []), ...(m.sound && !p.c.split ? [mute] : [])]];
  }
  if (doc.kind === 'none' && tuning) return [heard().length ? 'Press play, then slide the volume to record the changes.' : 'There’s no sound yet. Add music or a recording.', heard().length ? [B('Mute a part here', () => addNow('sound'), 1), B('Done', () => { tuning = false; ui(); })] : [B('Add sound', () => pickMedia('audio'), 1), B('Done', () => { tuning = false; ui(); })]];
  if (doc.kind === 'none' && sizing) return [cropPart && several() && !partHere() ? 'It’s black here. Move the line onto a part of the video.' : V().on ? 'The frame follows your object. Drag it to place it yourself.' : 'Drag the frame, its corners or its sides. Scroll or pinch to zoom.', [B('Done', () => { sizing = false; ui(); }, 1)]];
  if (writing) return [writing.say, [B('Stop', () => { writing.stop = true; })]];
  if (picking) return ['Fit the frame around it, then choose what goes on it.', [B('Cancel', () => { pick(-1); ui(); })]];
  const list = queue(), all = (go = 1) => B(list.length > 1 ? `Track all ${list.length}` : 'Track it', () => track(list.map(newJob)), go);
  if (doc.kind === 'none' && list.length) return [list.length > 1 ? `${list.length} things are placed. Track them together, or click the video to add more.` : `${title(list[0])} is placed. Track it, or click the video to add more.`, [all()]];
  if (doc.kind === 'none' && spots().length) { const l = spots(); return [`${l.length === 1 ? 'One part needs' : l.length + ' parts need'} a look, where something went out of sight.`, [B('Show me', () => goSpot(l[0]), 1)]]; }
  if (doc.kind === 'none' && proj.items.length) { const l = proj.items.flatMap(guesses).filter(h => h.b - h.a > 0.4); if (l.length) return [`${l.length === 1 ? 'One part is' : l.length + ' parts are'} a guess, where there was no clear view.`, [B('Show me', () => goSpot(l.find(h => h.a > T + 0.01) || l[0]), 1)]]; }
  if (doc.kind === 'none') return [proj.items.length ? 'Click anything in the video to put something on it.' : 'Click anything in the video to hide it, label it or follow it.', proj.items.length ? [] : [B('Hide faces', coverFaces), B('Captions', () => addNow('captions'))]];
  if (phase === 'following') return [job?.jobs?.length > 1 ? `Tracking ${job.jobs.length} things through the video…` : 'Tracking it through the video…', [B('Stop', () => { job.stop = true; })]];
  if (phase === 'recording') return ['Keep moving. Let go to pause.', []];
  if (phase === 'armed') return [T > doc.from + 0.1 && n > 1 ? `Paused. Turn, resize or restyle the ${noun()} if you like, then hold it to carry on.` : `Press and hold the ${noun()}, then move it. The video plays while you hold.`, [B('Done', () => { phase = 'idle'; ui(); }, 1)]];
  if (doc.kind === 'captions') return [doc.lines.length ? 'Fix any words in the list. Play to check the timing.' : 'Caption the speech, or type your own.', doc.lines.length || !SPEECH ? [B('Add a line here', addLine, !doc.lines.length)] : [B('Write them', writeCaptions, 1), B('Add a line', addLine)]];
  if (doc.kind === 'sound') { const t = hereOf(doc); return [t >= doc.from - 1e-3 && t <= doc.to + 1e-3 ? `${doc.how === 'mute' ? 'Silent' : 'Bleeped'} here. Drag its ends to change how long.` : 'Drag it, or its ends, along the sound.', [B('Add another', () => addNow('sound', doc.how))]]; }
  if (!lit(T, doc) && Math.abs(T - doc.to) < 0.6 / fps && doc.from < T) return ['It ends right here, just before this frame.', [B('Show its last frame', () => { seek(stampAt(doc.to - 0.6 / fps, -1)); ui(); })]];
  if (!lit(T, doc)) return [`It's off here. ${T < doc.from ? 'It starts at ' + when(doc.from) : 'It ended at ' + when(doc.to)}.`, [B('Turn on here', () => (T < doc.from ? setStart(T) : setEnd(T >= hi(T) - 2 / fps ? hi(T) : T)), 1)]];
  const it = doc.kind === 'zoom' ? 'frame' : boxy() ? 'cover' : 'frame';
  if (mend?.fix) return [mend.moved ? 'Track it from this moment on?' : `Off target? Click the right spot, or drag the ${it} there.`, [B('Track from here', trackHere, 1), ...(mend.moved ? [B('Move all of it', moveAll)] : []), B('Cancel', () => { mend = null; ui(); })]];
  if (mend) {
    const g = mend.g, a = Math.max(g[0], doc.from), b = Math.min(g[1], doc.to), tail = g[1] >= doc.to - 1e-3, lead = g[0] <= doc.from + 1e-3, info = g[3] || {}, met = info.hit && proj.items.find(d => d.id === info.hit), end = tail || lead ? [B(tail ? 'End it here' : 'Start it there', endHere)] : [];
    if (g[2]) return [info.ok ? 'Drag it if it’s off here.' : `No clear view ${when(a)} to ${when(b)}, so this part is a guess.`, [B('Track it here', trackHere, 1), B('Turn it off here', () => keepOn(false)), ...(info.ok ? [] : [B('Looks right', fine1)])]];
    if (info.stop) return [`Stopped at ${when(a)}. Carry on from there, or end it.`, [B('Keep tracking', resume, 1), ...end]];
    if (info.ok && !mend.moved && !mend.maybe && !end.length) return [`Off from ${when(a)} to ${when(b)}. Click where it should be to fill this in.`, [B('Track it here', trackHere, 1), B('Turn it back on', () => keepOn(true))]];
    const why = met ? `It ran into ${title(met)} at ${when(a)}${tail ? '' : `, until ${when(b)}`}.` : tail && !lead ? `Lost it at ${when(a)}.` : `Out of sight ${when(a)} to ${when(b)}.`;
    return [mend.moved ? 'Now track it from there.' : mend.maybe ? `${why} Is this it? Track it, or click the right spot.` : `${why} Click it if you see it.`, [B('Track it here', trackHere, 1), ...(end.length ? end : [B(cover() ? 'Keep it on' : 'Keep it showing', () => keepOn(true))]), ...(info.ok || end.length ? [] : [B('Leave it off', leaveOff)])]];
  }
  const m8 = !shown(T) && covering(T); if (m8) return [`${title(m8)} takes over here.`, [B('Go to ' + title(m8), () => { pick(proj.items.indexOf(m8)); ui(); })]];
  if (!shown(T)) return [doc.invert ? 'What it follows is out of sight here, so everything is hidden.' : `It’s off here because what it tracks is out of sight.`, []];
  if (doc.mode === 'follow') {
    const stay = B('Keep it still', () => { commit(); doc.still = true; if (label(doc)) doc.aim = false; touched(); pick(-1); ui(); }), again = go => B(boxy() ? 'Track another' : 'Add another', () => choose(doc.invert ? 'focus' : doc.kind), go);
    if (doc.still && isDark(doc.from)) return [`This ${noun()} is on the black. Drag it anywhere.`, []];
    if (doc.still && !doc.seen.length) return [`This ${noun()} stays still. Drag it anywhere.`, [B('Make it track something', () => { commit(); doc.still = false; doc.at = T; touched(); ui(); })]];
    if (aiming()) return [`What should the ${noun()} follow? Click it in the video.`, [stay]];
    if (!doc.seen.length) return [list.length > 1 ? `Track all ${list.length} together, or place more.` : boxy() ? `Drag to adjust it, then track it${doc.to < hi(doc.from) - 0.05 ? ' to ' + when(doc.to) : ''}. You can place more first.` : `Fit the frame around what the ${noun()} follows, then track it.`, [all(), list.length > 1 ? B('Just this one', trackThis) : stay]];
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
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').hidden = true), act ? 9000 : 6000); dodge(); }

/* ---------- Timeline ---------- */
const ICON = { play: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M5 2.500v15L17.500 10z"/></svg>', pause: '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor"><path d="M4 3h4.500v14H4zM11.500 3H16v14h-4.500z"/></svg>' };
let lastClock = '', Z = 1, clipSel = null; // Z = how far the timeline is zoomed in. clipSel = the selected piece: {row, id}, where row is v for video, l for sound that follows it, s for sound of its own
let roomy = 0; // extra time at the end while something is dragged out there
const span = () => total() + roomy, inner = () => $('tlin').clientWidth || 1, S = () => inner() / span(); // pixels for one second
const pc = t => uOf(t) / span() * 100 + '%', wide = s => s / span() * 100 + '%';
const picked = () => { if (!clipSel) return null; const l = listOf(clipSel.row), i = l.findIndex(c => c.id === clipSel.id); return i < 0 ? null : { row: clipSel.row, i, c: l[i], n: clipSel.row === 's' ? onRow(l[i].row).length : clipSel.row === 'o' ? listV(l[i].row).length : l.length }; };
function showTime() {
  const c = when(T);
  if (Z > 1.7) lastClock = '';
  if (c !== lastClock) { lastClock = c; $('now').textContent = Z > 1.7 ? fine(uOf(T)) : c; $('clock').innerHTML = c + ' <span>/ ' + clock(total() + 1e-3) + '</span>'; }
  const h = $('head'), u = uOf(T); h.style.left = pc(T); h.setAttribute('aria-valuenow', u.toFixed(1)); h.setAttribute('aria-valuemax', total().toFixed(1)); h.setAttribute('aria-valuetext', c);
  if (Z > 1 && (!video.paused || phase === 'following') && !scrub) { const v = $('tl'), x = u * S(); if (x < v.scrollLeft || x > v.scrollLeft + v.clientWidth - 70) v.scrollLeft = x - 60; } // turn the page to keep up
  flag();
  if (video.paused && phase !== 'following') { coach(); if (doc.mode === 'points') marks(); }
  for (const q of $('tl').querySelectorAll('.on .gap')) q.classList.toggle('now', T >= +q.dataset.a && T <= +q.dataset.b);
}
function marks() {
  const el = $('tl').querySelector('.marks'); if (!el) return;
  const p = doc.pts, i = near(), bar = (tag, a, b, cls) => seg(a, b).map(s => `<${tag} class="${cls || ''}" style="left:${wide(s.u)};width:${wide(s.b - s.a)}"></${tag}>`).join('');
  if (doc.kind === 'captions') { el.innerHTML = doc.lines.map((l, i) => bar('s', l.a, Math.max(l.a + 0.05, l.b), i === lineSel ? 'on' : '')).join(''); return; }
  if (doc.dense) el.innerHTML = p.length > 1 ? bar('u', Math.max(p[0].t, doc.from), Math.min(p[p.length - 1].t + 1 / fps, doc.to)) : '';
  else el.innerHTML = p.map((q, j) => (clipAt(q.t) < 0 ? '' : `<i class="${j === i ? 'on' : ''}" style="left:${pc(q.t)}"></i>`)).join('');
}
const uAtX = x => { const r = $('tlin').getBoundingClientRect(); return Math.min(total(), clamp((x - r.left) / r.width, 0, 1) * span()); };
const timeAt = e => tOf(uAtX(e.clientX));
function timeFor(e) { // the same, but always on the clip the selected effect is on
  const u = uAtX(e.clientX); if (isDark(doc.from) && !placeless()) return DARK + u; const l = vclips().filter(c => homeOf(c.a) === homeOf(doc.from)); if (!l.length || doc.kind === 'captions') return tOf(u); const far = c => Math.max(0, c.u - u, u - (c.u + c.b - c.a)), c = l.sort((a, b) => far(a) - far(b))[0]; return clamp(c.a + u - c.u, c.a, c.b);
}
/* ---------- Frames, scenes and snapping ----------
   Every edge on the timeline sits exactly between two frames: a start is the first frame that's in, an end is the first frame that's out.
   Each file's stamps say when its frames start. scenes = the frames where the picture cuts to something else. */
let scenes = [], snapFree = false; // snapFree = Alt is held, so nothing pulls
function stampAt(t, how = 0) { // the frame boundary nearest to t. how: 1 = at or after it, -1 = at or before
  const m = homeOf(t), off = m.off, len = m.len, l = files.get(m.id)?.stamps, r = m.fps, last = () => (l?.length ? l[l.length - 1] : Math.max(0, len - 1 / r)); t -= off;
  if (t >= len - 0.4 / r) return off + (how < 0 && t < len ? last() : len); if (t <= 0) return off;
  if (!l?.length) { const f = t * r; return off + clamp((how > 0 ? Math.ceil(f - 0.02) : how < 0 ? Math.floor(f + 0.02) : Math.round(f)) / r, 0, len); }
  let a = 0, b = l.length; while (b - a > 1) { const k = (a + b) >> 1; l[k] <= t + 1e-4 ? (a = k) : (b = k); } // l[a] is the frame showing at t
  const x = a ? l[a] : 0, y = b < l.length ? l[b] : len; return off + (how < 0 || Math.abs(x - t) < 1e-4 ? x : how > 0 ? y : t - x <= y - t ? x : y);
}
const F1 = () => 1 / fps;
// Reads the frame times, then looks for scene changes while nothing else is going on.
async function study(id, M) {
  if (M.kind !== 'video') return;
  try {
    const m = await reader(M), out = []; let n = 0; for await (const p of new m.MB.EncodedPacketSink(m.track).packets(undefined, undefined, { metadataOnly: true })) { if (id !== loadId) return; if (p.timestamp > -1e-4) out.push(Math.max(0, p.timestamp)); if (++n % 3000 === 0) await breathe(); }
    files.get(M.id).stamps = out.sort((a, b) => a - b); if (M.len > 1200 || !(await m.track.canDecode())) return;
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = 72; c.height = 48; let eye = null, last = -9, was = null; n = 0;
    for await (const s of new m.MB.VideoSampleSink(m.track).samples()) {
      s.draw(g, 0, 0, 72, 48); const t = s.timestamp + M.off; s.close(); if (id !== loadId) return; const img = g.getImageData(0, 0, 72, 48);
      if (!eye) eye = new Tracker(img, { x: 36, y: 24, w: 10, h: 10 }); else if (eye.isCut(img) && slid(was, img) < 0.65) { if (t - last > 0.25) { scenes.push(t); scenes.sort((a, b) => a - b); sceneMarks(); } last = t; } // several in a row is a fast camera move
      was = img;
      if (++n % 12 === 0) { await breathe(); while ((phase !== 'idle' || !video.paused || writing || conv) && id === loadId) await new Promise(r => setTimeout(r, 300)); }
    }
    if (doc.kind !== 'none') ui();
  } catch (e) { console.warn('No scene marks:', e); }
}
function slid(p, q) { // how well one small picture lines up with the next when it's slid around: high when it's only the camera swinging
  const W = 72, H = 48, a = p.data, b = q.data; let best = -1;
  for (let dy = -16; dy <= 16; dy += 2) for (let dx = -30; dx <= 30; dx += 2) {
    let n = 0, r = 0; const m = [0, 0, 0, 0, 0, 0], v = [0, 0, 0]; for (let y = Math.max(0, dy); y < Math.min(H, H + dy); y += 2) for (let x = Math.max(0, dx); x < Math.min(W, W + dx); x += 2) { const i = (y * W + x) * 4, j = ((y - dy) * W + x - dx) * 4; n++; for (let c = 0; c < 3; c++) { m[c] += a[j + c]; m[c + 3] += b[i + c]; } }
    const ma = (m[0] + m[1] + m[2]) / n / 3, mb = (m[3] + m[4] + m[5]) / n / 3; for (let y = Math.max(0, dy); y < Math.min(H, H + dy); y += 2) for (let x = Math.max(0, dx); x < Math.min(W, W + dx); x += 2) { const i = (y * W + x) * 4, j = ((y - dy) * W + x - dx) * 4; for (let c = 0; c < 3; c++) { const e = a[j + c] - ma, f = b[i + c] - mb; v[0] += e * e; v[1] += f * f; v[2] += e * f; } }
    r = v[2] / (Math.sqrt(v[0] * v[1]) + 1e-6); if (r > best) best = r;
  }
  return best;
}
function sceneMarks() { const l = scenes.filter(t => clipAt(t) >= 0 && uOf(t) > 0.02), key = l.map(pc).join(); if ($('scenes').dataset.k === key) return; $('scenes').dataset.k = key; $('scenes').innerHTML = l.map(t => `<i data-t="${t}" style="left:${pc(t)}" data-tip="Scene change. Click to go there."></i>`).join(''); }
// Edges jump to what's near: the line, scene changes, and the ends of everything else. Then to the exact frame.
let stuck = null;
function snapTo(t, also = 0, skip = doc) { // also = the length of what's moving, so either end can catch
  let best = null; if (!snapFree) {
    const near = 11 / S(), c = [press?.T ?? T, ...scenes]; for (const k of vclips()) c.push(k.a, k.b); for (const o of proj.items) if (o !== skip && !(o.kind === 'captions')) { c.push(o.from, o.to); for (const g of o.gaps || []) if (!g[2]) c.push(stampAt(g[0], 1), stampAt(g[1], 1)); }
    for (const v of c) for (const w of also ? [v, v - also] : [v]) { const d = Math.abs(w - t) * (stuck !== null && Math.abs(v - stuck) < 1e-3 ? 0.6 : 1); if (d < near && (!best || d < best.d)) best = { d, w, v }; } // it holds on a little to what it caught
  }
  if (best && best.v !== stuck) navigator.vibrate?.(8); stuck = best ? best.v : null; snapLine(best ? uOf(best.v) : null); return best ? best.w : stampAt(t);
}
function snapLine(u) { const l = $('snapline'); l.hidden = u === null; if (u !== null) l.style.left = u / span() * 100 + '%'; $('tl').classList.toggle('snapped', u !== null); }

/* ---------- Ticking rows, splitting and merging ----------
   ticks holds the rows that are ticked on the left: 'v' for the video, 'l' for the sound that follows it, or the row of a sound or an effect. */
const ticks = new Set();
const rowItems = row => proj.items.filter(d => d.kind !== 'sound' && d.row === row), mutesOf = () => proj.items.filter(d => d.kind === 'sound');
const ticked = () => { const ok = new Set([...videoRows(), ...audioRows().map(r => r[0]), ...rowsOf().map(r => r[0])]); for (const k of ticks) if (!ok.has(k)) ticks.delete(k); return [...ticks]; };
function tick1(row) { ticks.has(row) ? ticks.delete(row) : ticks.add(row); ui(); }
const scope1 = () => (ticked().length ? 'rows' : doc.kind !== 'none' || (picked() && !isClip(picked())) ? 'one' : 'all'); // a click on the film moves the line and picks that clip, so there it's still everything, with 'this' beside it
function split(want) { // everything under the line, or just what's ticked or selected
  if (!ready || busyNow() || writing) return; const how = want || scope1(), rows = how === 'rows' ? ticked() : null, e = 0.6 / fps, t = stampAt(T), u = uOf(t), before = snap(); let n = 0, now = null, freed = false;
  if (how === 'one' && doc.kind === 'captions') return splitLine();
  const at = c => stampAt(c.a + u - c.u), under = c => u > c.u + e && u < c.u + c.b - c.a - e;
  const video1 = ok => { for (const c of vclips().filter(c => ok(c) && under(c))) { const o = c.c, t1 = at(c); if (t1 < o.a + e || t1 > o.b - e) continue; const k = { ...o, id: newId(), a: t1, ...(o.view ? { view: structuredClone(o.view) } : {}) }; delete k.gap; if (c.row !== 'v') k.u = o.u + t1 - o.a; o.b = t1; if (c.row === 'v') proj.clips.splice(proj.clips.indexOf(o) + 1, 0, k); else proj.over.push(k); n++; now = { row: c.row === 'v' ? 'v' : 'o', id: k.id }; } };
  const sound1 = row => { const l = proj.sounds, i = l.findIndex(c => c.row === row && u > c.u + e && u < c.u + c.b - c.a - e), c = l[i]; if (!c) return; const k = { ...c, id: newId(), a: c.a + u - c.u, u }; c.b = k.a; l.splice(i + 1, 0, k); n++; now = { row: 's', id: k.id }; };
  const free1 = row => { const c = linked().find(c => c.row === row && under(c)); if (!c) return; const r = splitSound([c.id]); if (r) { freed = true; sound1(r); } }; // a clip's own sound can only be cut on its own once it has a row
  const item1 = d => { const t1 = d.kind === 'sound' ? hereOf(d) : stampAt(hereOf(d)); if (d.kind === 'captions' || t1 < d.from + e || t1 > d.to - e) return; const k = JSON.parse(JSON.stringify(d)); k.id = newId(); k.n = nextNo(k); k.from = t1; d.to = t1; proj.items.splice(proj.items.indexOf(d) + 1, 0, k); tidy(k); tidy(d); smoothed.delete(d); n++; now = k; };
  const p = picked(), A = audioRows().map(r => r[0]);
  if (how === 'one') { if (p) isClip(p) ? video1(c => c.id === p.c.id) : p.row === 's' ? sound1(p.c.row) : free1(p.c.row); else item1(doc); }
  else {
    video1(c => !rows || rows.includes(c.row)); if (rows) for (const r of rows) if (isL(r) && !rows.includes(filmOf(r))) free1(r);
    for (const row of A) if (!rows || rows.includes(row)) sound1(row); // mutes and volume changes stay on the sound, on both sides of the cut
    for (const [row] of rowsOf()) if (!rows || rows.includes(row)) for (const d of rowItems(row)) item1(d);
  }
  if (!n) { restore(before); ui(); return toast('There’s nothing to split at the line. Move it inside ' + (how === 'one' ? 'that piece' : how === 'rows' ? 'a ticked row' : 'the video') + ' first.'); }
  past.push(before); if (past.length > 60) past.shift(); future = []; lastKey = ''; video.pause();
  if (how === 'one') { if (now.row !== undefined && now.kind === undefined) { pick(-1); clipSel = now; } else pick(proj.items.indexOf(now)); } else pick(-1);
  touched(); ui(); cutFlash(u); toast(freed ? 'The sound is split at the line, and has its own row now.' : how === 'one' ? 'Split in two at the line.' : `Split ${n === 1 ? 'one thing' : n + ' things'} at the line.`, true);
}
function splitLine() { // a line of captions, between two words
  const i = doc.lines.findIndex(l => T > l.a + 0.05 && T < l.b - 0.05), l = doc.lines[i], w = l?.s.trim().split(/\s+/) || []; if (w.length < 2) return toast('Move the line inside a caption with at least two words.');
  commit(); const k = clamp(Math.round(w.length * (T - l.a) / (l.b - l.a)), 1, w.length - 1); doc.lines.splice(i + 1, 0, { a: T, b: l.b, s: w.slice(k).join(' ') }); l.b = T; l.s = w.slice(0, k).join(' '); touched(); ui(); toast('Split that caption in two.', true);
}
function cutFlash(u) { const f = $('snipline'); f.style.left = u / span() * 100 + '%'; stir(f, [{ opacity: 1, scale: '1 .2' }, { opacity: 1, scale: '1 1', offset: 0.35 }, { opacity: 0, scale: '1 1' }], 520); }
/* Merging puts two neighbours on the same row back into one, with or without a space between them. */
const sort1 = d => (cover(d) ? 'cover' + d.invert : d.kind), nameOf = d => (d.kind === 'text' ? 'text' : d.kind === 'image' ? 'a picture' : d.kind === 'zoom' ? 'a zoom' : d.invert ? 'a focus' : 'a cover');
const samePath = (a, b) => a.pts.length > 1 && a.pts.length === b.pts.length && [0, a.pts.length >> 1, a.pts.length - 1].every(i => ['t', 'x', 'y', 's'].every(k => Math.abs(a.pts[i][k] - b.pts[i][k]) < 1e-6));
function fuse(A, B) { // B comes after A. Returns why it can't be done, or nothing
  if (A.kind === 'sound') { if (A.how !== B.how) return 'One is silent and the other is bleeped, so they can’t be one.'; A.to = Math.max(A.to, B.to); return; }
  if (sort1(A) !== sort1(B)) return `That’s ${nameOf(A)} and ${nameOf(B)}. Only two of the same kind can become one.`;
  if (A.kind === 'text' && A.text !== B.text) return 'They say different things. Make the text the same first.'; if (A.kind === 'image' && A.pic !== B.pic) return 'They’re different pictures, so they can’t be one.';
  if (untracked(A) !== untracked(B)) return 'One of them isn’t tracked yet. Track it first, then merge.';
  stow(A); stow(B); const at = B.from, end = A.to, hole = at - end > 0.6 / fps, like = (p, q) => JSON.stringify(p) === JSON.stringify(q), still = !A.pts.length && !B.pts.length;
  if (samePath(A, B)) A.gaps = [...A.gaps.filter(g => g[0] < at).map(g => [g[0], Math.min(g[1], at), ...g.slice(2)]), ...B.gaps.filter(g => g[1] > at).map(g => [Math.max(g[0], at), ...g.slice(1)])].reduce((l, g) => { const p = l[l.length - 1]; if (p && Math.abs(p[1] - g[0]) < 1e-6 && p[2] === g[2]) p[1] = g[1]; else l.push(g); return l; }, []);
  else if (still && untracked(A) && (Math.hypot(A.box.x - B.box.x, A.box.y - B.box.y) > 0.01)) return 'They’re in different places and not tracked yet. Track them first, then merge.';
  else if (!still || Math.hypot(A.x - B.x, A.y - B.y) > 0.002) { // two different paths, one after the other
    const all = (d, key) => { const p = d[key], one = { x: d.x, y: d.y, s: 1 }; if (!p.length) return key === 'seen' ? [] : [{ t: d.from, ...one }, { t: Math.max(d.from, d.to - 1 / fps), ...one }]; if (d.dense || key === 'seen') return p; const out = []; for (let t = p[0].t; t < p[p.length - 1].t; t += 1 / fps) out.push({ t, ...between(p, t, true) }); out.push({ ...p[p.length - 1] }); return out; };
    const weld = key => {
      const a = all(A, key), b = all(B, key).map(q => ({ ...q })); if (!a.length || !b.length) return []; const l = a.filter(q => q.t < end - 1e-4), r = b.filter(q => q.t > at - 1e-4); const e1 = between(a, end - 1 / fps), e2 = between(b, at);
      if (!l.length || l[l.length - 1].t < end - 1.6 / fps) l.push({ x: e1.x, y: e1.y, s: e1.s, t: Math.max(end - 1 / fps, (l[l.length - 1]?.t ?? A.from) + 1e-3) }); if (!r.length || r[0].t > at + 0.6 / fps) r.unshift({ x: e2.x, y: e2.y, s: e2.s, t: at });
      if (key === 'seen') for (const q of r) q.s *= B.box.w / A.box.w; if (!hole && Math.hypot(r[0].x - l[l.length - 1].x, r[0].y - l[l.length - 1].y) > A.box.w * 0.35) r[0].j = 1; else delete r[0].j; return [...l, ...r];
    };
    const pts = weld('pts'), seen = A.mode === 'follow' && B.mode === 'follow' ? weld('seen') : []; A.gaps = [...A.gaps.filter(g => g[0] < end).map(g => [g[0], Math.min(g[1], end), ...g.slice(2)]), ...(hole ? [[end, at, 1]] : []), ...B.gaps.filter(g => g[1] > at).map(g => [Math.max(g[0], at), ...g.slice(1)])];
    A.pts = pts; A.seen = seen; A.dense = true; if (!seen.length) A.mode = 'drag'; A.still = false; A.aim = A.aim || B.aim;
  }
  const list = d => (d.parts ? d.parts.map(p => ({ ...p, v: { ...p.v } })) : [{ t: 0, v: readLook(d) }]), la = list(A).filter(p => p.t < at), lb = list(B), k = lb.reduce((m, p, i) => (i && p.t <= at + 1e-4 ? i : m), 0), next = [...la]; // the look can change where they meet
  if (!like(la[la.length - 1].v, lb[k].v)) next.push({ t: at, v: lb[k].v, cut: true }); next.push(...lb.slice(k + 1)); if (next.length > 1) { A.parts = next; A.part = 0; wear(A, next[0].v); } else { delete A.parts; delete A.part; }
  A.to = B.to; A.leave = B.leave; smoothed.delete(A); camPaths.delete(A);
}
function fuseClip(l, i, row) { // l = pieces in the order they play. The second one is taken out of l
  const c = l[i], n = l[i + 1], cut = n.a - c.b, e = 1.2 / fps; if (homeOf(c.a) !== homeOf(n.a)) return { no: `Those are two different ${row === 's' ? 'sounds' : 'clips'}, so they can’t be one.` };
  if (row !== 's' && !!c.split !== !!n.split) return { no: 'One of them has its sound on a row of its own. Put the sound back first, then merge.' };
  if (row !== 'v') { const space = n.u - (c.u + c.b - c.a); if (cut > -e && Math.abs(cut - space) < e * 1.5) { c.b = n.b; l.splice(i + 1, 1); return { back: Math.max(0, cut), out: n }; } return { no: 'These pieces come from different moments, so they can’t be one. They already play one after the other.' }; }
  if (cut > -e && !l.some(o => o !== c && o !== n && o.a < n.a - e && o.b > c.b + e)) { c.b = n.b; l.splice(i + 1, 1); return { back: cut > e ? cut : 0 }; }
  return { no: 'These pieces come from different moments of the video, so they can’t be one. They already play one after the other.' };
}
const onRow = row => proj.sounds.filter(s => s.row === row).sort((a, b) => a.u - b.u);
function mergePlan() { // what Merge would do: pairs of neighbours, or null
  const by = l => l.slice().sort((a, b) => a.from - b.from), rows = ticked();
  if (rows.length) { const out = []; for (const r of rows) if (isVideo(r) ? listV(r).length > 1 : isAudio(r) ? onRow(r).length > 1 : rowItems(r).length > 1) out.push({ row: r }); return out.length ? { rows: out } : null; }
  const p = picked(); if (p?.row === 'l') return null; if (p) { const l = p.row === 'v' ? proj.clips : p.row === 'o' ? listV(p.c.row) : onRow(p.c.row), i = l.indexOf(p.c), at = p.row === 'v' ? uAt(i) : p.c.u; return l.length > 1 ? { clip: p, i: i === 0 ? 0 : i === l.length - 1 ? i - 1 : uOf(T) - at < (p.c.b - p.c.a) / 2 ? i - 1 : i } : null; }
  if (doc.kind === 'none' || doc.kind === 'captions') return null; const l = by(doc.kind === 'sound' ? mutesOf().filter(d => homeOf(d.from) === homeOf(doc.from)) : rowItems(doc.row)), i = l.indexOf(doc), t = hereOf(doc); if (l.length < 2) return null;
  const a = l[i - 1], b = l[i + 1]; return !a ? { A: doc, B: b } : !b ? { A: a, B: doc } : Math.abs(t - doc.from) < Math.abs(t - doc.to) ? { A: a, B: doc } : { A: doc, B: b };
}
function merge() {
  const m = mergePlan(); if (!m || busyNow() || writing) return toast('Select a piece that has another one next to it on the same row, then merge.'); const before = snap(); let done = 0, why = '', back = 0, keep = null; video.pause();
  const gone = new Set(), pair = (A, B) => { const no = fuse(A, B); if (no) { why = no; return false; } gone.add(B); done++; keep = A; return true; }, clips = (l, row, only) => { for (let i = only ?? 0; i < l.length - 1 && (only === undefined || i === only);) { const r = fuseClip(l, i, row); if (r.no) { why = r.no; i++; } else { if (r.out) { const l = row === 'o' ? proj.over : proj.sounds; l.splice(l.indexOf(r.out), 1); } done++; back += r.back; keep = { row, id: l[i].id }; if (only !== undefined) break; } } };
  if (m.rows) for (const { row } of m.rows) { if (isVideo(row)) clips(listV(row), row === 'v' ? 'v' : 'o'); else if (isAudio(row)) clips(onRow(row), 's'); else { const l = rowItems(row).sort((a, b) => a.from - b.from); let A = l[0]; for (const B of l.slice(1)) if (!pair(A, B)) A = B; } }
  else if (m.clip) clips(m.clip.row === 's' ? onRow(m.clip.c.row) : m.clip.row === 'o' ? listV(m.clip.c.row) : proj.clips, m.clip.row, m.i); else pair(m.A, m.B);
  proj.items = proj.items.filter(d => !gone.has(d)); if (!done) { restore(before); ui(); return toast(why); }
  past.push(before); if (past.length > 60) past.shift(); future = []; lastKey = ''; const i = m.rows ? -1 : proj.items.indexOf(keep); pick(i); if (!m.rows && i < 0) clipSel = keep; for (const d of proj.items) tidy(d); touched(); ui();
  toast((back > 0.02 ? `Merged. The ${clock(back)} that was cut out is back.` : done > 1 ? (m.rows?.length > 1 ? 'Merged the pieces on those rows.' : `Merged ${done + 1} pieces into one.`) : 'Merged into one.') + (why && done ? ' ' + why : ''), true);
}
$('scenes').addEventListener('pointerdown', e => { const t = e.target.dataset.t; if (t === undefined || busyNow()) return; e.stopPropagation(); video.pause(); seek(+t); ui(); });
$('fitScene').onclick = () => { if (doc.kind === 'none' || busyNow()) return; commit(); const l = scenes.filter(t => homeOf(t) === homeOf(T)), a = [lo(T), ...l].findLast(t => t <= T + 0.5 / fps) ?? lo(T), b = l.find(t => t > T + 0.5 / fps) ?? hi(T); doc.from = stampAt(a); doc.to = stampAt(b); tidy(doc); touched(); ui(); toast('It covers just this scene now, to the frame.', true); catchUp(); };

/* Zooming in and out */
function setZoom(z, x) { // x = the spot on screen that stays put
  const v = $('tl'), r = v.getBoundingClientRect(), max = Math.max(1, Math.min(400, fps * 26 * total() / Math.max(1, v.clientWidth - 28))); z = clamp(z, 1, max); if (Math.abs(z - 1) < 0.04) z = 1;
  x ??= clamp(r.left + 14 + uOf(T) * S() - v.scrollLeft, r.left, r.right); const u = uAtX(x); Z = z; $('tlin').style.setProperty('--z', Z); v.scrollLeft = 14 + u * S() - (x - r.left);
  $('zOut').disabled = Z <= 1; $('zIn').disabled = Z >= max - 1e-6; v.classList.toggle('zoomed', Z > 1); lastClock = ''; showTime(); film(); lanes();
}
function sameScale(f) { // f changes how long the timeline is. A second stays as wide as it was
  const v = $('tl'), s = S(), x = v.scrollLeft; f(); Z = Math.max(1, s * span() / Math.max(1, v.clientWidth - 28)); $('tlin').style.setProperty('--z', Z); v.scrollLeft = x; $('zOut').disabled = Z <= 1; v.classList.toggle('zoomed', Z > 1); lastClock = ''; showTime(); film(); lanes();
}
$('zIn').onclick = () => setZoom(Z * 1.8); $('zOut').onclick = () => setZoom(Z / 1.8); $('zSay').onclick = () => setZoom(Z > 1.05 ? 1 : 3);
$('tl').addEventListener('wheel', e => {
  if (!ready) return; if (e.ctrlKey || e.metaKey) { e.preventDefault(); return setZoom(Z * Math.exp(-e.deltaY * (e.deltaMode ? 0.06 : 0.004)), e.clientX); }
  if (Z > 1 && !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && !($('lanes').contains(e.target) && $('lanes').scrollHeight > $('lanes').clientHeight + 2)) { e.preventDefault(); $('tl').scrollLeft += e.deltaY; }
}, { passive: false });
$('tl').addEventListener('scroll', () => { $('addrow').style.translate = $('tl').scrollLeft + 'px 0'; film(); flag(); if (Z > 1) lanes(); }, { passive: true });
const fingers = new Map(); let pinch = null; // two fingers zoom
$('tl').addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; fingers.set(e.pointerId, e.clientX); if (fingers.size === 2 && !press?.moved) { const [a, b] = [...fingers.values()]; pinch = { d: Math.max(20, Math.abs(a - b)), z: Z }; scrub = press = null; document.body.classList.remove('held'); } }, true);
$('tl').addEventListener('pointermove', e => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, e.clientX); if (pinch && fingers.size === 2) { const [a, b] = [...fingers.values()]; setZoom(pinch.z * Math.max(20, Math.abs(a - b)) / pinch.d, (a + b) / 2); } }, true);
for (const n of ['pointerup', 'pointercancel']) $('tl').addEventListener(n, e => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; }, true);

let tapped = { k: '', at: 0 }, scrub = null, grab = 0, moveTo = 0, press = null;
// Which row a pulled bar would land on.
function aimRow(y) {
  const rows = [...($('lanes').querySelector('.lane.on')?.closest('.fx') || $('lanes')).querySelectorAll('.track')], own = rows.find(r => r.dataset.row === doc.row), over = rows.find(r => { const b = r.getBoundingClientRect(); return y >= b.top - 2 && y < b.bottom + 2; }), o = over && over !== own && proj.items.find(d => d.row === over.dataset.row), ok = o && mixes(o, doc), part = press.pullPart >= 0;
  for (const r of rows) r.classList.toggle('into', !!ok && r === over);
  const drop = ok ? over.dataset.row : part || (over !== own && mates(doc).length) ? '' : null; if (press.drop === drop && press.told) return; press.drop = drop; press.told = true;
  toast(ok ? `Let go to put ${part ? 'this part' : 'it'} on the same row as ${title(o)}.` : part ? 'Let go to give this part its own bar.' : drop === '' ? 'Let go to give it its own row.' : 'Drop it on another row to join them.');
}
const slide = { e: null }, busyNow = () => phase === 'following' || phase === 'recording';
$('tl').addEventListener('pointerdown', e => {
  if (!ready || e.button || scrub || pinch || busyNow() || writing || e.target.closest('.lbin,#flag button,#scenes i,[data-plus],[data-hole],#addrow')) return; const wide1 = e.shiftKey || e.ctrlKey || e.metaKey; if ((boxing || wide1) && e.target.closest('#lanes')) { e.preventDefault(); if (document.activeElement?.matches('button,input')) document.activeElement.blur(); video.pause(); $('tl').setPointerCapture(e.pointerId); if (!wide1) marked.clear(); if (doc.kind !== 'none' || clipSel) { pick(-1); ui(); } scrub = 'box'; press = { x: e.clientX, y: e.clientY, T, moved: false, scroll: $('lanes').scrollTop, kept: [...marked], hit1: e.target.closest('.lane') }; return; } if (marked.size) { marked.clear(); showMarks(); } { const v = e.target.closest('[data-vol]'); if (v) { const a = listed(v); if (a) { e.preventDefault(); return selectClip(...a); } } }
  if (e.target === $('tl') && e.offsetY > $('tl').clientHeight) return; // the scroll bar
  const g = e.target.closest('.grip'), cg = e.target.closest('.cutgrip'), l = e.target.closest('.lane'), pt = e.target.closest('.on .pt'), bar = e.target.closest('.span,.nm,.kept'), empty = e.target.closest('#lanes') && !e.target.closest('.lane,.clip,.gap'); let cl = e.target.closest('.clip'); video.pause();
  let press0 = null; const under = !cl && e.target.id === 'head' && document.elementsFromPoint(e.clientX, e.clientY).find(q => q.classList?.contains('clip')); if (under && under.classList.contains('on')) cl = under; else if (under) press0 = under; // the playhead stands where the piece was clicked: picking the piece up comes first
  if (document.activeElement?.matches('button,input[type=range],select')) document.activeElement.blur(); // so Delete and the other keys act on what's picked here
  $('tl').setPointerCapture(e.pointerId); grab = 0; press = { x: e.clientX, y: e.clientY, T, u: uOf(T), moved: false, S: S(), scroll: $('lanes').scrollTop, kept: [] };
  if (empty && !cl && !under) { if (phase === 'armed') phase = 'idle'; scrub = 'box'; e.preventDefault(); return; } // from an empty spot, a box can be drawn around effects
  if (phase === 'armed') phase = 'idle';
  const hole = e.target.closest('.gap:not(.kept)'); if (hole) { if (+l.dataset.i !== proj.sel) pick(+l.dataset.i); const a = +hole.dataset.a, b = +hole.dataset.b; scrub = 'time'; seek(clamp(timeAt(e), Math.min(a + 1 / fps, (a + b) / 2), Math.max(b - 1 / fps, (a + b) / 2))); ui(); return e.preventDefault(); } // straight to where it was lost
  let side1 = null; if (l && bar && +l.dataset.i !== proj.sel) { const d = proj.items[+l.dataset.i], q = d.kind === 'sound' ? segS(d.from, d.to) : seg(d.from, d.to), r = $('tlin').getBoundingClientRect(), x0 = r.left + (d.kind === 'sound' ? Math.min(...q.map(k => k.u)) : uOf(d.from)) * S(), last = q.reduce((a, b) => (b.b > a.b ? b : a)), x1 = r.left + (last.u + last.b - last.a) * S(); if (x1 - x0 > 34) side1 = Math.abs(e.clientX - x0) < 8 ? 'from' : Math.abs(e.clientX - x1) < 8 ? 'to' : null; pick(+l.dataset.i); ui(); press.chosen = true; }
  if (cg) { const c = cg.closest('.clip'), row = c.dataset.row, list = listOf(row), i = +c.dataset.i; scrub = 'cut'; press.cut = { row, i, e: cg.dataset.e, c: list[i], v: { ...list[i] } }; if (cg.isConnected) cg.focus({ preventScroll: true }); }
  else if (g) { scrub = g.dataset.e; if (g.isConnected) g.focus({ preventScroll: true }); }
  else if (side1) { scrub = side1; press.fresh = true; }
  else if (pt) { scrub = 'part'; press.part = +pt.dataset.p; pt.focus({ preventScroll: true }); }
  else if (l && bar) { scrub = 'bar'; press.from = doc.from; press.len = doc.to - doc.from; } // slide the whole bar, unless it already fills the video
  else if (!cl && e.target.closest('#head,#now')) { scrub = 'time'; grab = $('tlin').getBoundingClientRect().left + uOf(T) * S() - e.clientX; document.body.classList.add('held'); if (press0) press.hit = { row: press0.dataset.row, i: +press0.dataset.i }; } // keep hold of the exact spot that was grabbed
  else {
    const p = picked(); if (cl) press.hit = { row: cl.dataset.row, i: +cl.dataset.i };
    if (cl && p && p.row === cl.dataset.row && p.i === +cl.dataset.i && canLift(press.hit)) scrub = 'clip'; // the selected piece can be picked up and moved
    else { scrub = 'time'; goTo(e); }
    if (cl && canLift(press.hit)) press.hold = setTimeout(() => { if (press && !press.moved && (scrub === 'time' || scrub === 'clip')) lift(slide.e || e); }, 260); slide.e = null;
  }
  e.preventDefault();
});
function goTo(e) {
  let t = timeAt({ clientX: e.clientX + grab }); const px = 1 / S();
  if (!doc.dense) { const p = doc.pts.find(p => Math.abs(p.t - t) < 7 * px); if (p) t = p.t + 0.0005; } // snap to set points
  if (!snapFree) { const near = 6 * px, c = [...scenes, ...plan().slice(1).map(k => k.a)]; for (const d of proj.items) if (!placeless(d)) c.push(d.from, d.to); for (const p of proj.sounds) for (const u of [p.u, p.u + p.b - p.a]) if (u > 0.01 && u < total() - 0.01) c.push(tOf(u)); let best = null; for (const v of c) if (v > 0.01 && v < dur - 0.01 && Math.abs(v - t) < near && (best === null || Math.abs(v - t) < Math.abs(best - t))) best = v; if (best !== null) t = best; snapLine(press?.moved && best !== null ? uOf(best) : null); } // and to scene changes and the ends of things
  if (doc.parts) { const near = 5 * px, p = doc.parts.slice(1).find(p => Math.abs(p.t - t) < near); if (p) t = p.t; } // and to where a part starts
  if (uAtX(e.clientX + grab) >= total() - 1e-3) { const l = plan(), c = l[l.length - 1]; t = Math.max(c.a, c.b - 0.5 / fps); }
  seek(stampAt(t, -1));
}
function snapU(u, also, skip) { // the same for pieces of sound, which live in the finished video's time
  const near = snapFree ? 0 : 11 / S(), c = [press.u, 0, total()]; let best = null; for (const q of vclips()) if (q.c !== skip) c.push(q.u, q.u + q.b - q.a); for (const p of proj.sounds) if (p !== skip) c.push(p.u, p.u + p.b - p.a); for (const t of scenes) if (clipAt(t) >= 0) c.push(uOf(t)); for (const d of proj.items) if (d !== doc && d.kind !== 'captions') for (const q of d.kind === 'sound' ? segS(d.from, d.to) : seg(d.from, d.to)) c.push(q.u, q.u + q.b - q.a);
  for (const v of c) for (const w of also ? [v, v - also] : [v]) if (Math.abs(w - u) < near && (best === null || Math.abs(w - u) < Math.abs(best - u))) best = w; snapLine(best === null ? null : Math.abs(best - u) < near && c.some(v => Math.abs(v - best) < 1e-6) ? best : best + (also || 0)); return best ?? Math.round(u * fps) / fps;
}
function dragTo(e) {
  if (scrub === 'time') return goTo(e);
  if (scrub === 'part') return movePart(press.part, snapTo(timeFor(e), 0, null));
  if (scrub === 'cut') return dragCut(e);
  if (scrub === 'clip') return lift(e);
  if (scrub === 'lift') return dragLift(e);
  if (scrub === 'box') return dragBox(e);
  if (doc.kind === 'sound') return dragSound(e);
  if (scrub !== 'bar') return trim(scrub, snapTo(timeFor(e)));
  const A = lo(doc.from), E = hi(doc.from); if (press.len > E - A - 0.05) return seek(tOf(clamp(press.u + (e.clientX - press.x) / S(), 0, total())));
  doc.from = clamp(snapTo(press.from + (e.clientX - press.x) / S(), press.len), A, E - press.len); doc.to = Math.max(stampAt(doc.from + press.len), doc.from + F1()); touched(); lanes(); marks(); showTime(); draw();
}
/* Trimming a piece: its end follows the pointer, and everything closes up when you let go. */
const listOf = row => (row === 'v' ? proj.clips : row === 'o' ? proj.over : row === 's' ? proj.sounds : linked());
const beside = (c, film) => { const l = film ? listV(c.row) : piecesOn(c.row), i = l.findIndex(q => q.id === c.id); l.sort((a, b) => a.u - b.u); const k = l.findIndex(q => q.id === c.id); return [l[k - 1], l[k + 1]]; };
function cutLimits(row, c) {
  const m = homeOf(c.a); let lo = m.off, hi = endOf(m);
  if (row === 's' || row === 'o') { const [p, n] = beside(c, row === 'o'); lo = Math.max(lo, c.a - (c.u - (p ? p.u + p.b - p.a : 0))); hi = Math.min(hi, c.b + ((n ? n.u : row === 'o' ? 1e9 : Math.max(total(), c.u + c.b - c.a)) - (c.u + c.b - c.a))); } // sound has to fit between its neighbours
  if (row !== 's') for (const { c: o } of vclips()) if (o !== c) { if (o.b <= c.a + 1e-3) lo = Math.max(lo, o.b); if (o.a >= c.b - 1e-3) hi = Math.min(hi, o.a); } // no moment is in the video twice
  return [lo, hi];
}
function dragCut(e) {
  const p = press.cut, { c, v, row } = p, [lo, hi] = p.lim ||= cutLimits(row, c); const dx = e.clientX - press.x, out = p.e === 'a' ? Math.max(0, -dx) : Math.max(0, dx), more = row !== 'v' ? out / press.S : out / press.S + (out / 170) ** 2 * (p.e === 'a' ? v.a - lo : hi - v.b); let t = p.e === 'a' ? v.a + (out ? -more : dx / press.S) : v.b + (out ? more : dx / press.S); // pulling an end back out speeds up, so a lot of cut video is never far away
  if (row === 'v' || row === 'o') { const near = snapFree ? 0 : 11 / press.S, hit = [press.T, ...scenes].reduce((m, x) => (Math.abs(x - t) < near && (m === null || Math.abs(x - t) < Math.abs(m - t)) ? x : m), null); $('tl').classList.toggle('snapped', hit !== null); t = hit ?? stampAt(t); }
  else t = v.a + snapU(v.u + t - v.a, 0, c) - v.u;
  p.to = p.e === 'a' ? clamp(t, lo, v.b - F1()) : clamp(t, v.a + F1(), hi); const el = $('tl').querySelector(`.clip[data-row="${row}"][data-i="${p.i}"]`), d = out ? (p.e === 'a' ? -out : out) : (p.to - (p.e === 'a' ? v.a : v.b)) * press.S;
  if (el) { el.classList.add('cutting'); el.style.setProperty('--cl', (p.e === 'a' ? d : 0) + 'px'); el.style.setProperty('--cr', (p.e === 'b' ? -d : 0) + 'px'); el.dataset.len = clock(p.e === 'a' ? v.b - p.to : p.to - v.a); }
  if (row === 'v' || row === 'o') { T = clamp(p.to - (p.e === 'b' ? 0.5 / fps : 0), 0, dur - 0.5 / fps); if (video.seeking) want = T; else video.currentTime = T; draw(); }
}
function setCut(row, i, side, t) {
  const c = listOf(row)[i], [lo, hi] = cutLimits(row, c);
  const next = row === 'v' && proj.clips[i + 1]; // black next to it takes up what's cut off, so nothing else moves
  if (row !== 's') t = stampAt(t); if (side === 'a') { t = clamp(t, lo, c.b - F1()); if (row !== 'v') c.u += t - c.a; else if (c.gap) c.gap = Math.max(0, c.gap + t - c.a); c.a = t; } else { t = clamp(t, c.a + F1(), hi); if (next?.gap) next.gap = Math.max(0, next.gap - (t - c.b)); c.b = t; }
  if (row !== 's') { T = side === 'a' ? c.a : Math.max(c.a, c.b - 0.5 / fps); } touched(); if (row !== 's') reelIn(); seek(T); ui();
}
// Mutes and bleeps sit on a sound, so they're dragged along that sound's own time.
function dragSound(e) {
  const p = press.on ||= pieceOf(doc), m = homeOf(doc.from); if (!p) return; const u = uAtX(e.clientX);
  if (scrub === 'bar') { const du = (e.clientX - press.x) / S(), at = snapU(p.u + press.from + du - p.a, press.len); doc.from = clamp(p.a + at - p.u, m.off, endOf(m) - press.len); doc.to = doc.from + press.len; }
  else { const t = clamp(p.a + snapU(u) - p.u, m.off, endOf(m)); if (scrub === 'from') doc.from = Math.min(t, doc.to - F1()); else doc.to = Math.max(t, doc.from + F1()); }
  touched(); if (scrub !== 'bar') seek(tOf(clamp(p.u + doc[scrub] - p.a - (scrub === 'to' ? 0.5 / fps : 0), 0, total()))); lanes(); paintWaves(); showTime();
}
$('tl').addEventListener('pointermove', e => {
  if (!scrub) return; snapFree = e.altKey; if (press.hold) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5 && scrub === 'time') { clearTimeout(press.hold); press.hold = 0; } else if (!press.moved) slide.e = { clientX: e.clientX, clientY: e.clientY }; }
  if (scrub === 'bar' && !press.moved && doc.kind !== 'sound') { // pulling a bar up or down: on to another row, or a part of it off this one
    const dy = e.clientY - press.y, lane = $('lanes').querySelector('.on'); if (!press.pull && Math.abs(dy) > 16) { press.pull = true; press.pullPart = doc.parts ? partAt(timeAt({ clientX: press.x })) : -1; lane?.classList.add('pulling'); }
    if (press.pull) { const L = $('lanes'), r = L.getBoundingClientRect(); if (e.clientY < r.top + 8) L.scrollTop -= 6; else if (e.clientY > r.bottom - 8) L.scrollTop += 6; if (lane) lane.style.translate = `0 ${dy}px`; aimRow(e.clientY); return; }
  }
  if (!press.moved) { if (['clip', 'box'].includes(scrub) ? Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5 : Math.abs(e.clientX - press.x) < 4) return; press.moved = true; if (!['time', 'cut', 'clip', 'box', 'lift'].includes(scrub) && !(scrub === 'bar' && doc.kind !== 'sound' && press.len > hi(doc.from) - lo(doc.from) - 0.05)) { lastKey = ''; commit(); } }
  slide.e = { clientX: e.clientX, clientY: e.clientY };
  if (!moveTo) moveTo = requestAnimationFrame(() => { moveTo = 0; if (scrub) { edge(slide.e.clientX); dragTo(slide.e); } }); // once per screen refresh keeps it smooth
});
function edge(x) { // near the side of a zoomed-in timeline it scrolls along
  if (Z <= 1 || scrub === 'cut' || scrub === 'box') return; const v = $('tl'), r = v.getBoundingClientRect(), d = x < r.left + 24 ? x - r.left - 24 : x > r.right - 24 ? x - r.right + 24 : 0; if (!d) return;
  const was = v.scrollLeft; v.scrollLeft += clamp(d, -40, 40) * 0.5; if (v.scrollLeft !== was && !moveTo) moveTo = requestAnimationFrame(() => { moveTo = 0; if (scrub) { edge(slide.e.clientX); dragTo(slide.e); } });
}
for (const n of ['pointerup', 'pointercancel']) $('tl').addEventListener(n, e => {
  if (!scrub) return;
  if (moveTo) { cancelAnimationFrame(moveTo); moveTo = 0; if (press.moved) dragTo(e); }
  const p = press, was = scrub, moved = p.moved, ok = e.type === 'pointerup'; clearTimeout(p.hold); if (was === 'lift') { press = p; dropLift(ok); scrub = press = null; clearRows(); lanes(); return; } scrub = null; press = null; document.body.classList.remove('held'); stuck = null; snapLine(null);
  if (was === 'box') { $('box').hidden = true; if (!moved) { if (p.hit1) { const k = markOf(p.hit1); marked.has(k) ? marked.delete(k) : marked.add(k); } else if (!boxing) goTo(e); } else boxing = false; if (marked.size) { ticks.clear(); if (doc.kind !== 'none' || clipSel) pick(-1); } return ui(); }
  if (p.pull) {
    $('toast').hidden = true; const l = $('lanes').querySelector('.pulling'), dy = l?.style.translate; for (const r of $('lanes').querySelectorAll('.into')) r.classList.remove('into'); if (l) { l.classList.remove('pulling'); l.style.translate = ''; stir(l, [{ translate: dy }, {}], 300); }
    if (ok && p.drop !== null && p.drop !== undefined) { if (p.pullPart >= 0) ownTrack(p.pullPart, p.drop); else toRow(p.drop); } ui(); return;
  }
  if ((was === 'from' || was === 'to') && !moved && ok) { if (p.fresh) return ui(); toLine(was, hereOf(doc)); return; }
  if (was === 'cut' && !moved && ok) { const q = p.cut, t = q.row === 's' ? q.c.a + p.u - q.c.u : p.T; if (t > q.c.a + 0.5 / fps && t < q.c.b - 0.5 / fps) { commit(); setCut(q.row, q.i, q.e, t); toast('Trimmed to the line.', true); } else { ui(); toast('Move the line to where it should be cut, then click the end again.'); } return; }
  if (was === 'cut') { clearRows(); if (moved && ok && p.cut.to !== undefined) { lastKey = ''; commit(); setCut(p.cut.row, p.cut.i, p.cut.e, p.cut.to); } else { seek(kept(p.T)); ui(); } return; }
  if (was === 'part' && !moved) seek(doc.parts[p.part].t);
  if (((was === 'bar' && !p.chosen) || was === 'clip') && !moved) goTo(e); else if (was === 'bar' && !moved && doc.kind === 'sound') goTo(e); // a plain click on something selected goes to that moment
  if (was === 'time' && !moved && p.hit && (!isClip(p.hit) || proj.clips.length + proj.over.length > 1)) { const k = p.hit.row + p.hit.i, again = tapped.k === k && performance.now() - tapped.at < 650; tapped = { k, at: performance.now() }; if (!ticks.size && (doc.kind === 'none' || again || !isClip(p.hit) || p.hit.row === 'o')) selectClip(p.hit.row, p.hit.i); }
  ui(); if (moved && ['from', 'to', 'bar'].includes(was)) catchUp();
});
function selectClip(row, i) { if (sizing && row !== 's' && row !== 'l') { cropPart = true; fit(); return ui(); } pick(-1); sizing = tuning = false; const c = listOf(row)[i]; clipSel = c ? { row, id: c.id } : null; ui(); }
function listed(v) { const row = v.closest('.atrack').dataset.row, l = audioRows().find(r => r[0] === row)[1], p = l.find(q => homeOf(q.a).id === v.dataset.vol && (goes(q, uOf(T)) || l.filter(o => homeOf(o.a) === homeOf(q.a)).length === 1)) || l.find(q => homeOf(q.a).id === v.dataset.vol); return p && (proj.sounds.includes(p) ? ['s', proj.sounds.indexOf(p)] : ['l', linked().findIndex(q => q.id === p.id)]); }
/* Start here, End here, Split: they act on whatever is selected, or on the video itself. */
const pieceHere = () => { const p = picked(); if (p && p.row !== 'l') return p; const q = clipOf(T) || vclips()[0], row = q.row === 'v' ? 'v' : 'o'; return { row, i: listOf(row).indexOf(q.c), c: q.c, n: listV(q.row).length }; };
function trimHere(side) {
  const p = pieceHere(), t = p.row === 's' ? p.c.a + uOf(T) - p.c.u : T; if (t < p.c.a + (side === 'b' ? 0.6 / fps : -1e-3) || t > p.c.b - (side === 'a' ? 0.6 / fps : -1e-3)) return toast('Move the playhead inside that part first.');
  commit(); video.pause(); setCut(p.row, p.i, side, t); toast(p.row === 's' ? `The sound ${side === 'a' ? 'starts' : 'ends'} here now.` : p.n > 1 ? `This part ${side === 'a' ? 'starts' : 'ends'} here now.` : `The video ${side === 'a' ? 'starts' : 'ends'} here now.`, true);
}
function setStart(t) {
  if (busyNow()) return; if (doc.kind === 'none') return trimHere('a'); commit(); video.pause();
  const l = doc.kind === 'captions' && doc.lines[lineSel];
  if (doc.kind === 'sound') t = hereOf(doc); const A = lo(doc.from), E = doc.kind === 'captions' ? dur : hi(doc.from);
  if (l) { l.a = Math.min(t, hi(t) - 0.1); if (l.b < l.a + 0.1) l.b = Math.min(hi(t), l.a + 1.5); doc.lines.sort((a, b) => a.a - b.a); lineSel = doc.lines.indexOf(l); }
  else { if (doc.kind !== 'captions' && homeOf(t) !== homeOf(doc.from)) { past.pop(); return toast(`${title(doc)} belongs to another clip. Move the line back onto that clip.`); } t = stampAt(t); if (t > doc.to - 0.6 / fps) doc.to = E; doc.from = clamp(t, doc.kind === 'captions' ? 0 : A, E - F1()); }
  touched(); ui(); catchUp();
}
function setEnd(t) {
  if (busyNow()) return; if (doc.kind === 'none') return trimHere('b'); commit(); video.pause();
  const l = doc.kind === 'captions' && doc.lines[lineSel];
  if (doc.kind === 'sound') t = hereOf(doc); const A = lo(doc.from), E = doc.kind === 'captions' ? dur : hi(doc.from);
  if (l) { l.b = Math.max(t, 0.1); if (l.a > l.b - 0.1) l.a = Math.max(0, l.b - 1.5); }
  else { if (doc.kind !== 'captions' && homeOf(t) !== homeOf(doc.from)) { past.pop(); return toast(`${title(doc)} belongs to another clip. Move the line back onto that clip.`); } t = stampAt(t); if (t < doc.from + 0.6 / fps) doc.from = doc.kind === 'captions' ? 0 : A; doc.to = clamp(t, doc.from + F1(), E); }
  touched(); ui(); catchUp();
}
function dropClip() {
  const p = picked(); if (!p || busyNow()) return; if (isClip(p) && proj.clips.length + proj.over.length < 2) return toast('That’s the whole video. Split it first, then delete the part you don’t want.');
  commit(); video.pause(); const u = p.row === 'v' ? uAt(p.i) : p.c.u || 0, went = isClip(p) && proj.items.some(d => { if (d.kind === 'sound') return false; const s = seg(d.from, d.to); return s.length && s.every(q => q.a >= p.c.a - 1e-3 && q.b <= p.c.b + 1e-3) && !seg(d.from, p.c.a).length && !seg(p.c.b, d.to).length; });
  if (p.row === 'v') { const n = proj.clips[p.i + 1]; if (n?.gap) n.gap += (p.c.gap || 0) + p.c.b - p.c.a; else if (n && p.c.gap) n.gap = p.c.gap; }
  if (p.row === 'l') clipById(p.c.id).split = true; else listOf(p.row).splice(p.i, 1);
  clipSel = null; touched(); const also = isClip(p) ? reelIn() : ''; if (isClip(p)) seek(tOf(Math.min(u, total() - 0.5 / fps))); ui(); toast((p.row === 'l' ? 'Took the sound off that clip.' : p.row === 's' ? 'Deleted that sound.' : went ? 'Deleted that part, and the effects on it.' : 'Deleted that part.') + also, true);
}
const hushedWhole = p => proj.items.find(d => d.kind === 'sound' && Math.abs(d.from - p.c.a) < 0.05 && Math.abs(d.to - p.c.b) < 0.05);
function muteClip() { const p = picked(); if (!p) return; const old = hushedWhole(p); commit(); if (old) proj.items.splice(proj.items.indexOf(old), 1); else { const d = fresh('sound', p.c.b); d.n = nextNo(d); d.row = d.id; d.hue = 0; d.from = p.c.a; proj.items.push(d); } touched(); ui(); toast(old ? 'Its sound is back on.' : 'That part is silent now.', true); }
$('hereA').onclick = () => setStart(T); $('hereB').onclick = () => setEnd(T); $('split').onclick = () => split(); $('splitAll').onclick = () => split(scope1() === 'all' ? 'one' : 'all'); $('merge').onclick = merge; $('goTool').onclick = () => (coach.acts.find(a => a.go) || coach.acts[0])?.f();
let flagKey = '', flagW = [0, 0, 0];
function flag() { // the time label rides on the playhead, with the two buttons beside it
  const f = $('flag'), v = $('tl'), off = Math.max(0, v.scrollLeft - 14), w = Math.min(inner(), v.clientWidth - 14), x = uOf(T) * S() - off, on = ready && !busyNow() && phase === 'idle' && !writing && (doc.kind !== 'captions' || lineSel >= 0);
  $('hereA').hidden = $('hereB').hidden = !on; f.style.visibility = x < -20 || x > w + 20 ? 'hidden' : ''; const can = ready && !busyNow() && phase === 'idle' && !writing, how = scope1(), m = can && mergePlan();
  $('snip').hidden = !can; $('splitAll').hidden = how === 'all' && !picked(); const other = how === 'all' ? 'this' : 'all'; if ($('splitAll').textContent !== other) { $('splitAll').textContent = other; $('splitAll').dataset.tip = how === 'all' ? 'Split only the selected piece' : 'Split everything at the line'; } const sw = how === 'all' ? 'Split all' : how === 'rows' ? `Split ${ticks.size} row${ticks.size > 1 ? 's' : ''}` : 'Split this'; if ($('split').lastElementChild.textContent !== sw) $('split').lastElementChild.textContent = sw; $('split').dataset.tip = `${how === 'all' ? 'Split everything at the line' : how === 'rows' ? 'Split the ticked rows at the line' : `Split ${title(doc)} at the line`} (S)`; $('merge').hidden = !m; if (m) $('merge').dataset.tip = m.rows ? 'Merge the pieces on the ticked rows (M)' : m.clip ? 'Merge with the piece next to it (M)' : `Merge ${title(m.A)} and ${title(m.B)} into one (M)`;
  const wd = id => ($(id).hidden ? 0 : $(id).offsetWidth + 4), key = [w | 0, on, can, !!m, sw, other, $('splitAll').hidden, $('now').textContent.length].join();
  if (key !== flagKey) { flagKey = key; for (const k of [0, 1, 2, 3]) { f.dataset.fit = k; flagW = [wd('hereA'), wd('hereB') + wd('snip') + wd('merge'), $('now').offsetWidth]; if (flagW[0] + flagW[1] + flagW[2] <= w + 24) break; } } // words go first when there's little room
  const [a, b, nw] = flagW, left = x - nw / 2 + 12, right = w - x - nw / 2 + 12, side = left < a && right >= a + b ? 'L' : right < b && left >= a + b ? 'R' : '';
  const cls = (side + ' ' + (doc.kind === 'none' ? 'film' : tone(doc))).trim(); if (f.className !== cls) f.className = cls;
  f.style.transform = `translateX(${off + clamp(x - (side === 'L' ? 0 : side === 'R' ? a + b : a) - nw / 2, -12, Math.max(-12, w + 12 - nw - a - b))}px)`;
}
function toLine(id, t) { // one click on an end brings it to the line
  if (doc.kind !== 'captions' && homeOf(t) !== homeOf(doc.from)) { ui(); return toast('The line is on another clip. Move it onto this one, then click the end again.'); } t = doc.kind === 'sound' ? t : stampAt(t); if (Math.abs(t - doc[id]) < 0.5 / fps) return ui(); if (id === 'from' ? t > doc.to - 0.5 / fps : t < doc.from + 0.5 / fps) { ui(); return toast(`The line is ${id === 'from' ? 'after its end' : 'before its start'}. Move the line, then click this end again.`); }
  commit(); doc[id] = t; tidy(doc); touched(); ui(); toast(`It ${id === 'from' ? 'starts' : 'ends'} exactly at the line now.`, true); catchUp();
}
function trim(id, t) { const caps = doc.kind === 'captions'; if (id === 'from') doc.from = clamp(t, caps ? 0 : lo(doc.from), doc.to - F1()); else doc.to = clamp(t, doc.from + F1(), caps ? dur : hi(doc.from)); touched(); if (doc.kind !== 'sound') seek(clamp(doc[id], doc.from, doc.to - 0.5 / fps)); lanes(); marks(); }
$('tlin').addEventListener('keydown', e => {
  const g = e.target.closest('.grip'), pt = e.target.closest('.on .pt'), cg = e.target.closest('.cutgrip'), d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (cg) { if (!d) return; e.preventDefault(); e.stopPropagation(); const c = cg.closest('.clip'), row = c.dataset.row, i = +c.dataset.i, k = cg.dataset.e; commit('cut' + k); setCut(row, i, k, listOf(row)[i][k] + d * (e.shiftKey ? 1 : 1 / fps)); $('tl').querySelector(`.clip[data-row="${row}"][data-i="${i}"] .cutgrip[data-e="${k}"]`)?.focus({ preventScroll: true }); return; }
  if (pt) { const i = +pt.dataset.p; if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); commit(); return dropPart(i); } if (!d) return; e.preventDefault(); e.stopPropagation(); commit('part'); return movePart(i, doc.parts[i].t + d * (e.shiftKey ? 1 : 1 / fps)); }
  if (g) { if (!d) return; e.preventDefault(); e.stopPropagation(); commit(g.dataset.e); trim(g.dataset.e, stampAt(doc[g.dataset.e] + d * (e.shiftKey ? 1 : 1 / fps))); clearTimeout(catchUp.t); catchUp.t = setTimeout(catchUp, 700); }
});
$('lanes').addEventListener('scroll', () => { $('glAll').style.translate = `0 ${-$('lanes').scrollTop}px`; }, { passive: true });
$('tlin').addEventListener('click', e => {
  const l = e.target.closest('.lane'), i = l && +l.dataset.i;
  const v = e.target.closest('[data-vol]'); if (v) { if (e.target.closest('.lbin')) { const a = listed(v); if (a) levelOff(listOf(a[0])[a[1]]); } return; }
  const c1 = e.target.closest('.clip .lbin')?.closest('.clip'); if (c1) { if (busyNow() || writing) return; selectClip(c1.dataset.row, +c1.dataset.i); return dropClip(); }
  if (e.target.closest('.lbin')) removeAt(i); else if (l && e.target.closest('.nm') && i !== proj.sel && phase === 'idle') { pick(i); ui(); }
});
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), tone = d => (d.kind === 'captions' ? 'words' : d.kind === 'sound' ? 'k' + homeOf(d.from).hue : 'c' + (d.hue || 0));
function movePart(i, t) { const lo = Math.max(doc.from, partStart(doc, i - 1)) + 2 / fps, hi = Math.min(doc.to, partEnd(doc, i)) - 2 / fps; doc.parts[i].t = clamp(t, lo, Math.max(lo, hi)); touched(); seek(doc.parts[i].t); lanes(); }
const segOn = (d, g) => (d.kind === 'captions' && g !== 'v' && !d.lines.some(l => seg(l.a, l.b, g).length) ? [] : seg(d.from, d.to, g));
const rowsOf = g => { const m = new Map(); proj.items.forEach((d, i) => { if (d.kind === 'sound' || !(g ? segOn(d, g) : seg(d.from, d.to)).length) return; if (!m.has(d.row)) m.set(d.row, []); m.get(d.row).push(i); }); return [...m]; };
/* The timeline is a stack of groups: a row of clips with the visual effects on it, or a row of sound with the edits that hang from it. */
const use = n => `<svg class="ic"><use href="#i-${n}"/></svg>`, gripHtml = (e, l) => `<div class="grip" data-e="${e}" role="slider" tabindex="0" aria-label="${l}" data-tip="Drag to trim, or click once to trim to the line"></div>`;
const cutHtml = (what, c, u, ids) => ['a', 'b'].map(e => `<div class="cutgrip" data-e="${e}" ${ids ? `id="cut${e.toUpperCase()}"` : ''} role="slider" tabindex="0" aria-label="${what} ${e === 'a' ? 'starts' : 'ends'} at" aria-valuemin="0" aria-valuemax="${total().toFixed(1)}" aria-valuenow="${(u + (e === 'a' ? 0 : c.b - c.a)).toFixed(1)}" aria-valuetext="${clock(u + (e === 'a' ? 0 : c.b - c.a))}" data-tip="Drag to trim, or click once to trim to the line"></div>`).join('');
const packed = l => { const ends = []; for (const k of [...l].sort((a, b) => a.x - b.x)) { let i = ends.findIndex(x => x <= k.x + 1e-3); if (i < 0) i = ends.push(0) - 1; ends[i] = k.y; k.line = i; } return ends.length; }; // edits that overlap get a line each
function filmHtml(row, p, kin) {
  const many = proj.media.length > 1, n = proj.clips.length + proj.over.length, black = row !== 'v' ? '' : plan().filter(q => q.id === 'blank').map(q => { const w = (q.b - q.a) * S(); return `<div class="hole" style="left:${wide(q.u)};width:${wide(q.b - q.a)}">${w > 90 ? '<span>Black</span>' : ''}${w > 34 ? `<button data-hole="${q.u + 0.001}" aria-label="Add a clip in this black space" data-tip="Add a video or photo here">${use('plus')}</button>` : ''}</div>`; }).join(''); return black + vclips().filter(c => c.row === row).map(q => {
    const kind = row === 'v' ? 'v' : 'o', i = listOf(kind).indexOf(q.c), m = homeOf(q.a), on = p?.row === kind && p.c.id === q.id, w = (q.b - q.a) * S();
    return `<div class="clip k${m.hue}${on ? ' on' : ''}${kin.clips.has(q.id) ? ' kin' : ''}${n > 1 ? ' many' : ''}" data-row="${kind}" data-i="${i}" style="left:${wide(q.u)};width:${wide(q.b - q.a)}"><i class="band"></i>${many && (w > 74 || (w > 34 && w <= 46)) ? `<b class="tag" ${w <= 46 ? 'style="max-width:none"' : ''}>${codeOf(m)}${w > 130 ? `<span>${esc(m.name)}</span>` : ''}</b>` : ''}${n > 1 && w > 46 ? `<button class="lbin" aria-label="Delete ${clipName(m)}" data-tip="Delete this clip">${use('bin')}</button>` : ''}${on || n === 1 ? cutHtml(n > 1 ? 'This clip' : 'Video', q, q.u, n === 1) : ''}</div>`;
  }).join('');
}
function soundHtml(row, l, p, kin) {
  const kids = []; proj.items.forEach((d, i) => { if (d.kind !== 'sound') return; const s = segS(d.from, d.to, l); if (s.length) kids.push({ d, i, s, x: s[0].u, y: s[s.length - 1].u + s[s.length - 1].b - s[s.length - 1].a }); });
  for (const m of new Set(l.map(q => homeOf(q.a)))) if (!flatM(m)) { const L = m.level.pts, bent = L.length > 1 ? [L[0].t, L[L.length - 1].t] : [m.off, endOf(m)], s = segS(bent[0], bent[1], l.filter(q => homeOf(q.a) === m)).filter(q => q.b - q.a > 0.02 && ([q.a + 0.01, (q.a + q.b) / 2, q.b - 0.01].some(t => Math.abs(levelAt(t) - 1) > 0.005) || L.length > 1)); if (s.length) kids.push({ m, s, x: s[0].u, y: s[s.length - 1].u + s[s.length - 1].b - s[s.length - 1].a }); }
  const cuts = kids.filter(q => q.d), vols = kids.filter(q => q.m), n1 = packed(cuts), lines = n1 + packed(vols), mixed = proj.media.length > 1, L = linked(); for (const q of vols) q.line += n1;
  const pieces = l.map(c => {
    const own = !isL(c.row) || proj.sounds.includes(c), mine = added(c), id = own ? 's' : 'l', i = own ? proj.sounds.indexOf(c) : L.findIndex(q => q.id === c.id), on = p && p.row === id && p.c.id === c.id, m = homeOf(c.a), w = (c.b - c.a) * S();
    return `<div class="clip many k${m.hue}${on ? ' on' : ''}${kin.sounds.has(c.id) ? ' kin' : ''}" data-row="${id}" data-i="${i}" style="left:${wide(c.u)};width:${wide(c.b - c.a)}"><b class="link" data-tip="${mine ? 'Your own sound' : own ? 'Split from ' + clipName(m) + '. The colors match' : 'Follows the video. Pick it up to split it off'}">${use(mine ? 'note' : own ? 'snip' : 'chain')}${mixed && w > 48 ? `<span>${codeOf(m)}</span>` : ''}</b>${w > 52 ? `<button class="lbin" aria-label="Delete this sound" data-tip="${own ? 'Delete this sound' : 'Take the sound off this clip'}">${use('bin')}</button>` : ''}${on && own ? cutHtml('Sound', c, c.u) : ''}</div>`;
  }).join('');
  const chips = kids.map(q => {
    const on = q.d && q.i === proj.sel, last = q.s.length - 1, w = Math.max(...q.s.map(s => s.b - s.a)) * S(), big = q.s.reduce((a, s) => (s.b - s.a > a.b - a.a ? s : a)), what = esc(q.d ? title(q.d) : 'Volume'), say = q.d ? '' : q.m.level.pts.length ? 'changes' : Math.round(q.m.level.v * 100) + '%';
    return `<div class="lane kid k${(q.d ? homeOf(q.d.from) : q.m).hue}${on ? ' on' : ''}" ${q.d ? `data-i="${q.i}" data-id="${q.d.id}"` : `data-vol="${q.m.id}"`} style="top:${q.line * 24}px">${q.s.map((s, j) => `<div class="span" style="left:${wide(s.u)};width:${wide(s.b - s.a)}">${on && !j ? gripHtml('from', 'Starts at') : ''}${on && j === last ? gripHtml('to', 'Ends at') : ''}</div>`).join('')}<button class="nm${w < 56 ? ' tiny' : w < 112 ? ' short' : ''}" style="left:${wide(big.u)};width:${w > 96 ? `calc(${wide(big.b - big.a)} - 26px)` : wide(big.b - big.a)}">${use(q.d ? (q.d.how === 'bleep' ? 'bleep' : 'sound') : 'level')}<span>${what}</span><em>${say}</em></button>${w > 96 ? `<button class="lbin" aria-label="Delete ${what}" style="left:calc(${wide(big.u + big.b - big.a)} - 24px)">${use('bin')}</button>` : ''}</div>`;
  }).join('');
  return { html: `<div class="atrack k${homeOf(l[0].a).hue}" data-row="${row}" style="--lines:${lines}"><div class="sound1"><canvas class="wave"></canvas>${pieces}</div>${lines ? `<div class="kids">${chips}</div>` : ''}</div>`, lines };
}
function barHtml(i, p) { // one bar per effect, in as many pieces as the video is cut into there
  const d = proj.items[i], on = i === proj.sel, first = p.reduce((a, q, k) => (q.a < p[a].a ? k : a), 0), last = p.reduce((a, q, k) => (q.b > p[a].b ? k : a), 0);
  return `<div class="lane ${tone(d)} ${d.kind === 'captions' ? 'caps' : ''} ${on ? 'on' : ''}" data-i="${i}" data-id="${d.id}">${p.map((_, k) => `<div class="span">${on && k === first ? gripHtml('from', 'Appears at') : ''}${on && k === last ? gripHtml('to', 'Disappears at') : ''}</div>`).join('')}<button class="nm">${use(d.invert ? 'focus' : d.kind)}<span></span><em></em></button><button class="lbin">${use('bin')}</button><div class="cuts"></div>${on ? '<div class="marks"></div>' : ''}</div>`;
}
const put1 = (el, k, html) => { if (el[k] === html) return false; const f = el.contains(document.activeElement) && document.activeElement.closest('[data-e]')?.dataset.e; el[k] = html; el.innerHTML = html; if (f) el.querySelector(`.on [data-e="${f}"]`)?.focus({ preventScroll: true }); return true; };
function clearRows() { for (const e of $('groups').querySelectorAll('*')) { delete e.k1; } for (const e of $('groups').children) delete e.k1; for (const e of $('glGroups').children) delete e.k1; planKey = ''; }
let shownSel = -1;
function lanes() {
  const G = groups(), on1 = ticked(), p = picked(), kin = kinOf(), rows = audioRows(), wrap = $('groups'), gut = $('glGroups'), was = new Map([...wrap.querySelectorAll('.lane[data-id]')].map(l => [l.dataset.id, [l.getBoundingClientRect().top, l.classList.contains('on')]])), none = !proj.items.some(d => d.kind !== 'sound'); let tall = 0, fresh1 = false; pruneMarks();
  for (const w of [wrap, gut]) for (const e of [...w.children]) if (!G.includes(e.dataset.g)) e.remove();
  G.forEach((g, at) => {
    let e = [...wrap.children].find(q => q.dataset.g === g), l = [...gut.children].find(q => q.dataset.g === g); const vid = isVideo(g), src = sourcesOf(g), name = proj.names[g], tip = esc(src.map(m => (proj.media.length > 1 ? codeOf(m) + ' ' : '') + m.name).join('\n') + '\nDrag to move this row. Double-click to rename it.');
    if (!e) { e = document.createElement('div'); e.className = 'grp ' + (vid ? 'vgrp' : 'agrp'); e.dataset.g = g; if (vid) e.innerHTML = `<div class="film"><canvas class="strip" ${g === 'v' ? 'id="strip"' : ''}></canvas><div class="clips"></div></div><div class="fxwrap"><div class="lcols"></div><div class="fx"></div></div>`; fresh1 = true; }
    if (!l) { l = document.createElement('div'); l.dataset.g = g; }
    if (wrap.children[at] !== e) wrap.insertBefore(e, wrap.children[at] || null); if (gut.children[at] !== l) gut.insertBefore(l, gut.children[at] || null);
    let under = '', lines = 0; const fx = vid ? rowsOf(g) : [];
    if (vid) {
      const n = proj.clips.length + proj.over.length; put1(e.querySelector('.clips'), 'k1', filmHtml(g, p, kin)); put1(e.querySelector('.lcols'), 'k1', n > 1 ? vclips().filter(c => c.row === g).map(c => `<i class="k${homeOf(c.a).hue}" style="left:${wide(c.u)};width:${wide(c.b - c.a)}"></i>`).join('') : '');
      const empty = none && g === 'v', f = e.querySelector('.fx'), key = fx.map(([r, l]) => r + l.map(i => proj.items[i].id + tone(proj.items[i]) + proj.items[i].kind + proj.items[i].invert + (i === proj.sel) + segOn(proj.items[i], g).length).join()).join('|') + proj.items.length;
      if (f.k2 !== key) { f.k2 = key; f.innerHTML = fx.map(([r, l]) => `<div class="track" data-row="${r}">${l.map(i => barHtml(i, segOn(proj.items[i], g))).join('')}</div>`).join('') || (empty ? '<p>Text, pictures, covers and zooms go here.</p>' : ''); fresh1 = true; }
      f.classList.toggle('some', kin.items.size > 0 || !!(p && isClip(p) && n > 1)); e.querySelector('.fxwrap').hidden = !fx.length && !empty; e.querySelector('.film').classList.toggle('ticked', on1.includes(g)); tall += 60 + (fx.length || +empty) * 34;
      under = fx.length ? `<div class="gfx" data-tip="Visual effects on this row"><div class="nest">${use('nest')}</div><div>${fx.map(([r, l]) => { const d = proj.items[l[0]]; return `<button class="gr ${tone(d)}" data-row="${r}" aria-pressed="${on1.includes(r)}" data-tip="Tick to split or merge just this row. Drag to move it. Double-click to rename it"><i></i>${use(d.invert ? 'focus' : d.kind)}<span>${esc(title(d))}</span><b>${l.length > 1 ? l.length : ''}</b></button>`; }).join('')}</div></div>` : empty ? '<div class="gnone"></div>' : '';
    } else { const s = soundHtml(g, rows.find(r => r[0] === g)[1], p, kin); lines = s.lines; put1(e, 'k1', s.html); e.firstElementChild.classList.toggle('ticked', on1.includes(g)); tall += 42 + lines * 24; under = lines ? `<div class="gk" style="--lines:${lines}">${use('nest')}<span>Sound effects</span></div>` : ''; }
    // files by the same short names the pieces carry: V1, V2 for pictures, A1 for sounds
    const code = m => (proj.media.length > 1 ? `<u class="k${m.hue}">${codeOf(m)}</u>` : ''), rest = n => (src.length > n ? `<s>+${src.length - n}</s>` : ''), small = vid ? src.slice(0, 2).map((m, i) => `<small>${code(m)}<q>${esc(m.name)}</q>${i ? rest(2) : ''}</small>`).join('') : src.length === 1 ? `<small>${code(src[0])}<q>${esc(src[0].name)}</q></small>` : `<small>${src.slice(0, 4).map(code).join('')}${rest(4)}</small>`; l.className = 'gg k' + homeOf(piecesOn(g).sort((a, b) => a.u - b.u)[0]?.a ?? 0).hue;
    put1(l, 'k1', `<div class="ga${vid ? ' vg' : ''}"><button class="gl" ${g === 'v' ? 'id="glV"' : ''} data-row="${esc(g)}" aria-pressed="${on1.includes(g)}" data-tip="${tip}"><i></i><span><b class="ttl">${use(vid ? 'clip' : 'loud')}<em>${esc(name || nameOfRow(g))}</em></b>${small}</span></button><button class="pen" data-pen="${esc(g)}" aria-label="Rename this row" data-tip="Rename this row">${use('pen')}</button><button class="plus" data-plus="${esc(g)}" aria-label="${vid ? 'Add a video or photo to this row' : 'Add sound to this row'}" data-tip="${vid ? 'Add a video or photo to this row' : 'Add sound to this row'}">${use('plus')}</button></div>${under}`);
  });
  const need = tall - 58 + 36; if ($('app').dataset.need !== String(need)) { $('app').dataset.need = need; $('app').style.setProperty('--rows', need + 'px'); }
  $('glAll').style.translate = `0 ${-$('lanes').scrollTop}px`; for (const t of wrap.querySelectorAll('.track')) t.classList.toggle('ticked', on1.includes(t.dataset.row)); sceneMarks();
  const long = d => proj.items.filter(o => o.row === d.row && o !== d && o.to - o.from > d.to - d.from).length, W1 = S();
  for (const l of wrap.querySelectorAll('.fx .lane')) {
    const i = +l.dataset.i, g = l.closest('.grp').dataset.g, d = proj.items[i], p = segOn(d, g), on = i === proj.sel; if (!p.length) continue; l.style.zIndex = on && !mates(d).some(o => o.from > d.from && o.to < d.to) ? 96 : 1 + 2 * long(d) + (on ? 1 : 0); // the selected one's handles stay on top of what it touches
    l.classList.toggle('kin', kin.items.has(d.id)); l.querySelectorAll('.span').forEach((e, k) => { if (!p[k]) return; e.style.left = wide(p[k].u); e.style.width = wide(p[k].b - p[k].a); });
    const nm = l.querySelector('.nm'), bin = l.querySelector('.lbin'); nm.querySelector('span').textContent = title(d); nm.querySelector('em').textContent = status(d); bin.setAttribute('aria-label', 'Delete ' + title(d));
    // the name keeps to a clear stretch of the bar, the bin to its end
    const off = placeless(d) ? [] : [...offGaps(d).map(g => [g[0], g[1]]), ...mates(d).filter(o => o.from > d.from && o.to < d.to).map(o => [o.from, o.to]), ...guesses(d).map(h => [h.a, h.b])], free = without(d.from, d.to, off).flatMap(([a, b]) => seg(a, b, g)), end = p.reduce((a, q) => (q.u + q.b - q.a > a.u + a.b - a.a ? q : a)), endU = end.u + end.b - end.a;
    const v0 = Z > 1 ? ($('tl').scrollLeft - 8) / W1 : 0, v1 = Z > 1 ? v0 + $('tl').clientWidth / W1 : 1e9; let best = null; for (const q of free.length ? free : p) { const x = Math.max(q.u, Math.min(v0, q.u + q.b - q.a)), y = Math.min(q.u + q.b - q.a, Math.max(v1, q.u)), w = (y - x) * W1 - (q.u + q.b - q.a > endU - 1e-3 && y > endU - 38 / W1 ? 38 : 0); if (!best || (w > best.w && best.w < 170)) best = { u: x, w }; } // in the part you can see, when zoomed in
    const tight = (end.b - end.a) * W1 < 66; bin.style.display = tight ? 'none' : ''; bin.style.left = `calc(${wide(endU)} - 32px)`; bin.classList.toggle('over', guesses(d).some(h => h.b > d.to - 4 / W1)); const w = tight && best.w < 40 ? best.w + 32 : best.w; nm.style.left = wide(best.u); nm.style.width = Math.max(0, w) + 'px'; nm.classList.toggle('tiny', w < 40); nm.classList.toggle('bare', w < 66); nm.classList.toggle('short', w < 120);
    drawCuts(l.querySelector('.cuts'), d, on, g);
    for (const e of l.querySelectorAll('.grip')) { const v = uOf(d[e.dataset.e]); e.setAttribute('aria-valuemin', 0); e.setAttribute('aria-valuemax', total().toFixed(1)); e.setAttribute('aria-valuenow', v.toFixed(1)); e.setAttribute('aria-valuetext', clock(v)); }
  }
  if (fresh1 && was.size) for (const l of wrap.querySelectorAll('.lane[data-id]')) { const o = was.get(l.dataset.id), top = l.getBoundingClientRect().top; if (!o) stir(l, [{ opacity: 0, scale: '.96 .5' }, {}], 340); else if (Math.abs(o[0] - top) > 2 && !scrub) stir(l, [{ translate: `0 ${o[0] - top}px` }, {}], 340); }
  if (shownSel !== proj.sel + (clipSel?.id || '')) { shownSel = proj.sel + (clipSel?.id || ''); const on = wrap.querySelector('.lane.on,.clip.on'), L = $('lanes'); if (on && !scrub) { const e = on.closest('.track,.kids,.film,.sound1') || on, r = e.getBoundingClientRect(), v = L.getBoundingClientRect(); if (r.top < v.top) L.scrollTop -= v.top - r.top + 4; else if (r.bottom > v.bottom) L.scrollTop += r.bottom - v.bottom + 4; } }
  showMarks(); paintWaves();
}
/* What belongs together: a clip, its sound and the effects on it. Selecting one points out the others. */
function kinOf() {
  const k = { clips: new Set(), sounds: new Set(), items: new Set() }, p = picked(), V = vclips(); if (V.length < 2 && !(p && proj.sounds.some(s => !added(s)))) return k; let l = [];
  if (p) { if (p.row === 's' && added(p.c)) return k; l = [[p.c.a, p.c.b]]; } else if (doc.kind !== 'none' && doc.kind !== 'captions') l = [[doc.from, doc.to]]; else return k; const on = (a, b) => l.some(([x, y]) => Math.min(y, b) - Math.max(x, a) > 0.02), clip = p && isClip(p);
  if (!clip) for (const c of V) if (on(c.a, c.b)) k.clips.add(c.id); if (!p || clip) for (const s of heard()) if (!added(s) && (doc.kind === 'none' || doc.kind === 'sound') && on(s.a, s.b)) k.sounds.add(s.id);
  if (p) for (const d of proj.items) if (d.kind !== 'captions' && on(d.from, d.to)) k.items.add(d.id); return k;
}
function clipsUi() { lastClock = ''; film(); }
$('glAll').addEventListener('click', e => { const a = e.target.closest('[data-plus]'); if (a) return pickMedia(isVideo(a.dataset.plus) ? 'clip' : 'audio', a.dataset.plus); const n = e.target.closest('[data-pen]'); if (n) return rename(n.dataset.pen, n.previousElementSibling); const b = e.target.closest('.gl[data-row],.gr'); if (!b) return; const r = b.dataset.row; if (e.detail !== 2) return tick1(r); ticks.delete(r); ui(); rename(r, [...$('glAll').querySelectorAll('.gl,.gr')].find(x => x.dataset.row === r) || b); }); // the second click of two renames
$('groups').addEventListener('click', e => { const b = e.target.closest('[data-hole]'); if (b && !busyNow() && !writing) pickMedia('clip', +b.dataset.hole); });
$('addrow').addEventListener('click', e => { const b = e.target.closest('[data-new]'); if (b) pickMedia(b.dataset.new, 'new'); });
/* ---------- Picking up a piece ----------
   Hold any clip or sound (or drag the selected one) and it comes loose. A slot shows where it will land.
   Nothing ever overlaps on a row: where there's no room, the piece gets a row of its own right next to the one aimed at. */
const roomOn = (l, u, len) => !l.some(q => u < q.u + q.b - q.a - 2e-3 && u + len > q.u + 2e-3);
const piecesOn = row => (isVideo(row) ? vclips().filter(c => c.row === row) : heard().filter(p => p.row === row));
const slotEl = $('slot'); // kept by hand: the row it sits in may be redrawn while a piece is in the air
function canLift(hit) { if (!hit) return false; if (hit.row === 'v') return proj.clips.length > 1 || proj.over.length > 0; return true; }
/* Where a clip can go on the film. In open space it stays exactly where it's let go, and nothing else moves. Between two clips with no room, it goes in between them. */
function filmPlan(L, raw, u) {
  const now = onFilm(), mine = now.findIndex(q => q.c.id === L.id), l = now.filter(q => q.c.id !== L.id), end = q => q.u + q.c.b - q.c.a, mid = q => q.u + (q.c.b - q.c.a) / 2, n = l.length, near = 34 / S(), x = raw + L.gu;
  const between1 = k => [k ? end(l[k - 1]) : 0, k < n ? l[k].u : Infinity], place = (k, u) => [...l.slice(0, k), { c: L.c, u }, ...l.slice(k)];
  const into = k => { // makes room at k. The space it leaves behind closes up, unless there's black after it
    const q = l.map(o => ({ ...o })); if (mine >= 0 && !now[mine + 1]?.c.gap) for (let i = mine; i < q.length; i++) q[i].u -= L.len; const v = k ? end(q[k - 1]) : 0, more = k < n ? Math.max(0, L.len - (q[k].u - v)) : 0; for (let i = k; i < q.length; i++) q[i].u += more; return { at: k, u: v, list: [...q.slice(0, k), { c: L.c, u: v }, ...q.slice(k)] };
  };
  if (mine >= 0) { // it was on the film already
    const k = l.filter(q => x > mid(q)).length, [lo1, hi1] = between1(k); if (hi1 - lo1 < L.len - 2e-3) return into(k);
    const v = clamp(u, lo1, Math.max(lo1, hi1 - L.len)), touch = v - lo1 < 2e-3 || hi1 - v - L.len < 2e-3; return k !== mine && touch ? into(k) : { at: k, u: v, list: place(k, v) };
  }
  const k = l.filter(q => u + L.len / 2 > mid(q)).length, [lo1, hi1] = between1(k), v = clamp(u, lo1, Math.max(lo1, hi1 - L.len)); if (hi1 - lo1 >= L.len - 2e-3 && Math.abs(v - u) <= Math.max(near, 0.3 * L.len)) return { at: k, u: v, list: place(k, v) };
  let best = null; for (let i = 0; i <= n; i++) for (const s of between1(i)) if (s < 1e9) { const w = Math.min(Math.abs(s - raw), Math.abs(s - x)); if (!best || w < best.w) best = { w, i }; } return best && best.w <= near ? into(best.i) : null;
}
function lift(e) {
  const hit = press.hit, list = listOf(hit.row), c = list[hit.i]; if (!c) return; const el = $('groups').querySelector(`.clip[data-row="${hit.row}"][data-i="${hit.i}"]`), r = el.getBoundingClientRect(), v = $('tl').getBoundingClientRect(), x0 = Math.max(r.left, v.left), x1 = Math.min(r.right, v.right), cv = el.closest('.film,.sound1').querySelector('canvas'), cr = cv.getBoundingClientRect(), k = cv.width / Math.max(1, cr.width);
  const film = isVideo(hit.row === 'v' ? 'v' : hit.row === 'o' ? c.row : 'x'), len = c.b - c.a, u = hit.row === 'v' ? uAt(hit.i) : c.u, f = $('lift'), g = f.getContext('2d'); if (scrub === 'time') seek(press.T);
  f.width = Math.max(2, Math.round((x1 - x0) * k)); f.height = Math.max(2, Math.round(r.height * k)); g.fillStyle = getComputedStyle(el).backgroundColor; g.fillRect(0, 0, f.width, f.height); g.drawImage(cv, (x0 - cr.left) * k, 0, f.width, f.height, 0, 0, f.width, f.height);
  Object.assign(f.style, { width: x1 - x0 + 'px', height: r.height + 'px', left: x0 + 'px', top: r.top + 'px', translate: '0 0' }); f.className = el.className.match(/k\d/)?.[0] || ''; f.hidden = false; el.classList.add('gone'); navigator.vibrate?.(12);
  scrub = 'lift'; press.moved = true; clipSel = { row: hit.row, id: c.id }; press.lift = { hit, c, id: c.id, el, film, len, u, from: hit.row === 'v' ? 'v' : c.row, linked: hit.row === 'l', S0: S(), dx: x0 - press.x, dy: r.top - press.y, gu: (press.x - r.left) / S(), home: !film && !added(c) ? vclips().filter(q => q.c.split && q.b > c.a + 1e-3 && q.a < c.b - 1e-3) : [] }; document.body.classList.add('lifting'); dragLift(e); glide();
}
function glide() { // held near the side, the timeline moves along. To the right it never ends
  const L = press?.lift; if (!L || scrub !== 'lift') return; const v = $('tl'), r = v.getBoundingClientRect(), x = L.e.clientX, far = x > r.right - 44 ? (x - r.right + 44) / 44 : x < r.left + 30 ? (x - r.left - 30) / 30 : 0, step = clamp(far, -1.5, 1.5) * 11;
  if (step > 0 && L.film && v.scrollLeft + v.clientWidth > v.scrollWidth - 60 && span() < 6 * 3600) { sameScale(() => { roomy += Math.max(160, v.clientWidth * 0.3) / L.S0; }); const el = $('groups').querySelector(`.clip[data-row="${L.hit.row}"][data-i="${L.hit.i}"]`); if (el) (L.el = el).classList.add('gone'); }
  if (step) { const was = v.scrollLeft; v.scrollLeft += step; if (v.scrollLeft !== was || step > 0) dragLift(L.e); } requestAnimationFrame(glide);
}
function dragLift(e) {
  const L = press.lift, f = $('lift'); f.style.translate = `${e.clientX - press.x}px ${e.clientY - press.y}px`; const G = $('lanes').getBoundingClientRect(); if (e.clientY < G.top + 14) $('lanes').scrollTop -= 7; else if (e.clientY > G.bottom - 14) $('lanes').scrollTop += 7;
  L.e = { clientX: e.clientX, clientY: e.clientY }; const raw = (e.clientX - $('tlin').getBoundingClientRect().left) / S() - L.gu, y = e.clientY, all = [...$('groups').children]; let to = null;
  const beside1 = (row, i) => ({ row: null, i, near: row }); // i = where the new row goes
  let k = all.findIndex(q => { const r = q.getBoundingClientRect(); return y >= r.top - 3 && y < r.bottom + 3; }); if (k < 0) k = y < all[0].getBoundingClientRect().top ? -1 : all.length;
  if (k < 0) to = beside1(null, 0); else if (k >= all.length) to = beside1(null, all.length);
  else {
    const el = all[k], row = el.dataset.g, head = el.querySelector('.film,.sound1').getBoundingClientRect(), inHead = y >= head.top - 6 && y <= head.bottom + 8, r = el.getBoundingClientRect();
    if (L.film === isVideo(row) && (inHead || !L.film)) to = { row, i: k };
    else if (!L.film && isVideo(row) && inHead && L.home.some(c => c.row === row)) to = { row, i: k, back: true };
    else to = beside1(null, y < (r.top + r.bottom) / 2 ? k : k + 1);
  }
  let u = Math.max(0, snapU(raw, L.len, L.c)); if (Math.abs(u - raw) > 11 / S() + 1e-6 && raw > 0) u = Math.max(0, raw); const end = Math.max(0.1, total()); if (!L.film) u = Math.min(u, end - 0.1);
  if (to.row && !to.back) {
    if (to.row === 'v' && L.film) {
      const q = filmPlan(L, raw, u); if (q) { to.at = q.at; to.list = q.list; u = q.u; } else to = { row: null, i: to.i, near: 'v', full: true };
    } else {
      const l = piecesOn(to.row).filter(p => p.id !== L.id); if (!roomOn(l, u, L.len)) { // almost fits: close up against the neighbor
        const slack = 26 / S(), t = l.flatMap(q => [q.u + q.b - q.a, q.u - L.len]).filter(v => v >= -1e-6 && Math.abs(v - u) <= slack && roomOn(l, v, L.len)).sort((a, b) => Math.abs(a - u) - Math.abs(b - u))[0]; if (t !== undefined) u = Math.max(0, t); else to = { row: null, i: L.film ? to.i : to.i + 1, near: to.row, full: true };
      }
    }
  }
  if (!to.row && !L.film && !to.near && L.from !== 'l' && piecesOn(L.from).length === 1 && !L.linked) { const me = all.findIndex(q => q.dataset.g === L.from); to.same = to.i === me || to.i === me + 1; }
  L.to = to; L.at = u; showSlot(); snapLine(to.back || snapFree || Math.abs(u - raw) < 1e-6 ? null : [press.u, 0, total(), ...vclips().flatMap(c => [c.u, c.u + c.b - c.a]), ...proj.sounds.flatMap(p => [p.u, p.u + p.b - p.a])].find(v => Math.abs(v - u) < 2e-3 || Math.abs(v - u - L.len) < 2e-3) ?? null);
}
function showSlot() { // where it will land
  const L = press.lift, { to } = L, s = slotEl, n = $('slotrow'), all = [...$('groups').children], w = $('tlin'); for (const q of $('groups').querySelectorAll('.clip')) if (q !== L.el) q.style.translate = '';
  $('groups').querySelector('.home')?.classList.remove('home'); s.hidden = !to.row || !!to.back; n.hidden = !!to.row || !!to.same; let say = '';
  if (to.back) { all[to.i].querySelector('.film').classList.add('home'); say = 'Let go to put the sound back with its clip.'; }
  else if (to.row) {
    const h = all[to.i].querySelector('.film,.sound1'); if (s.parentElement !== h) h.append(s); s.className = $('lift').className; s.style.left = wide(L.at); s.style.width = wide(L.len);
    if (to.list) for (const q of to.list) if (q.c !== L.c) { const k = proj.clips.indexOf(q.c), el = h.querySelector(`.clip[data-row=v][data-i="${k}"]`), d = q.u - uAt(k); if (el) el.style.translate = Math.abs(d) > 1e-3 ? d * S() + 'px 0' : ''; }
    say = to.row === L.from ? '' : L.film ? 'Let go to put it on this row.' : 'Let go to put it on this row. Its edits go along.';
  } else if (!to.same) {
    const ref = all[Math.min(to.i, all.length - 1)], r = ref.getBoundingClientRect(), g = $('groups').getBoundingClientRect(); n.className = $('lift').className; n.style.top = (to.i < all.length ? r.top - g.top - 5 : r.bottom - g.top - 1) + 'px'; n.style.left = wide(L.at); n.style.width = wide(L.len);
    say = to.full ? `No room there, so it gets a row of its own right ${L.film ? 'above' : 'below'}, at this moment.` : 'Let go to give it a row of its own.';
  }
  if (say) toast(say); else $('toast').hidden = true;
}
function dropLift(ok) {
  const L = press.lift, { to, c } = L, f = $('lift'); document.body.classList.remove('lifting'); f.hidden = true; slotEl.hidden = $('slotrow').hidden = true; $('lanes').append(slotEl); $('toast').hidden = true; $('groups').querySelector('.home')?.classList.remove('home'); for (const q of $('groups').querySelectorAll('.clip')) { q.style.translate = ''; q.classList.remove('gone'); } snapLine(null); clearRows();
  const settle1 = () => { if (roomy) sameScale(() => { roomy = 0; }); }, still = !to || (to.row === L.from && (to.at !== undefined ? to.at === proj.clips.indexOf(c) : true) && Math.abs(L.at - L.u) < 1e-3) || (to.same && Math.abs(L.at - L.u) < 1e-3); if (!ok || still) { settle1(); return ui(); }
  lastKey = ''; commit(); const order = groups(); let row = to.row; if (!row && to.same) row = L.from;
  if (to.back) { relink(L.home.filter(q => q.row === to.row).map(q => q.c)); clipSel = null; touched(); ui(); return toast('The sound follows its clip again.', true); }
  if (!row) { row = (L.film ? 'o:' : 's:') + newId(); order.splice(to.i, 0, row); }
  if (L.film) {
    if (row !== L.from) keepWith(c); if (L.from !== 'v') proj.over.splice(proj.over.indexOf(c), 1);
    if (row === 'v') { layFilm(to.list); clipSel = { row: 'v', id: c.id }; }
    else { if (L.from === 'v') { const now = onFilm(), k = proj.clips.indexOf(c), stay = !!proj.clips[k + 1]?.gap; now.splice(k, 1); if (!stay) for (let i = k; i < now.length; i++) now[i].u -= L.len; layFilm(now); } c.u = L.at; c.row = row; proj.over.push(c); clipSel = { row: 'o', id: c.id }; }
  } else { let s = c; if (L.linked) { const r = splitSound([L.id]); s = proj.sounds.find(q => q.row === r); } s.u = L.at; s.row = row; clipSel = { row: 's', id: s.id }; }
  proj.order = order; if (L.film) adopt(c, L.at); touched(); planKey = ''; settle1(); const also = L.film ? reelIn() : ''; refront(); ui(); toast((L.film ? (row === L.from ? 'Moved. The effects on it went along.' : `Moved to ${to.row ? 'that row' : 'a row of its own'}. Its effects went along.`) : L.linked ? 'Split off from the video, with its edits.' : `Moved${to.row === L.from || to.same ? '' : to.row ? ' to that row' : ' to a row of its own'}, with its edits.`) + also, true);
}
function keepWith(c) { // an effect that also covers clips next to this one is cut, so its part can go along
  for (const d of [...proj.items]) {
    if (placeless(d) || d.from >= c.b - 1e-3 || d.to <= c.a + 1e-3) continue; const others = vclips().filter(q => q.id !== c.id && q.b > d.from + 1e-3 && q.a < d.to - 1e-3); if (!others.length) continue;
    const cut = t => { const k = JSON.parse(JSON.stringify(d)); k.id = newId(); k.n = nextNo(k); return k; }; if (d.to > c.b + 1e-3) { const k = cut(); k.from = c.b; d.to = c.b; proj.items.splice(proj.items.indexOf(d) + 1, 0, k); tidy(k); }
    if (d.from < c.a - 1e-3) { const k = cut(); k.to = c.a; d.from = c.a; proj.items.splice(proj.items.indexOf(d), 0, k); tidy(k); } tidy(d); smoothed.delete(d);
  }
}
function relink(clips) { // sound goes back to following its clip
  for (const c of clips) { c.split = false; proj.sounds = proj.sounds.flatMap(s => (added(s) || s.b <= c.a + 1e-3 || s.a >= c.b - 1e-3 ? [s] : [[s.a, c.a], [c.b, s.b]].filter(([x, y]) => y - x > 0.02).map(([x, y]) => ({ ...s, id: newId(), a: x, b: y, u: s.u + x - s.a })))); }
}
function reelIn() { // the video got shorter: sound left past its end comes back in, so it can still be heard and picked up
  const E = total(); let n = 0; for (const s of [...proj.sounds].sort((a, b) => a.u - b.u)) { if (s.u < E - 0.05) continue; s.u = Math.max(0, E - (s.b - s.a)); n++; if (!roomOn(piecesOn(s.row).filter(q => q.id !== s.id), s.u, s.b - s.a)) { const l = groups(), r = 's:' + newId(); l.splice(l.indexOf(s.row) + 1, 0, r); s.row = r; proj.order = l; } } if (n) touched(); return n ? ' The sound after the end moved in with it.' : '';
}
function refront() { // with nothing selected on a clip that's behind another, the screen shows what's in front
  if (!proj.over.length || !video.paused || phase !== 'idle') return; const u = uOf(T), t = tOf(u); if (clipOf(t)?.id !== clipOf(T)?.id) seek(t);
}
/* Moving whole rows: drag one by its name. Between two rows it changes the order, on top of a row it joins that row if there's room. */
let rowPull = null;
$('glAll').addEventListener('pointerdown', e => {
  if (e.button || !ready || busyNow() || writing || e.target.closest('.plus,.pen')) return; const fx = e.target.closest('.gr'), g = e.target.closest('.gg'); if (!g || (!fx && !e.target.closest('.gl'))) return; rowPull = { id: e.pointerId, x: e.clientX, y: e.clientY, g: g.dataset.g, fx: fx?.dataset.row, moved: false };
});
addEventListener('pointermove', e => {
  const p = rowPull; if (!p || e.pointerId !== p.id) return; const dy = e.clientY - p.y; if (!p.moved) { if (Math.abs(dy) < 6) return; p.moved = true; video.pause(); document.body.classList.add('lifting'); const gg = $('glGroups').querySelector(`[data-g="${p.g}"]`); p.el = p.fx ? gg.querySelector(`.gr[data-row="${p.fx}"]`) : gg; p.lane = $('groups').querySelector(p.fx ? `[data-g="${p.g}"] .track[data-row="${p.fx}"]` : `[data-g="${p.g}"]`); p.sib = p.fx ? [...gg.querySelectorAll('.gr')] : [...$('glGroups').children]; p.box = p.sib.map(q => { const r = q.getBoundingClientRect(); return { top: r.top, h: r.height, head: (q.querySelector('.ga') || q).getBoundingClientRect() }; }); p.lanes = p.fx ? [...p.lane.parentElement.children] : [...$('groups').children]; p.k = p.sib.indexOf(p.el); p.el.classList.add('pulled'); p.lane.classList.add('pulled'); }
  e.preventDefault(); const y = e.clientY; p.join = null; let at = p.box.filter((b, i) => i !== p.k && y > b.top + b.h / 2).length;
  if (!p.fx) { const j = p.box.findIndex((b, i) => i !== p.k && y > b.head.top + b.head.height * 0.22 && y < b.head.top + b.head.height * 0.78 && isVideo(p.sib[i].dataset.g) === isVideo(p.g)); if (j >= 0) p.join = p.sib[j].dataset.g; } p.at = at;
  const h = p.box[p.k].h + 6; p.sib.forEach((q, i) => { const o = i - (i > p.k), shift = i === p.k ? dy : p.join ? 0 : i > p.k && o < at ? -h : i < p.k && o >= at ? h : 0; q.style.translate = p.lanes[i].style.translate = `0 ${shift}px`; q.classList.toggle('into', p.sib[i].dataset.g === p.join && !p.fx); p.lanes[i].classList.toggle('into', p.sib[i].dataset.g === p.join && !p.fx); });
  if (p.join) toast(joinable(p.g, p.join) ? `Let go to put everything on ${nameOfRow(p.join)}.` : `They’d overlap, so it goes right ${isVideo(p.g) ? 'above' : 'below'} ${nameOfRow(p.join)}.`); else $('toast').hidden = true;
}, { passive: false });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => {
  const p = rowPull; if (!p || e.pointerId !== p.id) return; rowPull = null; if (!p.moved) return; for (const q of [...p.sib, ...p.lanes]) { q.style.translate = ''; q.classList.remove('pulled', 'into'); } document.body.classList.remove('lifting'); $('toast').hidden = true; addEventListener('click', x => x.stopPropagation(), { capture: true, once: true }); setTimeout(() => dispatchEvent(new Event('click')), 0);
  if (n !== 'pointerup') return ui(); if (p.join) return joinRows(p.g, p.join); if (p.at === p.k) return ui(); lastKey = ''; commit();
  if (p.fx) { const rows = p.sib.map(q => q.dataset.row); rows.splice(p.at, 0, rows.splice(p.k, 1)[0]); const mine = proj.items.filter(d => rows.includes(d.row)), slots = mine.map(d => proj.items.indexOf(d)), next = rows.flatMap(r => mine.filter(d => d.row === r)), sel = doc; slots.forEach((i, k) => { proj.items[i] = next[k]; }); proj.sel = proj.items.indexOf(sel); }
  else { const l = groups(); l.splice(p.at, 0, l.splice(p.k, 1)[0]); proj.order = l; }
  clearRows(); touched(); refront(); ui(); toast(p.fx ? 'Moved. Things lower down lie on top.' : isVideo(p.g) && proj.over.length ? 'Moved, with its effects. The highest video row is in front.' : 'Moved, with everything on it.', true);
});
function joinable(a, b) { // can everything on row a sit on row b, at the times it has now?
  const l = piecesOn(b); return piecesOn(a).every(p => roomOn(l, p.u, p.b - p.a));
}
function joinRows(a, b) {
  lastKey = ''; commit(); const l = groups(); const name = proj.names[a];
  if (!joinable(a, b)) { l.splice(l.indexOf(a), 1); l.splice(l.indexOf(b) + (isVideo(a) ? 0 : 1), 0, a); proj.order = l; clearRows(); touched(); refront(); ui(); return toast(`They’d overlap on one row, so it’s right ${isVideo(a) ? 'above' : 'below'} it now.`, true); }
  if (isVideo(a)) { if (a === 'v') [a, b] = [b, a]; if (b === 'v') { const more = listV(a).map(c => ({ c, u: c.u })); proj.over = proj.over.filter(c => c.row !== a); layFilm([...onFilm(), ...more].sort((p, q) => p.u - q.u)); } else for (const c of listV(a)) c.row = b; }
  else { if (isL(a) && !isL(b)) [a, b] = [b, a]; if (isL(a)) { const r = splitSound(linked().filter(p => p.row === a).map(p => p.id)); for (const s of proj.sounds) if (s.row === r) s.row = b; } for (const s of proj.sounds) if (s.row === a) s.row = b; }
  proj.names[b] ||= name; if (!proj.names[b]) delete proj.names[b]; clipSel = null; clearRows(); touched(); refront(); ui(); toast('They share a row now, with all their edits.', true);
}
/* Names. A row without one of its own is just Video or Audio, with its files listed under it. */
const clipNo = m => proj.media.filter(o => (o.kind === 'audio') === (m.kind === 'audio')).indexOf(m) + 1, pictures = () => proj.media.filter(m => m.kind !== 'audio').length;
const codeOf = m => (m.kind === 'audio' ? 'A' : 'V') + clipNo(m);
const sourcesOf = row => [...new Set([...piecesOn(row)].sort((a, b) => a.u - b.u).map(p => homeOf(p.a)))];
const nameOfRow = row => proj.names[row] || (isVideo(row) ? 'Video' : 'Audio');
let naming = null;
function rename(row, el) { // row = a row of clips or sound, or a row of effects
  const l = !groups().includes(row) && proj.items.filter(d => d.row === row && !placeless(d)), r = el.getBoundingClientRect(), n = $('namer'); naming = { row, l }; $('newName').value = l ? l[0]?.name || '' : proj.names[row] || ''; $('newName').placeholder = l ? title(l[0]) : isVideo(row) ? 'Video' : 'Audio'; $('namerIc').setAttribute('href', '#i-' + (l ? l[0].kind : isVideo(row) ? 'clip' : 'loud')); n.hidden = false; n.style.left = clamp(r.left, 8, innerWidth - n.offsetWidth - 8) + 'px'; n.style.top = clamp(r.top - 6, 8, innerHeight - n.offsetHeight - 8) + 'px'; $('newName').focus(); $('newName').select();
}
function named(ok) {
  const m = naming; if (!m) return; naming = null; $('namer').hidden = true; const v = $('newName').value.trim().slice(0, 60); if (!ok) return; const was = m.l ? m.l[0]?.name || '' : proj.names[m.row] || ''; if (v === was) return; commit();
  if (m.l) for (const d of m.l) { if (v) d.name = v; else delete d.name; } else if (v) proj.names[m.row] = v; else delete proj.names[m.row]; clearRows(); touched(); ui();
}
$('newName').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); named(true); } if (e.key === 'Escape') named(false); }); $('newName').addEventListener('blur', () => named(true)); $('namer').addEventListener('submit', e => { e.preventDefault(); named(true); });
/* ---------- Highlighting several effects at once ---------- */
const marked = new Set(); let boxing = false; // ids of effects, or 'vol:' and a file for a volume change
const pruneMarks = () => { for (const k of marked) if (k.startsWith('vol:') ? !proj.media.some(m => 'vol:' + m.id === k && !flatM(m)) : !proj.items.some(d => d.id === k)) marked.delete(k); return marked.size; };
const markOf = l => (l.dataset.vol ? 'vol:' + l.dataset.vol : proj.items[+l.dataset.i]?.id);
function dragBox(e) {
  const L = $('lanes'), r = L.getBoundingClientRect(), b = $('box'); if (e.clientY < r.top + 10) L.scrollTop -= 8; else if (e.clientY > r.bottom - 10) L.scrollTop += 8;
  const y0 = press.y + press.scroll - L.scrollTop, x0 = clamp(press.x, r.left, r.right), x1 = clamp(e.clientX, r.left, r.right), y1 = clamp(e.clientY, r.top, r.bottom), q = { l: Math.min(x0, x1), r: Math.max(x0, x1), t: Math.min(y0, y1), b: Math.max(y0, y1) }, top = Math.max(q.t, r.top);
  b.hidden = false; Object.assign(b.style, { left: q.l + 'px', top: top + 'px', width: q.r - q.l + 'px', height: Math.max(0, Math.min(q.b, r.bottom) - top) + 'px' }); marked.clear(); for (const k of press.kept) marked.add(k);
  for (const l of $('groups').querySelectorAll('.lane')) if ([...l.querySelectorAll('.span')].some(s => { const z = s.getBoundingClientRect(); return z.left < q.r && z.right > q.l && z.top < q.b && z.bottom > q.t; })) marked.add(markOf(l)); showMarks(); coach();
}
function showMarks() { for (const l of $('groups').querySelectorAll('.lane')) l.classList.toggle('marked', marked.has(markOf(l))); document.body.classList.toggle('marking', marked.size > 0); }
function dropMarked() {
  const n = pruneMarks(); if (!n || busyNow()) return; lastKey = ''; commit(); video.pause(); for (const k of marked) if (k.startsWith('vol:')) proj.media.find(m => 'vol:' + m.id === k).level = freshLevel(); proj.items = proj.items.filter(d => !marked.has(d.id)); marked.clear(); pick(-1); touched(); ui(); toast(`Deleted ${n === 1 ? 'one effect' : n + ' effects'}.`, true);
}
$('boxSel').onclick = () => { boxing = !boxing; if (boxing) { video.pause(); pick(-1); ticks.clear(); } else marked.clear(); ui(); }; $('dropMarks').onclick = dropMarked;
// Parts show as shaded stretches with a divider between them. The one being edited is outlined.
function drawCuts(el, d, on, g) {
  const parts = (d.parts || []).map((p, i) => ({ i, a: Math.max(d.from, partStart(d, i)), b: Math.min(d.to, partEnd(d, i)) })).filter(p => p.b > p.a + 0.01), out = [], put = (tag, a, b, attr, html = '') => { for (const s of seg(a, b, g)) out.push(`<${tag} ${attr} style="left:${wide(s.u)};width:${tag === 'q' ? `max(8px,${wide(s.b - s.a)})` : wide(s.b - s.a)}" data-a="${a}" data-b="${b}">${html}</${tag}>`); };
  parts.forEach((p, j) => put('b', p.a, p.b, `class="${j % 2 ? 'alt' : ''}${on && p.i === d.part ? ' now' : ''}"`));
  parts.slice(1).forEach((p, j) => { if (clipAt(p.a) >= 0) out.push(`<i class="pt" data-p="${p.i}" ${on ? `role="slider" tabindex="0" aria-label="Part ${j + 2} starts" aria-valuemin="0" aria-valuemax="${total().toFixed(1)}" aria-valuenow="${uOf(p.a).toFixed(1)}" aria-valuetext="${when(p.a)}"` : ''} style="left:${pc(p.a)}"></i>`); });
  if (!placeless(d)) { for (const h of holesOf(d)) put('q', h.a, h.b, `class="gap${h.g[3]?.ok ? ' ok' : ''}${on && T >= h.a && T <= h.b ? ' now' : ''}" data-tip="Out of sight here, so it’s off. Click to fill it in."`); for (const h of guesses(d)) put('q', h.a, h.b, `class="gap kept${on && T >= h.a && T <= h.b ? ' now' : ''}" data-tip="No clear view here, so this part is a guess. Click it to check it, or to turn it off."`, (h.b - h.a) * S() - (h.b > d.to - 32 / S() ? 32 : 0) > 58 ? '<u>Guess</u>' : (h.b - h.a) * S() - (h.b > d.to - 32 / S() ? 32 : 0) > 16 ? '<u>?</u>' : ''); }
  const html = out.join(''); if (el.dataset.h === html) return; const f = el.contains(document.activeElement) ? document.activeElement.dataset.p : null; el.dataset.h = html; el.innerHTML = html; if (f != null) el.querySelector(`.pt[data-p="${f}"]`)?.focus({ preventScroll: true });
}
const thumbs = new Map(); let thumbJob = 0, filmAt = 0;
function film() { if (!filmAt) filmAt = requestAnimationFrame(() => { filmAt = 0; paintFilm(); }); }
function canvasOn(c) { // only what's in view is drawn, however far it's zoomed in
  const v = $('tl'), r = Math.min(2, devicePixelRatio || 1), full = inner(), w = Math.min(full, v.clientWidth), off = clamp(v.scrollLeft - 14, 0, Math.max(0, full - w)), h = c.clientHeight; c.style.left = off + 'px'; c.style.width = w + 'px';
  if (c.width !== Math.round(w * r)) c.width = Math.round(w * r); if (c.height !== Math.round(h * r)) c.height = Math.round(h * r); const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return { g, w, h, off, r };
}
function paintFilm() {
  if (!ready) return; const s = S(), tw = Math.max(24, 52 * W / H), step = tw / s, miss = [], many = proj.clips.length + proj.over.length > 1;
  for (const e of $('groups').querySelectorAll('.vgrp')) {
    const cv = e.querySelector('.strip'); if (!cv.clientHeight) continue; const { g, w, h, off } = canvasOn(cv), l = vclips().filter(c => c.row === e.dataset.g), tw = Math.max(24, h * W / H), step = tw / s;
    l.forEach((c, i) => {
      const x0 = c.u * s - off, x1 = x0 + (c.b - c.a) * s; if (x1 < 0 || x0 > w) return; g.save(); g.beginPath(); g.roundRect(x0 + (many && i ? 1 : 0), 0, Math.max(1, x1 - x0 - (many ? 1 : 0) - (many && i ? 1 : 0)), h, many ? 7 : 0); g.clip(); g.fillStyle = '#5b606c'; g.fillRect(x0, 0, x1 - x0, h);
      for (let k = Math.floor((c.a + Math.max(0, -x0) / s) / step); ; k++) {
        const x = x0 + (k * step - c.a) * s; if (x > Math.min(w, x1)) break; const t = clamp((k + 0.5) * step, lo(c.a), hi(c.a) - 0.05), f = Math.round(t * 30); let im = thumbs.get(f);
        if (!im) { miss.push(f); for (const [q, o] of thumbs) if (Math.abs(q - f) < Math.min(step * 45, 150) && (!im || Math.abs(q - f) < Math.abs(im.f - f))) im = o; }
        if (im) g.drawImage(im, x, 0, tw + 0.5, h);
      }
      g.restore();
    });
  }
  paintWaves(); if (miss.length && !paintFilmOnly) loadThumbs(miss, tw, 52);
}
async function loadThumbs(list, tw, h) {
  const me = ++thumbJob, id = loadId; await new Promise(r => setTimeout(r, 60)); if (me !== thumbJob) return;
  try {
    const r = Math.min(2, devicePixelRatio || 1), sorted = [...new Set(list)].sort((a, b) => a - b); let drawn = performance.now();
    for (const M of proj.media) { const all = sorted.filter(f => homeOf(f / 30) === M); if (!all.length || M.kind === 'audio') continue; let i = 0;
    const m = M.kind === 'video' && (await reader(M)); if (id !== loadId || (m && !(await m.track.canDecode()))) continue;
    for await (const s of m ? new m.MB.VideoSampleSink(m.track).samplesAtTimestamps(all.map(f => f / 30 - M.off)) : all.map(() => files.get(M.id).pic)) {
      const f = all[i++]; if (s) { const c = document.createElement('canvas'); c.width = Math.round(tw * r); c.height = Math.round(h * r); paintSource(c.getContext('2d'), s, c.width, c.height, f / 30); s.close?.(); c.f = f; thumbs.set(f, c); }
      if (id !== loadId || me !== thumbJob) return; if (performance.now() - drawn > 160) { drawn = performance.now(); paintAgain(); }
    } }
    while (thumbs.size > 500) thumbs.delete(thumbs.keys().next().value); paintAgain();
  } catch (e) { console.warn('No filmstrip:', e); }
}
let paintFilmOnly = false; const paintAgain = () => { paintFilmOnly = true; paintFilm(); paintFilmOnly = false; };
// Each sound as a wave, as loud as it will be in the saved video. Silenced parts are shaded.
function paintWaves() {
  if (!ready) return; const s = S();
  for (const el of $('groups').querySelectorAll('.atrack[data-row]')) {
    const l = audioRows().find(r => r[0] === el.dataset.row)?.[1]; if (!l) continue; const { g, w, h, off } = canvasOn(el.querySelector('canvas')), cols = [...el.querySelectorAll('.clip')].map(c => getComputedStyle(c).color), ink = getComputedStyle(el).color;
    l.forEach((p, i) => {
      const peaks = files.get(homeOf(p.a).id)?.peaks, x0 = Math.max(0, p.u * s - off), x1 = Math.min(w, (p.u + p.b - p.a) * s - off), n = Math.max(1, 3 / s * 100 | 0), base = lo(p.a); if (x1 <= x0) return; const mid = h / 2;
      g.fillStyle = cols[i] || ink;
      for (let x = Math.ceil(x0 / 3) * 3; x < x1 - 2; x += 3) {
        const u = (x + off) / s, t = p.a + u - p.u, k = hushed(t) ? 0 : gainAt(u, p); let v = 0; if (peaks) for (let j = 0; j < n; j++) v = Math.max(v, peaks[((t - base) * 100 | 0) + j] || 0); const raw = Math.min(1, v ** 1.3) * (h - 10), y = Math.min(h - 6, raw * k);
        if (k < 0.97) { g.globalAlpha = 0.22; g.fillRect(x, mid - raw / 2, 2, Math.max(1, raw)); } g.globalAlpha = 1; if (k > 0.01) g.fillRect(x, mid - y / 2, 2, Math.max(1, y));
      }
      if (!flatM(homeOf(p.a)) || (tuning && theSound()?.id === p.id)) { g.beginPath(); for (let x = x0; x <= x1; x += 2) g.lineTo(x, h - 4 - levelAt(clamp(p.a + (x + off) / s - p.u, p.a, p.b - 1e-3)) / 2 * (h - 8)); g.lineWidth = 1.75; g.lineJoin = 'round'; g.strokeStyle = ink; g.stroke(); } // the volume line: halfway up is as recorded
      const shade = (a, b) => { const xa = Math.max(x0, a * s - off), xb = Math.min(x1, b * s - off); if (xb - xa < 1) return; g.save(); g.beginPath(); g.rect(xa, 1, xb - xa, h - 2); g.clip(); g.fillStyle = ink; g.globalAlpha = 0.1; g.fillRect(xa, 0, xb - xa, h); g.globalAlpha = 0.28; g.lineWidth = 1; g.strokeStyle = ink; g.beginPath(); for (let x = Math.floor((xa - h) / 7) * 7; x < xb; x += 7) { g.moveTo(x, h); g.lineTo(x + h, 0); } g.stroke(); g.restore(); };
      for (const d of proj.items) if (d.kind === 'sound') { const a = Math.max(d.from, p.a), b = Math.min(d.to, p.b); if (b > a) shade(p.u + a - p.a, p.u + b - p.a); }
      if (!added(p)) for (const q of proj.sounds) if (added(q) && q.mode === 'replace') { const a = Math.max(q.u, p.u), b = Math.min(q.u + q.b - q.a, p.u + p.b - p.a); if (b > a) shade(a, b); }
    });
  }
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
  video.pause(); pick(-1); sizing = tuning = false;
  if (kind === 'image' && !pic) { ui(); return openPics(); }
  toolPic = pic || ''; tool = kind; ui();
}
// Sound and captions have no spot on the video, so they're added straight away.
function addNow(kind, how) {
  if (!ready || phase === 'following' || phase === 'recording') return;
  closeMenu(); video.pause();
  if (kind === 'captions' && hasCaptions()) { pick(proj.items.indexOf(hasCaptions())); return ui(); }
  const on = kind === 'sound' && theSound(); if (kind === 'sound' && !on) return toast('There’s no sound here yet. Add music or a recording first.');
  commit(); if (phase === 'armed') phase = 'idle';
  const d = fresh(kind, dur); d.n = nextNo(d); d.row = d.id; d.hue = 0;
  if (kind === 'sound') { d.how = how || 'mute'; d.from = Math.min(sAt(uOf(T), on), on.b - 0.1); d.to = Math.max(d.from + 0.1, Math.min(on.b, d.from + Math.max(1, total() / 14))); } else Object.assign(d, { to: proj.media.length > 1 ? 1e9 : dur, font: 1, size: 0.075, color: '#ffffff', behind: 'edge', back: '#000000', edge: 0.2 });
  proj.items.push(d); pick(proj.items.length - 1); touched(); ui(); if (kind === 'captions') loadFont();
}
const nextNo = d => Math.max(0, ...proj.items.filter(o => (d.face ? o.face : o.kind === 'image' === (d.kind === 'image') && o.kind === 'zoom' === (d.kind === 'zoom') && o.kind === 'sound' === (d.kind === 'sound') && o.invert === d.invert && boxy(o) === boxy(d) && !o.face)).map(o => o.n)) + 1;
function place(kind, b) {
  if (isDark(T) && kind !== 'text' && kind !== 'image') { tool = pen = null; ui(); return toast('It’s only black here, so there’s nothing to hide or zoom in on.'); }
  commit(); tool = pen = null;
  const d = fresh(kind === 'focus' ? 'blur' : kind, dur); if (kind === 'focus') { d.invert = true; d.level = 5; }
  d.n = nextNo(d); d.at = T; d.row = d.id; d.hue = newHue(d); d.from = T > lo(T) + 0.12 && T < hi(T) - 0.12 ? stampAt(T) : lo(T); d.to = hi(T); if (isDark(T)) { d.still = true; d.aim = false; } // starts at the moment you're looking at
  const host = cover(d) && !d.invert && proj.items.find(o => cover(o) && !o.invert && lit(T, o) && gapAt(T, o) && !gapAt(T, o)[2]), hole = host && gapAt(T, host); // unless another cover has a gap here: then it fills that
  if (hole) { d.row = host.row; d.hue = host.hue; d.from = stampAt(Math.max(lo(T), hole[0]), 1); d.to = Math.max(d.from + F1(), stampAt(Math.min(hi(T), hole[1]), 1)); toast(`Set to fill the gap in ${title(host)}.`, false, ['Let it run on', () => { if (!proj.items.includes(d)) return; commit(); d.to = hi(d.from); if (clash(d, d.row)) ownRow(d); touched(); ui(); catchUp(); }]); }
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
    Object.assign(d, { x: at.x, y: at.y, pts: [], seen: [], gaps: [], at: T, from: T > lo(T) + 0.12 && T < hi(T) - 0.12 ? stampAt(T) : lo(T), to: hi(T) }); d.box = { ...d.box, x: s.x, y: s.y, w: L.box.w * z, h: L.box.h * z }; if (label(o)) d.size *= o.grow ? at.s : 1;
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
  if (!box) return; const w = vw(), h = vh(), q = plainBox(); commit();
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
  const m = homeOf(a), { MB, input } = await reader(m), tr = await input.getPrimaryAudioTrack(); if (!tr) throw new Error('this video has no sound');
  const out = new Float32Array(Math.ceil((b - a) * 16000) + 1);
  for await (const { buffer: u, timestamp: t } of new MB.AudioBufferSink(tr).buffers(a - m.off, b - m.off)) {
    if (writing?.stop) break;
    const n = u.numberOfChannels, r = u.sampleRate / 16000, ch = Array.from({ length: n }, (_, c) => u.getChannelData(c)), at = Math.round((t + m.off - a) * 16000), len = Math.floor(u.length / r);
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
  out.forEach((l, i) => { const n = out[i + 1]; l.b = Math.min(l.b + 0.35, n ? n.a : dur, hi(l.a)); if (l.b < l.a + 0.2) l.b = Math.min(hi(l.a), l.a + 0.2); });
  return out;
}
async function writeCaptions() {
  if (writing || busyNow() || doc.kind !== 'captions') return;
  if (!proj.media.some(m => m.sound && m.kind === 'video')) return toast('This video has no sound to turn into captions.');
  const d = doc, id = loadId, me = (writing = { stop: false, say: 'Listening to the video…' }), parts = spans().filter(p => homeOf(p[0]).sound), all = parts.reduce((v, p) => v + p[1] - p[0], 0), words = []; let done = 0; video.pause(); ui(); let fail = null;
  try {
    for (const [a, b] of parts) {
    if (me.stop || id !== loadId) break; const pcm = await monoSound(a, b), rate = 16000;
    for (let i = 0; i < pcm.length && !me.stop && id === loadId;) {
      let e = Math.min(pcm.length, i + 27 * rate);
      if (e < pcm.length) { // cut at the quietest moment nearby, so no word is chopped in half
        let low = 1e9, at = e; for (let j = e - 6 * rate; j < e; j += 800) { let v = 0; for (let k = j; k < j + 1600; k += 4) v += pcm[k] * pcm[k]; if (v < low) { low = v; at = j + 800; } } e = at;
      }
      let loud = 0; for (let j = i; j < e; j += 8) loud += pcm[j] * pcm[j];
      if (Math.sqrt(loud / ((e - i) / 8 || 1)) > 0.0015) {
        const got = await hear(pcm.slice(i, e)), t0 = a + i / rate, text = got.map(w => w.s).join('');
        const sound = /^[\s([♪*]*(music|applause|laughter|silence|blank_audio|sound|cheering)?[\s\]).♪*]*$/i.test(text); // it writes things like [Music] when nobody speaks
        if (!sound) for (const w of got) if (w.a != null) words.push({ s: w.s, a: Math.min(b, t0 + w.a), b: Math.min(b, t0 + (w.b ?? w.a + 0.3)) });
      }
      i = e; me.say = `Writing captions, ${Math.round((done + i / rate) / all * 100)}%`; coach(); progress = (done + i / rate) / all;
    }
    done += b - a; }
  } catch (x) { fail = x; console.error(x); }
  writing = null; if (id !== loadId) return;
  if (words.length && proj.items.includes(d)) { commit(); d.lines = intoLines(words); touched(); }
  ui(); toast(fail ? 'Captions stopped: ' + fail.message + '.' : words.length ? `Wrote ${d.lines.length} line${d.lines.length === 1 ? '' : 's'}. Check the words: names and noisy parts can be wrong.` : 'No clear speech was found. You can type captions yourself.');
}
function addLine() {
  commit(); video.pause(); const n = doc.lines.find(l => l.a > T + 0.05), here = doc.lines.find(l => T >= l.a && T < l.b); if (here) here.b = Math.max(here.a + 0.1, T);
  const l = { a: Math.min(T, hi(T) - 0.2), b: Math.min(hi(T), n ? n.a : dur, T + 2.5), s: '' }; doc.lines.push(l); doc.lines.sort((x, y) => x.a - y.a); lineSel = doc.lines.indexOf(l); touched(); ui(); $('capList').children[lineSel]?.querySelector('textarea').focus();
}
let capKey = '';
function capUi() {
  const key = doc.lines.map(l => l.a.toFixed(2) + l.b.toFixed(2)).join() + doc.id;
  if (key !== capKey) { capKey = key; $('capList').innerHTML = doc.lines.map((l, i) => `<li data-i="${i}"><button class="when">${when(l.a)}</button><textarea rows="2" aria-label="Caption at ${when(l.a)}"></textarea><button class="lbin" aria-label="Delete this line"><svg class="ic"><use href="#i-bin"/></svg></button></li>`).join(''); }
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
  video.pause(); phase = 'idle'; pick(-1); sizing = tuning = false; phase = 'following'; progress = 0;
  const me = (job = { stop: false }), id = loadId, parts = spans(), a = parts[0][0], b = parts[parts.length - 1][1], k = Math.min(3, 640 / Math.max(W, H)), canvas = document.createElement('canvas'), show = live.getContext('2d'), home = T;
  finding = { found: 0, boxes: [] }; ui(); let painted = 0, fail = null;
  const covered = (t, img, d) => proj.items.some(o => { if (!cover(o) || o.invert || !shown(t, o)) return false; const q = textAt(t, o), z = o.grow ? q.s : 1, l = lookAt(t, o).box; return People.share({ x: q.x * img.width, y: q.y * img.height, w: l.w * img.width * z, h: l.h * img.height * z }, d) > 0.7; }); // already hidden by something
  const crews = new Map(); let people = null, before = 0; const all = parts.reduce((v, p) => v + p[1] - p[0], 0);
  try {
    for (const [p, q] of parts) { const m = homeOf(p); if (me.stop || id !== loadId) break; people = crews.get(m); if (!people) crews.set(m, (people = new People(detect, covered)));
    for await (const f of frames(p, q + 0.5 / fps, k, canvas)) {
      if (me.stop || id !== loadId) break;
      await people.see(f); const { t, img } = f;
      if (performance.now() - painted > 40) {
        painted = performance.now(); T = t; progress = clamp((before + t - p) / Math.max(0.01, all), 0, 1); finding.found = [...crews.values()].reduce((v, c) => v + c.all.filter(o => o.hits > 1).length, 0);
        finding.boxes = people.on.map(c => { const q = people.here(c); return { x: q.x / img.width, y: q.y / img.height, w: q.w * 1.3 / img.width, h: q.h * 1.4 / img.height }; });
        live.width = canvas.width; live.height = canvas.height; show.drawImage(canvas, 0, 0); live.hidden = false; coach(); coachBar(); showTime(); draw(); await breathe();
      }
    } before += q - p; }
  } catch (e) { fail = e; console.error(e); }
  live.hidden = true; finding = null; if (id !== loadId) return;
  phase = 'idle'; job = null;
  const good = [...crews.values()].flatMap(c => c.finish()), iw = Math.round(W * k), ih = Math.round(H * k);
  if (good.length) {
    commit();
    for (const c of good) {
      const d = fresh('pixelate', dur), e = 1 / fps, t0 = c.pts[0].t, t1 = c.pts[c.pts.length - 1].t; d.face = true; d.level = 8; d.n = nextNo(d); d.aim = true; d.row = d.id; d.hue = newHue(d);
      d.box = { x: 0, y: 0, w: c.w * 1.35 / iw, h: c.h * 1.45 / ih };
      d.pts = c.pts.map(q => ({ t: q.t, x: q.x / iw, y: (q.y - c.h * q.s * 0.06) / ih, s: q.s, ...(q.j ? { j: 1 } : {}) })); d.seen = d.pts.map(q => ({ ...q })); d.x = d.box.x = d.pts[0].x; d.y = d.box.y = d.pts[0].y; d.gaps = c.gaps;
      const A = lo(t0), E = hi(t0), mine = parts.filter(p => homeOf(p[0]) === homeOf(t0)), a1 = mine[0][0], b1 = mine[mine.length - 1][1]; d.from = t0 - a1 < e * 1.5 ? A : Math.max(A, t0 - e * 0.5); d.to = b1 - t1 < e * 2.5 && !me.stop ? E : Math.min(E, t1 + e * 1.5); d.from = stampAt(d.from); d.to = stampAt(d.to); if (d.to - d.from < 0.1) d.to = Math.min(E, d.from + 0.1), d.from = Math.min(d.from, d.to - 0.05);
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
  const b = kind === 'text' ? { w: 0.36, h: 0.14 } : kind === 'image' ? { w: 0.26 * H / W, h: 0.26 } : plainBox(), w = vw(), h = vh(); let best = null;
  const V = seen4(); for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) {
    const x = V.x0 / w + (b.w / 2 + 0.03 + (0.94 - b.w) * i / 6) * (V.x1 - V.x0) / w, y = V.y0 / h + (b.h / 2 + 0.03 + (0.94 - b.h) * j / 6) * (V.y1 - V.y0) / h; let v = Math.hypot(x - 0.5, y - 0.5) * 0.01;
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
$('allObj').onclick = () => { phase = 'idle'; tuning = false; pick(-1); ui(); }; $('unlink2').onclick = () => $('unlink').onclick(); $('cropThis').onclick = () => { const p = picked(); if (!p || !isClip(p) || busyNow()) return; video.pause(); const c = p.c; if (T < c.a || T >= c.b) seek(c.a + 0.001); clipSel = null; sizing = true; tuning = false; cropPart = several(); fit(); ui(); };
$('rail').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.add; if (k === 'hide') return openMenu(); if (k === 'clip') { closeMenu(); return pickMedia('clip'); } if (k === 'size') { closeMenu(); video.pause(); if (phase === 'armed') phase = 'idle'; tool = pen = null; const on = sizing; pick(-1); tuning = false; sizing = !on; return ui(); } if (k === 'sound') { closeMenu(); tool = pen = null; if (phase === 'armed') phase = 'idle'; const on = tuning && !picked(); pick(-1); sizing = false; tuning = !on; return ui(); } if (k === 'captions') addNow(k); else if (k) choose(k); });
const closeMenu = () => { $('menu').hidden = true; $('hideBtn').setAttribute('aria-expanded', 'false'); };
function openMenu() { const m = $('menu'), on = m.hidden; if (!on) return closeMenu(); const b = $('hideBtn').getBoundingClientRect(); m.hidden = false; $('hideBtn').setAttribute('aria-expanded', 'true'); const side = innerWidth > 899; m.style.left = clamp(side ? b.right + 12 : b.left - 60, 8, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = clamp(side ? b.top - 40 : b.top - m.offsetHeight - 10, 8, innerHeight - m.offsetHeight - 8) + 'px'; m.style.setProperty('--ox', side ? '0' : b.left + b.width / 2 - m.offsetLeft + 'px'); m.style.setProperty('--oy', side ? b.top + b.height / 2 - m.offsetTop + 'px' : '100%'); m.querySelector('button').focus({ preventScroll: true }); }
$('menu').addEventListener('click', e => { const k = e.target.closest('button')?.dataset.add; closeMenu(); if (k === 'faces') coverFaces(); else if (k) choose(k); });
addEventListener('pointerdown', e => { if (!$('menu').hidden && !e.target.closest('#menu,#hideBtn')) closeMenu(); }, true);
$('row').addEventListener('change', e => toRow(e.target.value));
$('dup').onclick = $('dupe').onclick = () => copyAt(proj.sel);
$('del').onclick = $('bin').onclick = () => { if (picked()) return dropClip(); remove(); over.focus({ preventScroll: true, focusVisible: false }); };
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
  $('partSay').textContent = n > 1 ? `Part ${i + 1} of ${n}, ${when(Math.max(doc.from, partStart(doc, i)))} to ${when(Math.min(doc.to, partEnd(doc, i)))}.` : scope === 'here' ? 'Pause anywhere and change its angle, size or style. The change starts there.' : 'Changes to its angle, size or style apply from start to end.';
  $('rowGlide').hidden = $('partDrop').hidden = !i; $('partBtns').hidden = n < 2; for (const b of $('glide').children) b.setAttribute('aria-pressed', (b.dataset.v === 'cut') === !!doc.parts?.[i].cut);
}
const can0 = () => proj.items.filter(d => !placeless(d));
let nearDoc = null; // an effect belongs to its clip: moving the line to another clip lets go of it, and picking it brings the line back
function keepClose() {
  if (doc.kind === 'none' || placeless() || !video.paused || phase !== 'idle' || adding || tool || homeOf(T) === homeOf(doc.from)) return void (nearDoc = doc);
  if (doc === nearDoc) return pick(-1); nearDoc = doc; const c = vclips().find(c => c.b > doc.from + 1e-3 && c.a < doc.to - 1e-3); if (c) seek(Math.min(Math.max(c.a, doc.from) + 0.5 / fps, c.b - 0.5 / fps));
}
function ui() {
  if (ready) { keepClose(); refront(); }
  const busy = phase === 'following' || phase === 'recording' || !!writing, c = boxy(), has = doc.kind !== 'none';
  const v = (id, x) => { if ($(id).value !== String(x)) $(id).value = x; };
  for (const k of ['text', 'font', 'color', 'smooth', 'level', 'fill', 'track', 'lead', 'edge', 'backA', 'round', 'pad', 'alpha', 'shade']) v(k, doc[k]);
  v('power', doc.power); $('refind').checked = doc.refind; $('inside').checked = doc.inside !== false; $('invert').checked = doc.invert; v('palpha', doc.alpha); v('pfill', doc.fill);
  v('back2', doc.back); $('grow').checked = doc.grow; $('levelOut').textContent = doc.level;
  for (const r of document.querySelectorAll('#panel input[type=range]')) r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%');
  showTurn(); showSize(); partUi();
  for (const b of $('styles').children) b.setAttribute('aria-pressed', !!(b.dataset.k === 'bold' ? doc.bold ?? !!FONTS[doc.font][4] : doc[b.dataset.k]));
  $('text').style.fontFamily = `"${FONTS[doc.font][1]}", system-ui`; $('rowEdge').hidden = doc.behind !== 'edge'; for (const i of ['rowBackA', 'rowRound', 'rowPad']) $(i).hidden = doc.behind !== 'box'; $('rowShade').hidden = doc.shadow === 'none';
  $('wipe').hidden = proj.items.length < 2 || has || tuning || sizing || !!picked(); $('allFaces').hidden = !(doc.face && proj.items.filter(o => o.face).length > 1);
  $('ear').hidden = !hasSound; for (const id of ['mode', 'behind', 'align', 'shadow', 'speed', 'kind', 'shape', 'enter', 'leave', 'how', 'spot']) for (const b of $(id).children) { b.setAttribute('aria-pressed', b.dataset.v == doc[id]); b.disabled = busy; }
  $('props').hidden = !has; $('none').hidden = has; $('del').hidden = !has && !(picked() && !(isClip(picked()) && proj.clips.length + proj.over.length < 2)); const pa = picked(), snd = !has && (pa ? !isClip(pa) : tuning), vid = !has && !!pa && isClip(pa); $('kindName').textContent = has ? title(doc) : pa ? (isClip(pa) ? (proj.media.length > 1 ? clipName(homeOf(pa.c.a)) : 'Video') : added(pa.c) ? shortName(homeOf(pa.c.a)) : 'Sound of ' + (proj.media.filter(m => m.kind !== 'audio').length > 1 ? clipName(homeOf(pa.c.a)).toLowerCase() : 'the video')) : tuning ? 'Sound' : sizing ? 'Crop' : 'Effects'; $('soundSec').hidden = !snd; $('clipSec').hidden = !vid; $('list').hidden = !has && (snd || vid || sizing); { const tg = snd || vid ? theSound() : null, back = joined(), off = pa ? pa.row !== 's' && !clipById(pa.c.id)?.split && homeOf(pa.c.a).sound : linked().length > 0;
    for (const id of ['unlink', 'unlink2']) { $(id).hidden = !(back.length || off); $(id).textContent = back.length ? 'Put the sound back with the video' : 'Split the sound from the video'; }
    if (snd) { $('volBox').hidden = $('soundBtns').hidden = !tg; $('volReset').hidden = !tg || flatM(homeOf(tg.a)); $('volOf').textContent = tg ? (added(tg) ? 'of ' + shortName(homeOf(tg.a)) : proj.media.length > 1 || proj.sounds.length ? 'of ' + (proj.media.filter(m => m.kind !== 'audio').length > 1 ? clipName(homeOf(tg.a)).toLowerCase() : 'the video’s own sound') : 'in the video') : ''; if (tg) showLevel(); $('mixBox').hidden = !(pa?.row === 's' && added(pa.c)); if (!$('mixBox').hidden) for (const b of $('mixMode').children) b.setAttribute('aria-pressed', b.dataset.v === (pa.c.mode || 'over')); }
    if (vid) { const m = homeOf(pa.c.a), odd = Math.abs((turnOf(m).q % 2 ? m.h / m.w : m.w / m.h) / (W / H) - 1) > 0.012 && m !== main(); $('clipFile').textContent = m.name; $('fitBox').hidden = !odd; for (const b of $('fitClip').children) b.setAttribute('aria-pressed', b.dataset.v === m.fit); $('clipNote').textContent = m.kind === 'image' ? 'Drag its end on the timeline to change how long it shows.' : `${clock(pa.c.b - pa.c.a)} of ${clock(m.len)} used.`; } }
  $('allObj').hidden = !has && !pa;
  if (!has) { $('hint').hidden = !!proj.items.length || snd || vid || sizing; const both = proj.items.some(d => d.kind === 'sound') && proj.items.some(d => d.kind !== 'sound'), order = proj.items.map((d, i) => [d, i]).sort((a, b) => (a[0].kind === 'sound') - (b[0].kind === 'sound')); $('list').innerHTML = order.map(([d, i], k) => `${proj.items.some(o => o.kind === 'sound') && (!k || (both && (order[k - 1][0].kind === 'sound') !== (d.kind === 'sound'))) ? `<h3>${d.kind === 'sound' ? 'Sound' : 'Visual'}</h3>` : ''}<li data-i="${i}"><button class="pickit ${tone(d)}"><svg class="ic"><use href="#i-${d.invert ? 'focus' : d.kind}"/></svg><span></span><small></small></button><button class="lbin"><svg class="ic"><use href="#i-bin"/></svg></button></li>`).join(''); [...$('list').querySelectorAll('li')].forEach(l => { const d = proj.items[+l.dataset.i]; l.querySelector('span').textContent = title(d); l.querySelector('small').textContent = status(d); l.querySelector('.lbin').setAttribute('aria-label', 'Delete ' + title(d)); }); }
  { const c = has && !placeless() && !isDark(doc.from) && proj.media.filter(m => m.kind !== 'audio').length > 1 && homeOf(doc.from), n = has && doc.kind === 'sound' && homeOf(doc.from); $('onWhat').hidden = !c && !n; if (c || n) { const m = c || n; $('onWhat').className = 'k' + m.hue; $('onWhat').lastElementChild.textContent = c ? 'On ' + clipName(m).toLowerCase() + ', ' + m.name : 'On the sound of ' + (m.kind === 'audio' ? shortName(m) : proj.media.filter(q => q.kind !== 'audio').length > 1 ? clipName(m).toLowerCase() : 'the video'); } }
  $('bin').setAttribute('aria-label', 'Delete ' + title(doc)); document.body.classList.toggle('placing', !!tool);
  $('kindIcon').style.display = has ? '' : 'none'; if (has) $('kindIcon').firstElementChild.setAttribute('href', '#i-' + (doc.invert ? 'focus' : doc.kind));
  $('modeSay').textContent = HOW[doc.mode][+c].replace('cover', doc.kind === 'zoom' ? 'zoom' : 'cover'); const caps = doc.kind === 'captions'; $('textLook').hidden = doc.kind !== 'text' && !caps; $('text').hidden = caps; $('rowTurn1').hidden = caps; $('fxLook').hidden = !label(doc); $('zoomLook').hidden = doc.kind !== 'zoom'; $('soundLook').hidden = doc.kind !== 'sound'; $('capLook').hidden = !caps; $('moveLook').hidden = placeless(); if (caps) capUi();
  $('marksSec').hidden = !marked.size; if (marked.size) { $('kindName').textContent = `${marked.size} highlighted`; $('soundSec').hidden = $('clipSec').hidden = $('list').hidden = $('hint').hidden = $('wipe').hidden = true; } $('boxSel').setAttribute('aria-pressed', boxing); $('boxSel').disabled = !ready || busy; $('shapeSec').hidden = has || !sizing; if (sizing) cropUi();
  $('rowKeep').hidden = !can0().length || !(V().w < 0.999 || V().h < 0.999); const can = proj.items.filter(d => !placeless(d)), ks = can.map(d => d.id + title(d)).join('|') + V().on; if ($('keepOn').dataset.k !== ks) { $('keepOn').dataset.k = ks; $('keepOn').replaceChildren(...[{ id: '', t: 'Nothing, I’ll drag it' }, ...can.map(d => ({ id: d.id, t: title(d) }))].map(o => { const e = document.createElement('option'); e.value = o.id; e.textContent = o.t.slice(0, 40); return e; })); $('keepOn').value = can.some(d => d.id === V().on) ? V().on : ''; }
  { const l = has && !caps ? proj.items.filter((o, i) => o !== doc && mixes(o, doc) && proj.items.findIndex(p => p !== doc && p.row === o.row) === i) : []; $('rowRow').hidden = !l.length; const ks = doc.id + doc.row + l.map(o => o.row + title(o)).join('|'); if ($('row').dataset.k !== ks) { $('row').dataset.k = ks; $('row').replaceChildren(...[{ v: '', t: 'Its own' }, ...l.map(o => ({ v: o.row, t: 'With ' + title(o) }))].map(o => { const e = document.createElement('option'); e.value = o.v; e.textContent = o.t.slice(0, 40); return e; })); } $('row').value = l.some(o => o.row === doc.row) ? doc.row : ''; }
  $('rowInside').hidden = doc.kind !== 'text' || doc.mode !== 'follow'; $('rowRefind').hidden = doc.mode !== 'follow'; $('fitScene').hidden = !scenes.length || placeless(); $('dup').hidden = !has || caps; $('picLook').hidden = doc.kind !== 'image'; $('rowPfill').hidden = doc.pic[0] !== 's'; $('coverLook').hidden = !cover();
  $('rowLevel').hidden = doc.kind === 'block'; $('rowFill').hidden = doc.kind !== 'block'; $('weak').hidden = doc.kind === 'block' || doc.level > 5 || doc.invert;
  $('rowSpeed').hidden = doc.mode !== 'drag'; $('fine').hidden = doc.mode === 'points'; $('rowGrow').hidden = doc.mode !== 'follow'; $('clear').hidden = !doc.pts.length;
  $('clear').disabled = phase !== 'idle'; $('lblBack').hidden = doc.behind === 'none'; $('del').disabled = busy;
  for (const b of $('rail').children) if (b.dataset.add) { b.disabled = !ready || busy || adding; b.setAttribute('aria-pressed', tool === b.dataset.add || (b.dataset.add === 'hide' && (!!finding || ['pixelate', 'blur', 'block', 'focus'].includes(tool))) || (b.dataset.add === 'size' && sizing && !has) || (b.dataset.add === 'sound' && (snd || doc.kind === 'sound'))); }
  const icon = video.paused ? 'play' : 'pause'; if ($('play').dataset.i !== icon) { $('play').dataset.i = icon; $('play').innerHTML = ICON[icon]; $('play').setAttribute('aria-label', icon === 'play' ? 'Play' : 'Pause'); }
  $('play').disabled = !ready || phase !== 'idle'; $('back').disabled = $('fwd').disabled = !ready || phase === 'following' || phase === 'recording';
  $('undo').disabled = !past.length || busy; $('redo').disabled = !future.length || busy; $('save').disabled = !ready || busy;
  refit(); whereUi(); pills(); clipsUi(); lanes(); marks(); lastClock = ''; showTime(); $('zOut').disabled = Z <= 1; coach(); draw();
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
  if (e.key === 'Escape' && phase === 'idle') { if (tool) tool = pen = null; else if (mend?.fix) mend = null; else if (marked.size || boxing) { marked.clear(); boxing = false; } else if (ticks.size) ticks.clear(); else if (doc.kind === 'none' && !clipSel && !picking) sizing = tuning = false; else pick(-1); return ui(); }
  const quick = { i: () => setStart(T), o: () => setEnd(T), s: () => split(), m: merge, t: () => { const g = coach.acts?.find(a => /^(Track|Keep tracking)/.test(a.t)); g?.f(); } }[e.key.toLowerCase()];
  if (quick && ready && phase === 'idle') { e.preventDefault(); return quick(); }
  if (e.key === ' ' && !/^(BUTTON|INPUT)$/.test(el.tagName)) { e.preventDefault(); return play(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !el.closest('button')) { e.preventDefault(); return marked.size ? dropMarked() : picked() ? dropClip() : remove(); }
  if ((e.key === '+' || e.key === '=' || e.key === '-') && ready) { e.preventDefault(); return setZoom(e.key === '-' ? Z / 1.8 : Z * 1.8); }
  const a = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!a || !ready || el.type === 'range') return;
  if (el === over) { if (phase !== 'idle') return; e.preventDefault(); if (doc.kind === 'none') return; video.pause(); const k = e.shiftKey ? 0.05 : 0.005;
    if (boxy() && armedBox()) { commit('nudge'); doc.box.x = clamp(doc.box.x + a[0] * k, 0, 1); doc.box.y = clamp(doc.box.y + a[1] * k, 0, 1); follower(); touched(); }
    else { const p = textAt(T); moveText(p.x + a[0] * k, p.y + a[1] * k, 'nudge'); }
    ui(); }
  else if (a[0]) { e.preventDefault(); frame(a[0]); }
});

/* ---------- Opening a video ---------- */
const roStage = new ResizeObserver(fit); roStage.observe($('stage'));
let stripTimer; const roStrip = new ResizeObserver(() => { clearTimeout(stripTimer); stripTimer = setTimeout(() => { if (ready) { film(); lanes(); flag(); } }, 60); }); roStrip.observe($('tl'));

async function load(blob, name, opts = {}) {
  if (phase === 'following') job.stop = true;
  const id = ++loadId; ready = false; writing = null; sizing = false; phase = 'idle'; tool = pen = null; mend = null; past = []; future = [];
  file = blob; isSample = !!opts.sample; video.pause(); video.clear(); for (const a of tapes.values()) { a.pause(); a.removeAttribute('src'); } tapes.clear(); const vid = reel1; for (const f of files.values()) URL.revokeObjectURL(f.url); files.clear();
  $('name').textContent = isSample ? 'Sample clip. Try it, then open your own.' : name; fileName = name;
  $('say').textContent = 'Opening ' + (isSample ? 'the sample clip' : name) + '…'; lastGuide = ''; $('acts').replaceChildren(); $('drop').hidden = true; $('toast').hidden = true;
  first = newMedia(name, 'video', 0, 1); proj = { ...proj, items: [], sel: -1, media: [first], clips: [{ id: '0', a: 0, b: 1 }], over: [], order: [], names: {}, sounds: [] }; marked.clear(); boxing = false; doc = fresh('none', 1); vid.src = URL.createObjectURL(blob); files.set(first.id, { blob, url: vid.src, el: vid }); thumbs.clear(); clipSel = null; tuning = false; ticks.clear(); scenes = [];
  try {
    await new Promise((ok, no) => { vid.onloadeddata = ok; vid.onerror = () => no(new Error('unplayable')); setTimeout(() => (vid.readyState ? ok() : no(new Error('slow'))), 20000); });
    if (!vid.videoWidth) throw new Error('nopicture');
  } catch (e) {
    if (id !== loadId) return;
    $('say').textContent = 'Choose another video to carry on.'; $('drop').hidden = false; $('dropTitle').textContent = 'This video won’t open';
    $('dropText').textContent = 'Your browser can’t play this file. MP4 files in the common H.264 format work everywhere. iPhone clips (HEVC) often need Safari, or Chrome on a newer computer.';
    return;
  }
  if (id !== loadId) return;
  W = VW = vid.videoWidth; H = VH = vid.videoHeight; base.key = '';
  if (!isFinite(vid.duration)) { vid.currentTime = 1e7; await new Promise(r => { vid.addEventListener('seeked', r, { once: true }); setTimeout(r, 4000); }); dur = isFinite(vid.duration) ? vid.duration : vid.currentTime; }
  else dur = vid.duration;
  Object.assign(first, { len: dur, w: W, h: H }); fps = 30;
  try { const m = await reader(first); first.sound = !!(await m.input.getPrimaryAudioTrack()); const st = await m.track.computePacketStats(120); if (st.averagePacketRate > 1) first.fps = clamp(st.averagePacketRate, 5, 240); } catch (e) { console.warn(e); }
  if (id !== loadId) return; video.add(first.id, vid, 0, dur); { const c = document.createElement('canvas'); c.width = 16; c.height = 9; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 16, 9); const el = new Still(c, dark.len); files.set('blank', { pic: c, el }); video.add('blank', el, DARK, dark.len); } if (ears) wire(vid); axis = dur; proj.media = [first]; settleMedia();
  if (id !== loadId) return;
  still0.width = 1; proj = { items: [], sel: -1, media: [first], clips: wholeVideo(), over: [], order: [], names: {}, sounds: [], turn: { q: 0, flip: false }, view: wholeView() }; if (!opts.restored) { assets.clear(); if (!isSample) { store('assets', {}); forget(); } } else { await loadAssets(); await loadExtras(id, opts.doc); }
  if (id !== loadId) return;
  if (opts.doc) restore(typeof opts.doc === 'string' ? opts.doc : JSON.stringify(opts.doc)); else pick(-1);
  for (const d of proj.items) if (d.to < 1e8) { d.to = Math.min(d.to, hi(d.from)); d.from = Math.min(d.from, d.to - 0.1); } else if (d.kind !== 'captions') d.to = hi(d.from);
  ready = true; T = 0; $('over').style.visibility = '';
  touched(); fit(); seek(opts.t || 0); setZoom(1); ui(); loadFonts(); (async () => { for (const m of [...proj.media]) { await listen(id, m); await study(id, m); } })();
  if (!isSample && !opts.restored) store('video', { blob, name });
}
async function loadExtras(id, saved) { // the other files of a project that's being picked up again
  try {
    const p = typeof saved === 'string' ? JSON.parse(saved) : saved; if (!p?.media) return; p.media[0] = { ...first, id: p.media[0].id, level: p.media[0].level, hue: p.media[0].hue || 0 }; first = p.media[0]; files.set(first.id, [...files.values()][0]); video.reels[0].id = first.id;
    for (const m of p.media.slice(1)) { const f = await recall('media:' + m.id); if (id !== loadId) return; try { if (!f?.blob) throw new Error('gone'); await attach(m, f.blob); axis = Math.max(axis, endOf(m)); } catch (e) { console.warn('Not found any more:', m.name, e); } }
  } catch (e) { console.warn(e); }
}
async function forget() { try { const d = await db(), t = d.transaction('kv', 'readwrite'), s = t.objectStore('kv'); s.getAllKeys().onsuccess = e => { for (const k of e.target.result) if (String(k).startsWith('media:')) s.delete(k); }; } catch (e) { console.warn(e); } }
// Check a file before letting go of what's open, so a wrong pick never costs anyone their work.
const canPlay = blob => new Promise(ok => {
  const v = document.createElement('video'), url = URL.createObjectURL(blob), end = r => { clearTimeout(t); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); ok(r); };
  const t = setTimeout(() => end(v.readyState > 0 && v.videoWidth > 0), 20000);
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.onloadeddata = () => end(v.videoWidth > 0); v.onerror = () => end(false); v.src = url;
});
let opening = 0;
async function openFile(f, drop) { // drop = it was dropped on the page, so it may be meant as one more clip
  if (!f || $('dlg').open) return; if (ready && kindOf(f) === 'audio') return addMedia([f], 'audio');
  if (/^image\//.test(f.type) && ready && phase !== 'following' && phase !== 'recording') return addFile(f, f.name);
  if (phase === 'following' || phase === 'recording') return toast('Finish or stop what’s running first, then open another video.');
  const id = ++opening;
  if (ready) {
    toast('Opening ' + f.name + '…');
    const ok = f.size > 0 && (await canPlay(f)); if (id !== opening) return;
    if (!ok) return toast(/^video\//.test(f.type) || /\.(mp4|mov|webm|m4v|mkv)$/i.test(f.name) ? `Your browser can’t open ${f.name}. Try converting it to MP4 (H.264). Your current video is still here.` : `${f.name} isn’t a video. Pick an MP4, MOV or WebM file.`);
    $('toast').hidden = true;
    if (drop && !isSample) { const r = await ask('Add this to your video?', `${f.name} can go after your last clip, or you can start a new video with it.`, 'Add it', 'Start a new video'); if (id !== opening || !r) return; if (r === 'yes') return addMedia([f]); }
    else if ((proj.items.length || edited()) && !isSample && !(await ask('Replace the current video?', `Your edits to ${fileName} will be removed. Save the video first if you want to keep it.`, 'Replace it'))) return;
    if (id !== opening) return;
  }
  load(f, f.name);
}
function ask(head, body, yes, also) {
  const d = $('ask'); if (d.open) d.close();
  $('askHead').textContent = head; $('askBody').textContent = body; $('askYes').textContent = yes; $('askAlso').hidden = !also; $('askAlso').textContent = also || ''; $('askNo').textContent = also ? 'Cancel' : 'Keep working'; d.returnValue = ''; d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok(d.returnValue === 'also' ? 'also' : d.returnValue === 'yes' && 'yes'), { once: true }));
}
$('askYes').onclick = () => $('ask').close('yes'); $('askAlso').onclick = () => $('ask').close('also'); $('askNo').onclick = () => $('ask').close('');
$('open').onclick = $('open2').onclick = () => $('file').click();
$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
const hasFile = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', e => { if (!hasFile(e)) return; e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => { if (!hasFile(e)) return; e.preventDefault(); document.body.classList.remove('over'); const l = [...e.dataTransfer.files]; if (l.length > 1 && ready) addMedia(l); else openFile(l[0], true); });

/* ---------- Pick up where you left off (kept only in this browser) ---------- */
let dbp; const db = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open('motion-tracker', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
async function store(k, v) { try { const d = await db(); await new Promise((ok, no) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = () => no(t.error); }); } catch (e) { console.warn('Not kept:', e); } }
async function recall(k) { try { const d = await db(); return await new Promise(ok => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch { return null; } }
let saveTimer; const keepNow = () => { clearTimeout(saveTimer); saveTimer = 0; store('doc', { name: fileName, size: file.size, doc: snap() }); };
function saveSoon() { if (isSample || !ready) return; clearTimeout(saveTimer); saveTimer = setTimeout(keepNow, 600); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (phase === 'recording') { hold = null; stopRecording(); } if (saveTimer) keepNow(); } });

/* ---------- Saving the finished video ---------- */
// The finished sound: every row together, a few seconds at a time so long videos fit in memory.
async function mixSound(put, stopped, progress) {
  const R = 48000, SPAN = 8, end = total(), all = heard(), sinks = new Map(); let lost = false;
  for (const m of new Set(all.map(p => homeOf(p.a)))) { const r = await reader(m), a = await r.input.getPrimaryAudioTrack(); if (a && (await a.canDecode())) sinks.set(m, new r.MB.AudioBufferSink(a)); else lost = true; }
  const grab = async (sink, a, b) => { // sound from a to b, with silence where there's none
    let ch = null, r = 0; for await (const { buffer: q, timestamp: t } of sink.buffers(Math.max(0, a), b)) { if (!ch) { r = q.sampleRate; ch = Array.from({ length: Math.min(2, q.numberOfChannels) }, () => new Float32Array(Math.ceil((b - a) * r) + 2)); } const at = Math.round((t - a) * r), skip = Math.max(0, -at), n = Math.min(q.length, ch[0].length - at); if (n > skip) ch.forEach((c, i) => c.set(q.getChannelData(Math.min(i, q.numberOfChannels - 1)).subarray(skip, n), at + skip)); } return ch && { ch, r };
  };
  for (let U = 0; U < end - 1e-4; U += SPAN) {
    if (stopped()) return lost; const len = Math.min(SPAN, end - U), N = Math.max(1, Math.round(len * R)), c = new OfflineAudioContext(2, N, R), curve = (x, y, f) => { const k = Math.max(2, Math.ceil((y - x) * 200) + 1), v = new Float32Array(k); for (let i = 0; i < k; i++) v[i] = f(Math.min(x + (y - x) * i / (k - 1), y - 1e-4)); return v; };
    for (const p of all) {
      const x = Math.max(U, p.u), y = Math.min(U + len, p.u + p.b - p.a); if (y - x < 0.002) continue; const m = homeOf(p.a), a = p.a + x - p.u, sink = sinks.get(m), vol = curve(x, y, u => gainAt(u, p));
      if (sink && vol.some(v => v > 0.001)) { const got = await grab(sink, a - m.off - 0.05, a - m.off + y - x + 0.05); if (got) { const b = c.createBuffer(got.ch.length, got.ch[0].length, got.r), s = c.createBufferSource(), g = c.createGain(); got.ch.forEach((q, i) => b.copyToChannel(q, i)); s.buffer = b; g.gain.setValueCurveAtTime(vol, x - U, y - x); s.connect(g).connect(c.destination); s.start(x - U, 0.05, y - x); } }
      const bl = curve(x, y, u => (hushed(p.a + u - p.u)?.how === 'bleep' && duck(u, p) > 0 ? 0.18 : 0)); if (bl.some(v => v)) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = 1000; g.gain.value = 0; g.gain.setValueCurveAtTime(bl, x - U, y - x); g.gain.setValueAtTime(0, Math.min(len, y - U)); o.connect(g).connect(c.destination); o.start(0); }
    }
    const out = await c.startRendering(), L = out.getChannelData(0), M = out.getChannelData(1), data = new Float32Array(N * 2), soft = v => { const a = Math.abs(v); return a <= 0.9 ? v : Math.sign(v) * (0.9 + 0.1 * Math.tanh((a - 0.9) * 10)); }; for (let i = 0; i < N; i++) { data[i * 2] = soft(L[i]); data[i * 2 + 1] = soft(M[i]); } // several loud sounds at once are rounded off, not chopped
    await put(data, R, U); progress?.((U + len) / end);
  }
  return lost;
}
let conv = null, result = null, turnNo = 0; // turnNo marks which save is current, so a cancelled one can't answer for the next
const even = n => Math.max(2, Math.round(n / 2) * 2);
async function makeVideo(me) {
  const { MB, input, track } = await reader(main());
  let w = even(W), h = even(H), codec = await MB.getFirstEncodableVideoCodec(['avc', 'hevc', 'vp9', 'av1'], { width: w, height: h });
  if (!codec || (codec !== 'avc' && Math.max(w, h) > 1920)) { // too big for this device's encoder: make it full HD instead
    const k = Math.min(1, 1920 / Math.max(W, H)), c = await MB.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: even(W * k), height: even(H * k) });
    if (c) { codec = c; w = even(W * k); h = even(H * k); }
  }
  if (!codec) throw new Error('This browser can’t make videos. A current version of Chrome, Edge, Safari or Firefox can.');
  if (!(await track.canDecode())) throw new Error('This browser can play the file but can’t read its frames. Converting it to MP4 (H.264) first will fix that.');
  await loadFonts();
  const v0 = baseView(0, proj.view), cropped = framed() || !!proj.view.on || partViews().length > 0 || proj.items.some(d => d.kind === 'zoom'), top = Math.max(1920, W, H), K = Math.min(1, top / Math.max(w * v0.w, h * v0.h)), ow = even(w * v0.w * K), oh = even(h * v0.h * K);
  const page = (pw, ph) => { const c = document.createElement('canvas'); c.width = pw; c.height = ph; return c; }, canvas = page(w, h), g = canvas.getContext('2d', { alpha: false }), shot = cropped ? page(ow, oh) : canvas, sg = cropped ? shot.getContext('2d', { alpha: false }) : g;
  const audio = await input.getPrimaryAudioTrack(), aopt = {}, C = proj.clips[0], one = proj.clips.length === 1 && !C.gap && !proj.over.length && !proj.sounds.length && !C.split && homeOf(C.a) === main(), cutEnds = C.a > 0.02 || C.b < main().len - 0.02, shift = one && cutEnds ? C.a : 0; // frame times count from the trimmed start
  const mix = (a, n, r, at) => { // set the volume of interleaved sound. at(i) = the moment of the video that sample i belongs to
    let q = null, v = 1; for (let i = 0, k = a.length / n; i < k; i++) { if (i % 48 === 0) { const t = at(i); q = hushed(t); v = levelAt(t); } const b = q?.how === 'bleep' ? Math.sin(at(i) * 2000 * Math.PI) * 0.18 : 0; for (let c = 0; c < n; c++) a[i * n + c] = q ? b : clamp(a[i * n + c] * v, -1, 1); }
  }, tuned = !flat() || proj.items.some(d => d.kind === 'sound');
  if (audio) {
    const c = audio.codec ?? (await audio.getCodec?.()), aac = await MB.canEncodeAudio('aac'); if (!['aac', 'mp3'].includes(c) && aac) aopt.codec = 'aac';
    if (tuned) Object.assign(aopt, { forceTranscode: true, codec: aac ? 'aac' : 'opus', process: s => {
      const n = s.numberOfChannels, r = s.sampleRate, t0 = s.timestamp + shift; if (flat() && !proj.items.some(d => d.kind === 'sound' && d.from < t0 + s.duration && d.to > t0)) return s;
      const a = new Float32Array(s.allocationSize({ planeIndex: 0, format: 'f32' }) / 4); s.copyTo(a, { planeIndex: 0, format: 'f32' });
      mix(a, n, r, i => t0 + i / r);
      return new MB.AudioSample({ data: a, format: 'f32', numberOfChannels: n, sampleRate: r, timestamp: s.timestamp });
    } });
  }
  const paint = t => {
    const v = cropped ? viewAt(t) : null; tilt = v ? (v.flip ? -v.ang : v.ang) : 0; mirrored = !!v?.flip;
    if (v) { sg.setTransform(1, 0, 0, 1, 0, 0); if (bars(v)) drawBack(sg, ow, oh, canvas, w, h, v); sg.translate(ow / 2, oh / 2); sg.scale(ow / (v.w * w), oh / (v.h * h)); sg.rotate(rad(v.ang)); if (v.flip) sg.scale(-1, 1); sg.translate(-v.cx * w, -v.cy * h); sg.imageSmoothingQuality = 'high'; sg.drawImage(canvas, 0, 0); }
    drawAll(sg, w, h, t, canvas, w, h); if (cropped) sg.setTransform(1, 0, 0, 1, 0, 0);
    drawCaptions(sg, 0, 0, ow, oh, t);
  };
  const output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
  const bar = p => { if (me !== turnNo) return; $('ebar').firstElementChild.style.width = p * 100 + '%'; $('dt').textContent = `Making your video, ${Math.round(p * 100)}%`; };
  if (!one) { // several pieces, or sound of its own: put it together by hand
    let stop = false, silent = false; conv = { cancel: async () => { stop = true; await output.cancel(); } };
    const pic = new MB.CanvasSource(shot, { codec, quality: MB.QUALITY_VERY_HIGH }); output.addVideoTrack(pic); const end = total();
    let voice = null; if (heard().length) { const ac = (await MB.canEncodeAudio('aac')) ? 'aac' : (await MB.canEncodeAudio('opus')) ? 'opus' : null; if (ac) { voice = new MB.AudioSampleSource({ codec: ac, quality: MB.QUALITY_HIGH }); output.addAudioTrack(voice); } else silent = true; }
    await output.start();
    const pictures = async () => {
      let u0 = 0, prev = -1; const step = 1 / (main().fps || 30);
      for (const c of plan()) {
        const m = homeOf(c.a); u0 = c.u;
        if (m.kind === 'image') { for (let t = c.a; t < c.b - 1e-3; t += step) { if (stop) return; const u = u0 + t - c.a; paintSource(g, files.get(m.id).pic, w, h, t); paint(t); prev = u; await pic.add(u, Math.min(step, c.b - t)); bar(u / end); } u0 += c.b - c.a; continue; }
        const r = await reader(m); if (!(await r.track.canDecode())) throw new Error(`This browser can’t read the frames of ${m.name}. Converting it to MP4 (H.264) first will fix that.`); let any = false;
        for await (const s of new MB.VideoSampleSink(r.track).samples(c.a - m.off, c.b - m.off)) {
          if (stop) { s.close(); return; } const t = s.timestamp + m.off, at = any ? t : Math.min(t, c.a), u = u0 + Math.max(0, at - c.a), left = Math.min((s.duration || 1 / m.fps) + t - at, c.b - Math.max(t, c.a)); if (u <= prev + 1e-4 || left < 1e-3) { s.close(); continue; }
          any = true; const now = Math.max(t, c.a); paintSource(g, s, w, h, now); s.close(); paint(now); prev = u; await pic.add(u, left); bar(u / end);
        }
        u0 += c.b - c.a;
      }
      pic.close();
    };
    const sounds = async () => { if (!voice) return; if (await mixSound(async (data, r, u) => { const q = new MB.AudioSample({ data, format: 'f32', numberOfChannels: 2, sampleRate: r, timestamp: u }); await voice.add(q); q.close(); }, () => stop)) silent = true; voice.close(); };
    await Promise.all([pictures(), sounds()]); if (stop || me !== turnNo) return null; await output.finalize();
    return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), silent, codec, w: ow, h: oh };
  }
  const cv = await MB.Conversion.init({ input, output, tracks: 'primary', audio: aopt,
    ...(cutEnds ? { trim: { start: C.a, end: Math.min(main().len, C.b) } } : {}), video: { codec, forceTranscode: true, quality: MB.QUALITY_VERY_HIGH, allowTransformationMetadata: false, processedWidth: ow, processedHeight: oh,
      process: s => { paintSource(g, s, w, h, 0); paint(s.timestamp + shift); return shot; } } });
  if (me !== turnNo) return null;
  conv = cv;
  if (!cv.isValid) throw new Error('This file’s format can’t be turned into an MP4 here.');
  cv.onProgress = bar;
  await cv.execute();
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), silent: !!audio && cv.discardedTracks.some(d => d.track === audio), codec, w: ow, h: oh };
}
// Some characters aren't allowed in file names, and one of them would lose the .mp4 ending.
const outName = () => ((fileName || '').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').trim().slice(0, 120) || 'video') + '-edited.mp4';
function endDialog() { turnNo++; conv?.cancel().catch(() => {}); conv = null; const r = $('result'); r.pause(); if (r.src) { URL.revokeObjectURL(r.src); r.removeAttribute('src'); r.load(); } result = null; }
$('save').onclick = async () => {
  if (phase === 'armed') phase = 'idle';
  tool = pen = null; video.pause(); ui();
  if (!edited() && flat() && !framed() && !partViews().length && !proj.turn.q && !proj.turn.flip && !proj.items.some(d => (d.kind !== 'text' || d.text.trim()) && (d.kind !== 'captions' || d.lines.length))) return toast('Nothing to save yet. Add something, or trim or crop the video first.');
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

/* ---------- Hints, lists and colors: drawn by the app, so they look and work the same on every device ---------- */
const make = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
// Puts a floating card next to something: below it, above it or beside it, always inside the window.
function beside2(card, r, first = 'below', gap = 8) {
  const w = card.offsetWidth, h = card.offsetHeight, W1 = innerWidth, H1 = innerHeight, m = 8, mid = r.left + r.width / 2 - w / 2, room = { below: H1 - r.bottom - gap - m >= h, above: r.top - gap - m >= h, right: W1 - r.right - gap - m >= w };
  const side = [first, 'below', 'above', 'right'].find(s => room[s]) || (H1 - r.bottom > r.top ? 'below' : 'above'), x = side === 'right' ? r.right + gap : mid, y = side === 'right' ? r.top + r.height / 2 - h / 2 : side === 'below' ? r.bottom + gap : r.top - gap - h;
  card.dataset.side = side; card.style.left = clamp(x, m, Math.max(m, W1 - w - m)) + 'px'; card.style.top = clamp(y, m, Math.max(m, H1 - h - m)) + 'px';
}
/* Hints. A mouse rests on something, the keyboard lands on it, or a finger holds it. */
const tipCard = make('div', 'float tipcard'); tipCard.id = 'tipCard'; tipCard.hidden = true; tipCard.setAttribute('role', 'tooltip'); document.body.append(tipCard);
let tipOn = null, tipWait = 0, tipGone = 0, tipHeld = false;
function showTip(e) {
  const say = e.dataset.tip; if (!say || !e.isConnected || hold || scrub || press?.lift || !$('pickCard').hidden || !$('inkCard').hidden) return; const l = say.split('\n'), key = l[l.length - 1].match(/^(.*) \((Ctrl\+.|.)\)$/), hint = key ? key[1] : l[l.length - 1];
  tipCard.innerHTML = l.slice(0, -1).map(q => `<b>${esc(q)}</b>`).join('') + `<span class="${l.length > 1 ? 'soft' : ''}">${esc(hint)}${key ? `<kbd>${esc(key[2])}</kbd>` : ''}</span>`;
  tipOn = e; tipCard.hidden = false; beside2(tipCard, e.getBoundingClientRect(), e.closest('#rail') ? 'right' : e.closest('#time') && !e.closest('#glAll') ? 'above' : 'below'); e.setAttribute('aria-describedby', 'tipCard'); stir(tipCard, [{ opacity: 0, scale: '.94', translate: `0 ${tipCard.dataset.side === 'above' ? 4 : -4}px` }, {}], 180);
}
function hideTip() { clearTimeout(tipWait); tipWait = 0; if (!tipOn) return; tipOn.removeAttribute('aria-describedby'); tipOn = null; tipCard.hidden = true; tipGone = performance.now(); }
const tipOf = e => e.target.closest?.('[data-tip]');
addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const q = tipOf(e); if (q === tipOn && q) return; hideTip(); if (q && !e.buttons) tipWait = setTimeout(() => showTip(q), performance.now() - tipGone < 350 ? 60 : 480); });
addEventListener('pointerdown', e => { hideTip(); tipHeld = false; if (e.pointerType !== 'touch' || e.target.closest?.('#tl')) return; const q = tipOf(e); if (q) tipWait = setTimeout(() => { tipHeld = true; showTip(q); }, 520); }, true);
addEventListener('pointermove', e => { if (e.pointerType === 'touch' && tipWait && !tipOn && Math.hypot(e.movementX || 0, e.movementY || 0) > 6) hideTip(); else if (tipOn && !tipOn.isConnected) hideTip(); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (e.pointerType === 'touch') { clearTimeout(tipWait); tipWait = 0; if (tipHeld) setTimeout(hideTip, 1400); } });
addEventListener('click', e => { if (tipHeld) { tipHeld = false; e.preventDefault(); e.stopPropagation(); } }, true); // holding a button explains it instead of pressing it
addEventListener('contextmenu', e => { if (tipHeld || (tipOn && e.pointerType === 'touch')) e.preventDefault(); });
addEventListener('focusin', e => { if (e.target.matches?.(':focus-visible') && e.target.matches('[data-tip]:not(.grip,.cutgrip)')) { hideTip(); tipWait = setTimeout(() => showTip(e.target), 480); } }); addEventListener('focusout', hideTip);
for (const n of ['scroll', 'wheel', 'keydown', 'blur']) addEventListener(n, hideTip, { capture: true, passive: true });
/* Lists. The real <select> stays underneath and keeps the value; this is only how it opens. */
const pickCard = make('div', 'float'); pickCard.id = 'pickCard'; pickCard.hidden = true; pickCard.setAttribute('role', 'listbox'); document.body.append(pickCard);
let pickFor = null, typed = '', typedAt = 0;
function openPick(sel) {
  if (sel.disabled) return; if (pickFor === sel) return closePick(); closePick(); closeInk(); hideTip(); pickFor = sel; const face = sel.id === 'font';
  pickCard.innerHTML = [...sel.options].map((o, i) => `<button role="option" tabindex="-1" data-i="${i}" aria-selected="${i === sel.selectedIndex}" ${o.disabled ? 'disabled' : ''}><span ${face ? `style="font-family:'${FONTS[+o.value][1]}'"` : ''}>${esc(o.textContent)}</span>${use('tick')}</button>`).join('');
  const r = sel.getBoundingClientRect(); pickCard.hidden = false; pickCard.style.width = Math.max(168, r.width) + 'px'; pickCard.style.maxHeight = Math.min(340, Math.max(innerHeight - r.bottom, r.top) - 20) + 'px'; beside2(pickCard, r, 'below', 6); pickCard.setAttribute('aria-label', sel.labels?.[0]?.textContent || ''); sel.setAttribute('aria-expanded', true);
  const on = pickCard.querySelector('[aria-selected=true]') || pickCard.firstElementChild; on?.focus({ preventScroll: true }); if (on) pickCard.scrollTop = on.offsetTop - pickCard.clientHeight / 2 + 20; stir(pickCard, [{ opacity: 0, scale: '.97 .92' }, {}], 200);
}
function closePick(back) { if (!pickFor) return; const s = pickFor; pickFor = null; pickCard.hidden = true; s.removeAttribute('aria-expanded'); if (back) s.focus({ preventScroll: true }); }
function takePick(i) { const s = pickFor; if (!s) return; closePick(true); if (i === s.selectedIndex) return; s.selectedIndex = i; for (const n of ['input', 'change']) s.dispatchEvent(new Event(n, { bubbles: true })); }
pickCard.addEventListener('click', e => { const b = e.target.closest('button'); if (b) takePick(+b.dataset.i); });
pickCard.addEventListener('pointermove', e => { const b = e.target.closest('button'); if (b && e.pointerType !== 'touch') b.focus({ preventScroll: true }); });
pickCard.addEventListener('keydown', e => {
  e.stopPropagation(); const l = [...pickCard.children].filter(b => !b.disabled), at = l.indexOf(document.activeElement), go = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: l.length - 1, PageDown: at + 7, PageUp: at - 7 }[e.key];
  if (go !== undefined) { e.preventDefault(); l[clamp(go, 0, l.length - 1)]?.focus(); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (l[at]) takePick(+l[at].dataset.i); } else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); closePick(true); }
  else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const now = performance.now(); typed = now - typedAt < 700 ? typed + e.key.toLowerCase() : e.key.toLowerCase(); typedAt = now; l.find(b => b.textContent.trim().toLowerCase().startsWith(typed))?.focus(); }
});
for (const s of document.querySelectorAll('select')) {
  const w = make('span', 'pick'); s.replaceWith(w); w.append(s); w.addEventListener('click', e => { e.preventDefault(); openPick(s); });
  for (const l of s.labels) l.addEventListener('click', e => { e.preventDefault(); openPick(s); });
  s.addEventListener('mousedown', e => e.preventDefault()); s.setAttribute('aria-haspopup', 'listbox'); s.addEventListener('keydown', e => { if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key) || (e.key.length === 1 && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); e.stopPropagation(); openPick(s); } });
}
/* Colors. */
const inkCard = make('div', 'float', `<div class="sv" id="inkSV" tabindex="0" role="slider" aria-label="Shade" aria-valuetext=""><i></i></div><input type="range" id="inkHue" min="0" max="360" step="1" aria-label="Color"><div class="inks">${['#ffffff', '#10142b', '#000000', '#e5484d', '#ff7d1f', '#ffd60a', '#30a46c', '#12a5a5', '#3b57f5', '#8e4ec6', '#e93d82', '#8b8d98'].map(c => `<button style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div><div class="hexrow"><input type="text" id="inkHex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Color code"><button class="btn" id="inkDrop">${'<svg class="ic"><use href="#i-drop"/></svg>'}From the video</button></div>`);
inkCard.id = 'inkCard'; inkCard.hidden = true; inkCard.setAttribute('role', 'dialog'); inkCard.setAttribute('aria-label', 'Choose a color'); document.body.append(inkCard);
let inkFor = null, hsv = [0, 0, 0], dropping = null;
const toHex = ([h, s, v]) => { const f = n => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0'); }; return '#' + f(5) + f(3) + f(1); };
const toHsv = x => { const [r, g, b] = [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16) / 255), v = Math.max(r, g, b), c = v - Math.min(r, g, b), h = !c ? hsv[0] : v === r ? ((g - b) / c + 6) % 6 * 60 : v === g ? ((b - r) / c + 2) * 60 : ((r - g) / c + 4) * 60; return [h, v ? c / v : 0, v]; };
function inkUi(skip) {
  const x = toHex(hsv), sv = $('inkSV'); sv.style.setProperty('--h', `hsl(${hsv[0]} 100% 50%)`); sv.firstElementChild.style.left = hsv[1] * 100 + '%'; sv.firstElementChild.style.top = (1 - hsv[2]) * 100 + '%'; sv.style.setProperty('--now', x); sv.setAttribute('aria-valuetext', x); $('inkHue').value = hsv[0]; if (!skip) $('inkHex').value = x.toUpperCase(); for (const b of inkCard.querySelectorAll('[data-c]')) b.setAttribute('aria-pressed', b.dataset.c === x);
}
function inkSet(skip) { inkUi(skip); if (!inkFor) return; inkFor.value = toHex(hsv); inkFor.dispatchEvent(new Event('input', { bubbles: true })); }
function openInk(inp) { if (inkFor === inp) return closeInk(true); closeInk(); closePick(); hideTip(); inkFor = inp; hsv = toHsv(inp.value); inkCard.hidden = false; inkUi(); beside2(inkCard, inp.getBoundingClientRect(), 'below', 8); $('inkSV').focus({ preventScroll: true, focusVisible: false }); stir(inkCard, [{ opacity: 0, scale: '.95' }, {}], 220); }
function closeInk(back) { if (!inkFor) return; const i = inkFor; inkFor = null; inkCard.hidden = true; i.dispatchEvent(new Event('change', { bubbles: true })); if (back) i.focus({ preventScroll: true, focusVisible: false }); }
for (const i of document.querySelectorAll('input[type=color]')) i.addEventListener('click', e => { e.preventDefault(); openInk(i); });
{
  const sv = $('inkSV'), at1 = e => { const r = sv.getBoundingClientRect(); hsv[1] = clamp((e.clientX - r.left) / r.width, 0, 1); hsv[2] = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); inkSet(); };
  sv.addEventListener('pointerdown', e => { sv.setPointerCapture(e.pointerId); at1(e); }); sv.addEventListener('pointermove', e => { if (sv.hasPointerCapture(e.pointerId)) at1(e); });
  sv.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); hsv[1] = clamp(hsv[1] + d[0] * 0.04, 0, 1); hsv[2] = clamp(hsv[2] + d[1] * 0.04, 0, 1); inkSet(); });
}
$('inkHue').addEventListener('input', () => { hsv[0] = +$('inkHue').value; if (!hsv[1] || !hsv[2]) { hsv[1] ||= 1; hsv[2] ||= 1; } inkSet(); });
$('inkHex').addEventListener('input', () => { let x = $('inkHex').value.trim().replace(/^#?/, '#'); if (/^#[0-9a-f]{3}$/i.test(x)) x = '#' + [...x.slice(1)].map(c => c + c).join(''); if (/^#[0-9a-f]{6}$/i.test(x)) { hsv = toHsv(x.toLowerCase()); inkSet(true); } });
inkCard.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { hsv = toHsv(b.dataset.c); inkSet(); } });
inkCard.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && e.target.id === 'inkHex')) { e.preventDefault(); closeInk(true); } });
$('inkDrop').onclick = () => { dropping = inkFor; closeInk(); video.pause(); document.body.classList.add('dropping'); toast('Click the color you want in the video.'); };
addEventListener('pointerdown', e => {
  if (!dropping) return; const i = dropping; dropping = null; document.body.classList.remove('dropping'); $('toast').hidden = true; if (!e.target.closest?.('#over')) return; e.preventDefault(); e.stopPropagation();
  const p = at(e), src = plainFrame(), c = document.createElement('canvas'); if (!src) return; const w = src.videoWidth || src.width, h = src.videoHeight || src.height; c.width = c.height = 1; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, clamp(p.x * w - 2, 0, w - 4), clamp(p.y * h - 2, 0, h - 4), 4, 4, 0, 0, 1, 1);
  const [r, g1, b] = g.getImageData(0, 0, 1, 1).data; i.value = '#' + [r, g1, b].map(v => v.toString(16).padStart(2, '0')).join(''); for (const n of ['input', 'change']) i.dispatchEvent(new Event(n, { bubbles: true }));
}, true);
// A click anywhere else, a scroll or a new window size puts them away
addEventListener('pointerdown', e => { if (pickFor && !e.target.closest?.('#pickCard') && e.target.closest?.('.pick')?.firstElementChild !== pickFor && !e.target.closest?.('label')) closePick(); if (inkFor && !e.target.closest?.('#inkCard') && e.target !== inkFor && !e.target.closest?.('label')) closeInk(); }, true);
addEventListener('resize', () => { hideTip(); closePick(); closeInk(); }); addEventListener('scroll', e => { if (e.target.closest?.('#pickCard')) return; closePick(); closeInk(); }, true);
addEventListener('keydown', e => { if (dropping && e.key === 'Escape') { dropping = null; document.body.classList.remove('dropping'); $('toast').hidden = true; e.stopPropagation(); } }, true);
/* The finished video, with the app's own controls. */
{
  const v = $('result'), bar = $('rbar'), btn = $('rplay'), show1 = () => { const k = v.duration ? v.currentTime / v.duration : 0; if (document.activeElement !== bar || !v.paused) bar.value = k * 1000; bar.style.setProperty('--p', k * 100 + '%'); $('rnow').textContent = clock(v.currentTime || 0) + ' / ' + clock(Number.isFinite(v.duration) ? v.duration : 0); btn.setAttribute('aria-label', v.paused ? 'Play' : 'Pause'); btn.firstElementChild.firstElementChild.setAttribute('href', v.paused ? '#i-play' : '#i-pause'); };
  let tick2 = 0; const run = () => { show1(); if (!v.paused) tick2 = requestAnimationFrame(run); };
  const flip = () => (v.paused ? v.play().catch(() => {}) : v.pause()); btn.onclick = flip; v.addEventListener('click', flip); for (const n of ['play', 'pause', 'ended', 'loadedmetadata', 'seeked']) v.addEventListener(n, () => { cancelAnimationFrame(tick2); run(); }); bar.addEventListener('input', () => { if (v.duration) { v.currentTime = bar.value / 1000 * v.duration; bar.style.setProperty('--p', bar.value / 10 + '%'); } });
}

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
