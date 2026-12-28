/* Finds faces in a picture. Runs in a background worker so the page stays smooth.
   This is a small hand-written runner for the YuNet network (see lib/face-model.js):
   everything happens on the viewer's own device, with nothing downloaded or sent. */
'use strict';
if (typeof importScripts === 'function') importScripts('lib/face-model.js');

const FaceNet = (() => {
  let W = null, at = 0;
  function unpack() {
    const s = atob(self.FACE_MODEL), n = s.length / 2;
    W = new Float32Array(n);
    for (let i = 0; i < n; i++) { // half precision to normal numbers
      const v = s.charCodeAt(i * 2) | (s.charCodeAt(i * 2 + 1) << 8), e = (v >> 10) & 31, f = v & 1023;
      W[i] = (v & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024));
    }
  }
  const take = n => W.subarray(at, (at += n));
  // Pictures are {w, h, c, d} with the channels of each pixel side by side.
  function mix(a, out) { // 1x1 convolution
    const { w, h, c, d } = a, k = take(out * c), b = take(out), r = new Float32Array(w * h * out);
    for (let p = 0, q = 0; p < d.length; p += c, q += out) for (let o = 0, i = 0; o < out; o++) {
      let v = b[o], n = 0;
      for (; n + 3 < c; n += 4, i += 4) v += k[i] * d[p + n] + k[i + 1] * d[p + n + 1] + k[i + 2] * d[p + n + 2] + k[i + 3] * d[p + n + 3];
      for (; n < c; n++, i++) v += k[i] * d[p + n];
      r[q + o] = v;
    }
    return { w, h, c: out, d: r };
  }
  function spread(a, relu) { // 3x3 convolution, each channel on its own
    const { w, h, c, d } = a, k = take(c * 9), b = take(c), r = new Float32Array(d.length), row = w * c;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * c;
      if (y && x && y < h - 1 && x < w - 1) for (let n = 0, i = 0; n < c; n++, i += 9) {
        const q = p + n;
        const v = b[n] + k[i] * d[q - row - c] + k[i + 1] * d[q - row] + k[i + 2] * d[q - row + c] + k[i + 3] * d[q - c] + k[i + 4] * d[q] + k[i + 5] * d[q + c] + k[i + 6] * d[q + row - c] + k[i + 7] * d[q + row] + k[i + 8] * d[q + row + c];
        r[q] = relu && v < 0 ? 0 : v;
      } else for (let n = 0; n < c; n++) {
        let v = b[n];
        for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (y + j >= 0 && y + j < h && x + i >= 0 && x + i < w) v += k[n * 9 + (j + 1) * 3 + i + 1] * d[p + n + j * row + i * c];
        r[p + n] = relu && v < 0 ? 0 : v;
      }
    }
    return { w, h, c, d: r };
  }
  const unit = (a, out) => spread(mix(a, out), true);
  function first(a) { // the opening layer: 3x3, every other pixel, 3 colours to 16 channels
    const { w, h, d } = a, k = take(16 * 27), b = take(16), W2 = w >> 1, H2 = h >> 1, r = new Float32Array(W2 * H2 * 16);
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) for (let o = 0; o < 16; o++) {
      let v = b[o];
      for (let j = -1; j < 2; j++) { const yy = y * 2 + j; if (yy < 0 || yy >= h) continue;
        for (let i = -1; i < 2; i++) { const xx = x * 2 + i; if (xx < 0 || xx >= w) continue;
          const p = (yy * w + xx) * 3, m = o * 27 + (j + 1) * 3 + i + 1; v += k[m] * d[p] + k[m + 9] * d[p + 1] + k[m + 18] * d[p + 2]; } }
      r[(y * W2 + x) * 16 + o] = v > 0 ? v : 0;
    }
    return { w: W2, h: H2, c: 16, d: r };
  }
  function halve(a) { // keep the strongest of each 2x2
    const { w, h, c, d } = a, w2 = w >> 1, h2 = h >> 1, r = new Float32Array(w2 * h2 * c);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) for (let n = 0; n < c; n++) { const p = (y * 2 * w + x * 2) * c + n; r[(y * w2 + x) * c + n] = Math.max(d[p], d[p + c], d[p + w * c], d[p + w * c + c]); }
    return { w: w2, h: h2, c, d: r };
  }
  function addDoubled(a, s) { // a plus a twice-as-big copy of s
    const { w, h, c, d } = a, r = new Float32Array(d.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * c, q = ((y >> 1) * s.w + (x >> 1)) * c; for (let n = 0; n < c; n++) r[p + n] = d[p + n] + s.d[q + n]; }
    return { w, h, c, d: r };
  }
  const head = (a, n) => spread(mix(a, n), false);
  function run(rgba, w, h) { // w and h are multiples of 32
    if (!W) unpack();
    at = 0;
    const d = new Float32Array(w * h * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { d[j] = rgba[i + 2]; d[j + 1] = rgba[i + 1]; d[j + 2] = rgba[i]; } // the network wants blue first
    let a = halve(unit(first({ w, h, c: 3, d }), 16));
    a = unit(unit(a, 16), 64);
    a = halve(unit(unit(a, 64), 64));
    const s8 = unit(unit(a, 64), 64), s16 = unit(unit(halve(s8), 64), 64), s32 = unit(unit(halve(s16), 64), 64);
    const n32 = unit(s32, 64), n16 = unit(addDoubled(s16, n32), 64), n8 = unit(addDoubled(s8, n16), 64);
    const f = [unit(n8, 64), unit(n16, 64), unit(n32, 64)];
    const cls = f.map(x => head(x, 1)), box = f.map(x => head(x, 4)), obj = f.map(x => head(x, 1));
    return { cls, box, obj };
  }
  const sig = v => 1 / (1 + Math.exp(-v));
  function find(rgba, w, h, least = 0.6) {
    const { cls, box, obj } = run(rgba, w, h), all = [];
    [8, 16, 32].forEach((st, l) => {
      const { w: gw, h: gh } = cls[l];
      for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i++) {
        const q = Math.sqrt(sig(cls[l].d[i]) * sig(obj[l].d[i]));
        if (q < least) continue;
        const b = box[l].d, bw = Math.exp(b[i * 4 + 2]) * st, bh = Math.exp(b[i * 4 + 3]) * st;
        all.push({ x: (x + b[i * 4]) * st, y: (y + b[i * 4 + 1]) * st, w: bw, h: bh, q }); // x, y = middle
      }
    });
    all.sort((a, b) => b.q - a.q);
    const keep = [];
    for (const a of all) if (!keep.some(b => over(a, b) > 0.3)) keep.push(a);
    return keep;
  }
  function over(a, b) { // how much two boxes share, 0 to 1
    const x = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2), y = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
    if (x <= 0 || y <= 0) return 0;
    return (x * y) / (a.w * a.h + b.w * b.h - x * y);
  }
  return { find, run };
})();

if (typeof importScripts === 'function') self.onmessage = e => {
  const { id, rgba, w, h } = e.data;
  try { self.postMessage({ id, faces: FaceNet.find(new Uint8ClampedArray(rgba), w, h) }); } catch (err) { self.postMessage({ id, error: String(err) }); }
};
if (typeof module !== 'undefined') module.exports = FaceNet;
