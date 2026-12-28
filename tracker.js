/* Follows a patch of picture from frame to frame.
   It compares the patch with nearby places in the next frame (weighted colour correlation),
   using two memories: how the object looked at the start, and how it looked lately.
   Units are pixels of the small working frame that the app hands in. */
class Tracker {
  static SIZE = 80;      // the app scales frames so the object is about this many pixels
  static LOST = 0.55;    // below this match score the frame doesn't count
  static FOUND = 0.62;   // needed to pick the object up again after missing it

  constructor(img, box) {
    this.w = box.w; this.h = box.h;
    this.x = box.x; this.y = box.y; this.s = 1; this.a = box.a || 0; // a = tilt
    this.vx = 0; this.vy = 0; this.miss = 0;
    const n = 24, r = Math.min(3, Math.max(1 / 3, box.w / box.h));
    this.fine = Tracker.grid(Math.round(n * Math.sqrt(r)), Math.round(n / Math.sqrt(r)));
    this.coarse = Tracker.grid(Math.round(12 * Math.sqrt(r)), Math.round(12 / Math.sqrt(r)));
    this.first = this.learn(img, this.fine);
    this.lately = this.first.slice();
    this.latelyC = this.learn(img, this.coarse);
    this.firstC = this.latelyC.slice();
    this.detail = this.spread(img);
    this.whole = this.thumb(img); this.stir = 4; this.cut = false;
  }

  // A tiny grey copy of the whole frame, for noticing when the video cuts to another shot.
  thumb(img) {
    const { data: d, width: W, height: H } = img, nx = 24, ny = 16, a = new Float32Array(nx * ny), sx = W / nx, sy = H / ny;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let v = 0;
      for (let q = 0; q < 9; q++) { const p = (((j + ((q / 3 | 0) + 0.5) / 3) * sy | 0) * W + ((i + (q % 3 + 0.5) / 3) * sx | 0)) * 4; v += d[p] * 0.3 + d[p + 1] * 0.6 + d[p + 2] * 0.1; }
      a[j * nx + i] = v / 9;
    }
    return a;
  }
  isCut(img) {
    const a = this.whole, b = (this.whole = this.thumb(img)), n = a.length;
    let ma = 0, mb = 0, diff = 0, aa = 0, bb = 0, ab = 0;
    for (let i = 0; i < n; i++) { ma += a[i] / n; mb += b[i] / n; diff += Math.abs(a[i] - b[i]) / n; }
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; aa += x * x; bb += y * y; ab += x * y; }
    const like = ab / (Math.sqrt(aa * bb) + 1e-6), hit = diff > 8 && diff > this.stir * 3 && like < 0.75;
    this.last = { diff, like };
    if (!hit) this.stir += (Math.min(diff, 30) - this.stir) * 0.2;
    this.stir = Math.max(this.stir, 1);
    return hit;
  }

  static grid(nx, ny) {
    const g = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u = (i + 0.5) / nx - 0.5, v = (j + 0.5) / ny - 0.5;
      g.push(u, v, Math.exp(-(u * u + v * v) * 3.2)); // the middle of the frame matters most
    }
    const a = new Float32Array(g);
    let sum = 0;
    for (let k = 2; k < a.length; k += 3) sum += a[k];
    for (let k = 2; k < a.length; k += 3) a[k] /= sum;
    return a;
  }

  // Read the patch at (x, y, scale) into out as r,g,b triples, evened out for brightness and contrast.
  read(img, g, x, y, s, a, out) {
    const { data: d, width: W, height: H } = img, w = this.w * s, h = this.h * s, co = Math.cos(a), si = Math.sin(a);
    let mr = 0, mg = 0, mb = 0, o = 0;
    for (let k = 0; k < g.length; k += 3, o += 3) {
      const u = g[k] * w, v = g[k + 1] * h;
      let px = x + u * co - v * si, py = y + u * si + v * co;
      px = px < 0 ? 0 : px > W - 1.001 ? W - 1.001 : px;
      py = py < 0 ? 0 : py > H - 1.001 ? H - 1.001 : py;
      const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = (iy * W + ix) * 4, j = i + W * 4;
      const m = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, e = fx * fy, q = g[k + 2];
      const R = d[i] * m + d[i + 4] * b + d[j] * c + d[j + 4] * e;
      const G = d[i + 1] * m + d[i + 5] * b + d[j + 1] * c + d[j + 5] * e;
      const B = d[i + 2] * m + d[i + 6] * b + d[j + 2] * c + d[j + 6] * e;
      out[o] = R; out[o + 1] = G; out[o + 2] = B;
      mr += R * q; mg += G * q; mb += B * q;
    }
    let v = 0;
    for (let k = 2, p = 0; k < g.length; k += 3, p += 3) {
      const R = (out[p] -= mr), G = (out[p + 1] -= mg), B = (out[p + 2] -= mb);
      v += g[k] * (R * R + G * G + B * B);
    }
    return Math.sqrt(v) || 1e-6;
  }

  learn(img, g) {
    const t = new Float32Array(g.length), n = this.read(img, g, this.x, this.y, this.s, this.a, t);
    for (let i = 0; i < t.length; i++) t[i] /= n;
    return t;
  }

  spread(img) { return this.read(img, this.fine, this.x, this.y, this.s, this.a, new Float32Array(this.fine.length)); }

  score(img, g, t, x, y, s, a) {
    const buf = (g.buf ||= new Float32Array(g.length)), n = this.read(img, g, x, y, s, a, buf);
    let sum = 0;
    for (let k = 0; k < g.length; k += 3) sum += g[k + 2] * (t[k] * buf[k] + t[k + 1] * buf[k + 1] + t[k + 2] * buf[k + 2]);
    return sum / Math.max(n, 2);
  }

  // How much the picture at its current spot still looks like it did at the start.
  like(img) { return this.score(img, this.fine, this.first, this.x, this.y, this.s, this.a); }

  // Creep uphill from a rough position to the best nearby one, in ever smaller steps.
  climb(img, t, p, step) {
    // Sudden size changes are nearly always a mistake, so they have to earn their place.
    const calm = (S, A) => 20 * Math.log(S / this.s) ** 2 + 4 * (A - this.a) ** 2;
    let { x, y, s, a } = p, best = this.score(img, this.fine, t, x, y, s, a) - calm(s, a);
    for (let ds = 0.02; step > 0.06; step /= 2, ds /= 1.7) {
      for (let go = 0, moved = true; moved && go < 6; go++) {
        moved = false;
        for (const [dx, dy, c, r] of [[step, 0, 0, 0], [-step, 0, 0, 0], [0, step, 0, 0], [0, -step, 0, 0], [0, 0, ds, 0], [0, 0, -ds, 0], [0, 0, 0, ds * 1.5], [0, 0, 0, ds * -1.5]]) {
          const S = s * (1 + c), A = a + r;
          if (Math.abs(S / this.s - 1) > 0.09 || S < 0.25 || S > 5) continue;
          const q = this.score(img, this.fine, t, x + dx, y + dy, S, A) - calm(S, A);
          if (q > best + 1e-5) { best = q; x += dx; y += dy; s = S; a = A; moved = true; }
        }
      }
    }
    return { x, y, s, a, q: best + calm(s, a) };
  }

  // Look for the object anywhere in the frame, at several sizes. Used after it has been out of sight.
  hunt(img, least = 0.9, veto = null) { // strict on purpose: matching the wrong thing is worse than not finding it
    this.whole = this.thumb(img);
    const was = this.s, tilt = this.a, hits = [];
    for (const s of [0.6, 0.78, 1, 1.28, 1.65]) {
      const w = this.w * s, h = this.h * s, st = Math.max(3, Math.min(w, h) / 9);
      for (let y = h * 0.3; y < img.height - h * 0.3; y += st) for (let x = w * 0.3; x < img.width - w * 0.3; x += st) {
        const q = this.score(img, this.coarse, this.firstC, x, y, s, 0);
        if (q > 0.45) hits.push([q, x, y, s, st]);
      }
    }
    hits.sort((a, b) => b[0] - a[0]);
    let best = null; const tried = [];
    for (const [, x, y, s, st] of hits) {
      if (tried.length > 7) break;
      if (tried.some(t => Math.hypot(t[0] - x, t[1] - y) < st * 2 && Math.abs(t[2] / s - 1) < 0.2)) continue;
      tried.push([x, y, s]); this.s = s; this.a = 0;
      const c = this.climb(img, this.first, { x, y, s, a: 0 }, st / 2), rich = this.read(img, this.fine, c.x, c.y, c.s, c.a, new Float32Array(this.fine.length)) / this.detail;
      if (rich < 0.5 || rich > 2) continue; // much flatter or busier than the real thing
      if (veto?.({ x: c.x, y: c.y, w: this.w * c.s, h: this.h * c.s })) continue; // something else has that spot
      if (!best || c.q > best.q) best = c;
    }
    this.s = was; this.a = tilt; this.near = best;
    if (!best || best.q < least + (best.s < 0.8 ? 0.03 : 0)) return null; // small matches are blurrier, so they look alike more easily
    Object.assign(this, { x: best.x, y: best.y, s: best.s, a: best.a, vx: 0, vy: 0, miss: 0, cut: false });
    this.lately = this.learn(img, this.fine); this.latelyC = this.learn(img, this.coarse);
    return { x: best.x, y: best.y, s: best.s, q: best.q, ok: true };
  }

  // Returns {x, y, s, q, ok}; ok is false when the object can't be seen in this frame.
  next(img) {
    if (this.isCut(img)) { this.cut = true; this.vx = this.vy = 0; } // a new shot: only a near-perfect match counts
    const size = Math.max(this.w, this.h) * this.s;
    const px = this.x + this.vx * 0.8, py = this.y + this.vy * 0.8;
    const R = Math.max(12, size * 0.55) * (1 + Math.min(this.miss, 12) * 0.12) + Math.hypot(this.vx, this.vy) * 0.6;
    const st = Math.max(2, Math.min(this.w, this.h) * this.s / 16), hits = [];
    for (let dy = -R; dy <= R; dy += st) for (let dx = -R; dx <= R; dx += st) {
      const d = (dx * dx + dy * dy) / (R * R);
      if (d > 1) continue;
      hits.push([this.score(img, this.coarse, this.latelyC, px + dx, py + dy, this.s, this.a) - 0.12 * d, px + dx, py + dy]);
    }
    hits.sort((a, b) => b[0] - a[0]);
    const tops = [{ x: this.x, y: this.y, s: this.s, a: this.a }];
    for (const h of hits) {
      if (tops.length > 3) break;
      if (tops.every((t, i) => !i || Math.hypot(t.x - h[1], t.y - h[2]) > st * 2.5)) tops.push({ x: h[1], y: h[2], s: this.s, a: this.a });
    }
    let a = null;
    for (const t of tops) {
      const c = this.climb(img, this.lately, t, st);
      c.v = c.q - 0.1 * ((c.x - px) ** 2 + (c.y - py) ** 2) / (R * R);
      if (!a || c.v > a.v) a = c;
    }
    // Check against the very first look, so small errors don't pile up into drift.
    const b = this.climb(img, this.first, a, Math.max(1, st / 2));
    const near = Math.hypot(b.x - a.x, b.y - a.y) < size * 0.2;
    let k = near ? Math.min(1, Math.max(0, (b.q - 0.6) / 0.25)) : 0;
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, s = this.s + (a.s - this.s) * 0.4 * (1 - k) + (b.s - this.s) * k;
    const tilt = a.a + (b.a - a.a) * k;
    const q = Math.max(a.q, near ? b.q : 0);
    const inside = x > 0 && y > 0 && x < img.width && y < img.height;
    const ok = inside && q > (this.cut ? 0.88 : this.miss ? Tracker.FOUND : Tracker.LOST);
    if (!ok) {
      this.miss++;
      this.x += this.vx; this.y += this.vy; this.vx *= 0.9; this.vy *= 0.9;
      return { x: this.x, y: this.y, s: this.s, q, ok };
    }
    const gap = this.miss + 1;
    if (!this.miss) { this.vx += (x - this.x - this.vx) * 0.6; this.vy += (y - this.y - this.vy) * 0.6; }
    this.miss = 0; this.cut = false; this.x = x; this.y = y; this.s = s; this.a = tilt;
    if (q > 0.72) {
      const m = 0.14, f = this.learn(img, this.fine), c = this.learn(img, this.coarse);
      for (let i = 0; i < f.length; i++) this.lately[i] += (f[i] - this.lately[i]) * m;
      for (let i = 0; i < c.length; i++) this.latelyC[i] += (c[i] - this.latelyC[i]) * m;
    }
    return { x, y, s, q, ok, gap };
  }
}
if (typeof module !== 'undefined') module.exports = Tracker;
