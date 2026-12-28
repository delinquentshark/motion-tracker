/* Turns faces found in single frames into people: one entry per person for the whole video,
   even when they turn away, leave for a while, or the video jumps to another take.
   It goes by where someone was, how big they were, and the colours of their face, hair and clothes.
   A wrong guess only changes which bar a face lands on. Every face that was found still gets covered. */
class People {
  static LOOK = 0.42;   // seconds between looks for faces
  static HOLD = 3;      // out of sight for less than this, in the same shot, keeps the cover on
  static TAIL = 0.7;    // how long the cover stays after the last sighting

  constructor(detect, skip) { this.detect = detect; this.skip = skip || (() => false); this.all = []; this.shot = 0; this.seenAt = -9; this.back = []; this.sense = null; }

  // The colours around a face in a 4 by 5 grid, so hair and shoulders count too.
  static look(img, d) {
    const { data: p, width: W, height: H } = img, out = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let q = 0; q < 16; q++) {
        const x = Math.round(d.x + ((i + (q % 4 + 0.5) / 4) / 4 - 0.5) * d.w * 2.1), y = Math.round(d.y + ((j + ((q >> 2) + 0.5) / 4) / 5 - 0.42) * d.h * 2.3);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const o = (y * W + x) * 4; r += p[o]; g += p[o + 1]; b += p[o + 2]; n++;
      }
      out.push(n > 5 ? [r / n, g / n, b / n] : null);
    }
    return out;
  }
  static differ(a, b) { // 0 = the same colours, about 60 = nothing alike
    let v = 0, n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] && b[i]) { v += (Math.abs(a[i][0] - b[i][0]) + Math.abs(a[i][1] - b[i][1]) + Math.abs(a[i][2] - b[i][2])) / 3; n++; }
    return n > 5 ? v / n : 40;
  }
  static share(p, q) { // how much of the smaller box is inside the other
    const x = Math.min(p.x + p.w / 2, q.x + q.w / 2) - Math.max(p.x - p.w / 2, q.x - q.w / 2), y = Math.min(p.y + p.h / 2, q.y + q.h / 2) - Math.max(p.y - p.h / 2, q.y - q.h / 2);
    return x > 0 && y > 0 ? x * y / Math.min(p.w * p.h, q.w * q.h) : 0;
  }
  here(c) { return { x: c.tr.x, y: c.tr.y, w: c.w * c.tr.s, h: c.h * c.tr.s }; }
  get on() { return this.all.filter(c => c.live); }

  // Lock on to a face again, keeping the size it's measured against.
  restart(c, img, d) {
    const tr = new Tracker(img, d); tr.w = c.w; tr.h = c.h; tr.s = Math.sqrt(d.w * d.h / (c.w * c.h));
    tr.first = tr.learn(img, tr.fine); tr.lately = tr.first.slice(); tr.latelyC = tr.learn(img, tr.coarse); c.tr = tr; c.live = true; c.shot = this.shot;
  }
  // From the moment a face was spotted, follow it back towards when it appeared.
  arrive(img, d, c) {
    const rt = new Tracker(img, { x: d.x, y: d.y, w: d.w, h: d.h }), k = Math.sqrt(d.w * d.h / (c.w * c.h)), got = [];
    for (const g of this.back.slice().reverse()) { const r = rt.next(g.img); if (!r.ok) break; got.unshift({ t: g.t, x: r.x, y: r.y, s: r.s * k }); }
    return got;
  }

  async see(f) { // {t, img}, in order
    const { t, img } = f; this.last = t; this.step = this.prev === undefined ? 1 / 30 : t - this.prev; this.prev = t;
    if (!this.sense) this.sense = new Tracker(img, { x: img.width / 2, y: img.height / 2, w: 20, h: 20 });
    else if (this.sense.isCut(img)) { this.shot++; this.alike = t - (this.cutAt ?? -9) < 0.2 ? Math.max(this.alike, this.sense.last.like, 0.6) : this.sense.last.like; this.cutAt = t; /* several in a row is a fast camera move, not a cut */ (this.cuts ||= []).push([t, this.alike]); this.back = []; this.seenAt = -9; for (const c of this.all) c.live = false; }
    for (const c of this.on) { const r = c.tr.next(img); if (r.ok) c.pts.push({ t, x: r.x, y: r.y, s: r.s }); }
    this.busy = (this.busy || 0) * 0.85 + Math.min(40, this.sense.last?.diff || 0) * 0.15; // how much the picture is changing
    if (t - this.seenAt < People.LOOK * (this.busy > 9 ? 0.4 : this.busy > 5 ? 0.65 : 1)) { this.back.push(f); return; }
    this.seenAt = t; this.match(await this.detect(img), f); this.back = [];
    for (const c of this.on) if (t - c.met > 1.3) c.live = false;
  }

  match(got, f) {
    const { t, img } = f, pairs = [];
    got = got.map(d => ({ ...d, look: People.look(img, d) }));
    for (const c of this.all) for (const d of got) {
      const near = c.shot === this.shot, r = c.live ? this.here(c) : c.at, big = Math.sqrt(d.w * d.h), dt = t - c.met;
      const far = Math.hypot(d.x - r.x, d.y - r.y) / Math.max(big, Math.sqrt(r.w * r.h)), size = Math.abs(Math.log(big / Math.sqrt(c.at.w * c.at.h))), diff = Math.min(People.differ(c.look, d.look), People.differ(c.lately, d.look));
      let cost = null;
      if (c.live && People.share(r, d) > 0.35) cost = far * 0.4 + diff / 60;
      else if (near && far < 1.2 + Math.min(dt, 4) * 0.4 && size < 0.8 && diff < 46) cost = 0.3 + far * 0.5 + diff / 45;
      else if (!near && t - c.met < 2 && far < 1.7 && size < 0.6 && diff < (this.alike > 0.5 ? 40 : 22)) cost = 0.5 + far * 0.5 + diff / 40; // a jump to another take of the same scene: people are usually still about where they were
      else if (size < 1.2 && diff < 20) cost = 1.6 + diff / 30; // somewhere else, but clearly the same look
      if (cost !== null && (d.q > 0.72 || cost < 0.3 || (c.live && People.share(r, d) > 0.35))) pairs.push([cost, c, d]); // a faint one only counts where a face already was
    }
    const who = new Set(), what = new Set();
    for (const [, c, d] of pairs.sort((a, b) => a[0] - b[0])) if (!who.has(c) && !what.has(d)) { who.add(c); what.add(d); this.found(c, d, f); }
    for (const d of got) if (!what.has(d) && d.q > 0.72 && !this.skip(t, img, d)) this.meet(d, f);
  }

  meet(d, f) { // someone new
    const c = { w: d.w, h: d.h, pts: [], gaps: [], hits: 1, best: d.q, look: d.look, lately: d.look, met: f.t, at: { x: d.x, y: d.y, w: d.w, h: d.h } };
    this.restart(c, f.img, d); c.pts = [...this.arrive(f.img, d, c), { t: f.t, x: d.x, y: d.y, s: 1 }]; this.all.push(c);
  }

  found(c, d, f) { // someone seen before
    const { t, img } = f, was = c.met, r = this.here(c), same = c.shot === this.shot, steady = c.live && People.share(r, d) > 0.45 && Math.abs(Math.log(Math.sqrt(d.w * d.h / (r.w * r.h)))) < 0.3 && Math.hypot(d.x - r.x, d.y - r.y) < d.w * 0.35;
    c.met = t; c.hits++; c.best = Math.max(c.best, d.q);
    if (steady) { // a nudge towards where the face really is
      c.tr.x += (d.x - c.tr.x) * 0.4; c.tr.y += (d.y - c.tr.y) * 0.4; c.tr.s += (Math.sqrt(d.w * d.h / (c.w * c.h)) - c.tr.s) * 0.4;
      const p = { t, x: c.tr.x, y: c.tr.y, s: c.tr.s }, e = c.pts[c.pts.length - 1]; if (e.t === t) Object.assign(e, p); else c.pts.push(p);
      if (t - was > 0.9) c.gaps.push([was, t, 1]); // followed, but the face itself wasn't visible: worth a look
    } else {
      const begin = [...this.arrive(img, d, c)], now = { t, x: d.x, y: d.y, s: Math.sqrt(d.w * d.h / (c.w * c.h)) }; begin.push(now);
      if (same) {
        const upTo = c.pts.filter(p => p.t <= was + 1e-4), out = t - was > 0.6 && upTo.length > 1 && People.leaving(upTo, img.width, img.height, c.w * upTo[upTo.length - 1].s, c.h * upTo[upTo.length - 1].s, t - was), long = t - was > People.HOLD || !!out;
        c.pts = c.pts.filter(p => p.t <= was + (long ? 0 : 1e-4)); const e = c.pts[c.pts.length - 1];
        if (long) { c.pts.push({ ...e, t: was + People.TAIL, ...(out ? { x: e.x + out.vx * People.TAIL, y: e.y + out.vy * People.TAIL } : {}) }); begin[0].j = 1; c.gaps.push([was + People.TAIL, begin[0].t - this.step * 0.6]); c.pts.push(...begin); }
        else { const from = begin.filter(p => p.t > was + 1e-4); c.pts.push(...(t - was > People.LOOK * 1.6 ? from : [now])); if (t - was > 0.5) c.gaps.push([was, from[0].t, 1]); }
      } else {
        const end = Math.min(was + People.TAIL, this.endOf(c)); c.pts = c.pts.filter(p => p.t <= end + 1e-4); const e = c.pts[c.pts.length - 1]; begin[0].j = 1;
        if (begin[0].t - e.t > this.step * 1.7) { if (e.t < end - this.step) c.pts.push({ ...e, t: end }); if (begin[0].t - end > this.step * 1.7) c.gaps.push([end + this.step * 0.4, begin[0].t - this.step * 0.6]); }
        c.pts.push(...begin);
      }
      this.restart(c, img, d);
    }
    c.at = { x: d.x, y: d.y, w: d.w, h: d.h }; c.shot = this.shot; c.left = undefined;
    c.lately = d.look; if (c.hits < 12) c.look = c.look.map((v, i) => (v && d.look[i] ? v.map((q, n) => q + (d.look[i][n] - q) / c.hits) : v || d.look[i]));
  }
  // Heading out of the picture when last seen? Then the cover should go with them, not hang around at the edge.
  static leaving(p, W, H, w, h, gone = 0) { // p = the last few points {t, x, y, s}, gone = seconds since
    const b = p[p.length - 1], a = p.find(q => b.t - q.t < 0.35); if (!a || b.t - a.t < 0.05) return null;
    if (gone > 0.9 && (b.x < w * 0.42 || b.x > W - w * 0.42 || b.y < h * 0.42 || b.y > H - h * 0.42)) return { vx: 0, vy: 0 }; // half out already, and not back soon
    const vx = (b.x - a.x) / (b.t - a.t), vy = (b.y - a.y) / (b.t - a.t), x = b.x + vx * 0.4, y = b.y + vy * 0.4;
    return (x < w * 0.1 && vx < 0) || (x > W - w * 0.1 && vx > 0) || (y < h * 0.1 && vy < 0) || (y > H - h * 0.1 && vy > 0) ? { vx, vy } : null;
  }
  endOf(c) { return c.shot === this.shot || this.cutAt === undefined ? Infinity : c.left ??= c.pts[c.pts.length - 1].t; }

  finish() {
    for (const c of this.all) { // stop a little after the last time the face was really there
      c.pts = c.pts.filter(p => p.t <= c.met + People.TAIL); c.gaps = c.gaps.filter(g => g[1] - g[0] > 0.02);
    }
    return this.all.filter(c => c.best > 0.86 || (c.hits > 1 && c.best > 0.74) || c.hits > 3); // a couple of faint glimpses is usually a window or a pattern
  }
}

/* Follows one thing, with help when that thing is a face: if it's lost, or the video jumps, it looks for the same person again. */
class Finder {
  constructor(detect) { this.detect = detect; this.face = null; this.lookedAt = 0; this.sureAt = 0; this.jump = false; this.veto = null; } // veto(box) = true when another object is already there
  // Routine checks only look around where the face should be, which is several times quicker.
  async nearby(img) {
    const g = this.guess(), z = Math.ceil(Math.max(g.w, g.h) * 2.4 / 32) * 32, w = Math.min(img.width, z), h = Math.min(img.height, z); if (w * h > img.width * img.height * 0.6) return null;
    const x0 = Math.round(Math.max(0, Math.min(img.width - w, g.x - w / 2))), y0 = Math.round(Math.max(0, Math.min(img.height - h, g.y - h / 2))), data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x0 + w) * 4), y * w * 4);
    try { for (const c of await this.detect({ width: w, height: h, data })) { const d = { ...c, x: c.x + x0, y: c.y + y0 }; if (People.share(g, d) > 0.3) return { ...d, look: People.look(img, d) }; } } catch {}
    return null;
  }
  async faces(img) { try { return (await this.detect(img)).map(d => ({ ...d, look: People.look(img, d) })); } catch { return []; } }

  async start(img, box, t) { // box = {x, y, w, h, a}
    this.tr = new Tracker(img, box); this.sense = new Tracker(img, { x: img.width / 2, y: img.height / 2, w: 20, h: 20 }); this.lookedAt = this.sureAt = t;
    if (this.tr.detail < 5) return false;
    let best = null; const got = await this.faces(img); for (const d of got) { const v = People.share(box, d), k = box.w * box.h / (d.w * d.h); if (v > 0.55 && k > 0.35 && k < 60 && (!best || (k < 7 ? 0 : k) - v < best.k - best.v)) best = { v, d, k: k < 7 ? 0 : k }; } this.loose = !!best?.k; // loose = much bigger than the face, like a whole person
    if (best) { const d = best.d; this.face = { look: d.look, lately: d.look, dx: (box.x - d.x) / d.w, dy: (box.y - d.y) / d.h, others: got.filter(o => o !== d), k: Math.sqrt(box.w * box.h / (d.w * d.h)), size: Math.sqrt(d.w * d.h), x: d.x, y: d.y }; }
    return true;
  }
  // Where the face should be, going by the tracker.
  guess() { const f = this.face, z = f.size * (this.tr.s / (f.s || 1)); return { x: this.tr.x - f.dx * z, y: this.tr.y - f.dy * z, w: z * 0.88, h: z * 1.13 }; }

  // Same person? near = still in the same shot, alike = the video jumped but the scene is the same.
  pick(got, how) {
    const f = this.face, r = how === 'near' ? this.guess() : { x: f.x, y: f.y }; let best = null;
    for (const d of got) {
      if (this.veto?.(this.frame(d))) continue;
      const big = Math.sqrt(d.w * d.h), far = Math.min(Math.hypot(d.x - r.x, d.y - r.y), Math.hypot(d.x - f.x, d.y - f.y)) / Math.max(big, f.size), size = Math.abs(Math.log(big / f.size)), diff = Math.min(People.differ(f.look, d.look), People.differ(f.lately, d.look));
      const fit = (look, x, y) => People.differ(look, d.look) / 40 + (how === 'away' ? 0 : Math.hypot(d.x - x, d.y - y) / f.size * 0.5);
      if (f.others.some(o => fit(o.look, o.x, o.y) < Math.min(fit(f.look, f.x, f.y), fit(f.lately, f.x, f.y)))) continue; // that's somebody else
      const ok = how === 'near' ? far < 2 && size < (diff < 26 ? 0.8 : diff < 33 && far < 0.7 ? 0.3 : 0) : (how === 'alike' && far < 1.7 && size < 0.6 && diff < 40) || diff < 20;
      const cost = far * 0.5 + diff / 40; if (ok && (!best || cost < best.cost)) best = { cost, d };
    }
    return best?.d;
  }
  // Where the object's own frame would sit on this face.
  frame(d) { const f = this.face, o = this.tr, s = f.k * Math.sqrt(d.w * d.h) / Math.sqrt(o.w * o.h); return { x: d.x + f.dx * d.w, y: d.y + f.dy * d.h, w: o.w * s, h: o.h * s, s }; }
  // Not sure enough to use, but worth showing: the free face that looks most like the right one.
  likely(got) {
    const f = this.face; let best = null;
    for (const d of got) { const q = 0.95 - Math.min(People.differ(f.look, d.look), People.differ(f.lately, d.look)) / 100; if (q < 0.6 || (best && q < best.q) || this.veto?.(this.frame(d)) || f.others.some(o => People.differ(o.look, d.look) < 14)) continue; best = { ...this.frame(d), q }; }
    return best;
  }
  // A face right where it should be, but is it the same one? Someone walking in front gives a sudden change of size and colours.
  same(d) { const f = this.face, diff = Math.min(People.differ(f.look, d.look), People.differ(f.lately, d.look)), size = Math.abs(Math.log(Math.sqrt(d.w * d.h) / f.size)); return size < (diff < 26 ? 0.7 : diff < 36 ? 0.36 : diff < 46 ? 0.2 : 0); }
  // Its face can't be seen and a bigger one is right there: somebody walked in front.
  blocked(got) { const g = this.guess(), f = this.face, by = q => got.some(d => d.w * d.h > g.w * g.h * 0.8 && Math.abs(d.x - q.x) < d.w * 0.95 + g.w * 0.3 && Math.abs(d.y - q.y) < d.h * 1.6 && !this.same(d)); return by(g) || by(f); }
  seen(d, got) { const f = this.face; if (got) f.others = got.filter(o => o !== d); f.x = d.x; f.y = d.y; f.lately = d.look; f.size = Math.sqrt(d.w * d.h); f.s = this.tr.s; }
  lock(img, d) { // start again on this face, keeping the size it's measured against
    const f = this.face, o = this.tr, z = Math.sqrt(d.w * d.h), s = f.k * z / Math.sqrt(o.w * o.h), x = d.x + f.dx * d.w, y = d.y + f.dy * d.h, tr = new Tracker(img, { x, y, w: o.w * s, h: o.h * s, a: 0 });
    tr.w = o.w; tr.h = o.h; tr.s = s; tr.first = tr.learn(img, tr.fine); tr.firstC = tr.learn(img, tr.coarse); tr.lately = tr.first.slice(); tr.latelyC = tr.firstC.slice(); this.tr = tr; this.seen(d);
    return { x, y, s, ok: true };
  }

  async next(img, t) { // {x, y, s, ok, jump}: jump = it moved there in an instant, so don't glide to it
    const cut = this.sense.isCut(img); if (cut) { this.how = this.sense.last.like > 0.5 || (this.how === 'alike' && Math.abs(t - this.cutAt) < 0.2) ? 'alike' : 'away'; this.jump = true; this.cutAt = t; }
    this.busy = (this.busy || 0) * 0.85 + Math.min(40, this.sense.last?.diff || 0) * 0.15; const wait = 0.45 * (this.busy > 9 ? 0.4 : this.busy > 5 ? 0.65 : 1);
    let r = this.tr.next(img);
    if (this.face) {
      const since = Math.abs(t - this.lookedAt);
      if (this.loose) {
        if (cut || (!r.ok && since >= 0.12) || since >= wait) {
          this.lookedAt = t; const got = await this.faces(img), f = this.face, T = this.tr, d = this.pick(got, this.jump ? this.how : 'near');
          if (d && (!r.ok || cut || this.doubt)) { this.doubt = false; if (f.home) Object.assign(f, f.home); r = this.lock(img, d); this.sureAt = t; }
          else if (d) { // free to move a little against the face, but not to slide off the person
            const h = (f.home ||= { dx: f.dx, dy: f.dy, k: f.k }); f.dx = (T.x - d.x) / d.w; f.dy = (T.y - d.y) / d.h; f.k = Math.sqrt(T.w * T.h / (d.w * d.h)) * T.s; this.sureAt = t;
            if (Math.hypot(f.dx - h.dx, f.dy - h.dy) > 0.6 || Math.abs(Math.log(f.k / h.k)) > 0.3) { Object.assign(f, h); r = this.lock(img, d); } else this.seen(d, got);
          }
          else if (r.ok && !cut && (this.blocked(got) || this.tr.like(img) < 0.5)) { const drop = this.doubt ? undefined : this.sureAt; this.doubt = true; r = { ok: false, drop }; }
        }
      } else if (cut || (!r.ok && since >= 0.12) || since >= wait) {
        this.lookedAt = t; const quick = r.ok && !cut && await this.nearby(img), got = quick ? null : await this.faces(img), on = quick || (r.ok && !cut && got.find(d => People.share(this.guess(), d) > 0.3));
        if (on && !cut && !this.same(on)) { const drop = this.doubt ? undefined : this.sureAt; this.doubt = true; r = { ok: false, drop }; } // somebody else is in front
        else if (on) { this.doubt = false; // still on it: ease back to the middle, so it can't creep off
          const f = this.face, T = this.tr, x = on.x + f.dx * on.w, y = on.y + f.dy * on.h, s = f.k * Math.sqrt(on.w * on.h) / Math.sqrt(T.w * T.h); this.sureAt = t;
          if (Math.hypot(x - T.x, y - T.y) > on.w * 0.09 || Math.abs(Math.log(s / T.s)) > 0.12) r = this.lock(img, on); // off by enough to matter: learn it afresh from the right spot
          this.seen(on, got);
        } else if (!cut && !this.doubt && got && this.blocked(got) && !this.pick(got, 'near')) { this.doubt = true; r = { ok: false, drop: this.sureAt }; }
        else if (!cut && !this.doubt && got && Math.abs(t - this.sureAt) > 1 && this.tr.like(img) < 0.45 && !this.pick(got, 'near')) { this.doubt = true; r = { ok: false, drop: this.sureAt }; } // no face for a while, and it doesn't look like the same thing any more
        else { const d = this.pick(got, this.jump ? this.how : 'near'); if (d) { const from = this.sureAt, slid = r.ok && !this.jump && !this.doubt; this.doubt = false; r = this.lock(img, d); this.sureAt = t; if (slid) r.since = from; } } // it had slid on to something else: that stretch doesn't count
      }
    }
    if (this.doubt) r = { ok: false, drop: r.drop };
    return this.done(r);
  }
  // It's been gone a while: look all over the picture.
  async seek(img, t) {
    const cut = this.sense.isCut(img); if (cut) { this.how = this.sense.last.like > 0.5 && !this.jump ? 'alike' : 'away'; this.jump = true; this.cutAt = t; }
    this.goneAt ??= t; if (cut) this.goneAt = t;
    if (Math.abs(t - this.lookedAt) < Math.min(1, 0.16 + Math.abs(t - this.goneAt) * 0.06) && !cut) return { ok: false }; // less often the longer it's gone
    this.lookedAt = t; let maybe = null;
    if (this.face) { const got = await this.faces(img), d = this.pick(got, this.jump ? this.how : 'near'); if (d) { this.sureAt = t; if (this.face.home) Object.assign(this.face, this.face.home); return this.done(this.lock(img, d)); } maybe = this.likely(got); }
    const h = this.tr.hunt(img, 0.9, this.veto); if (h) return this.done(h);
    const n = this.tr.near; if (!maybe && n && n.q > (this.face ? 0.82 : 0.68)) maybe = n;
    return { ok: false, maybe };
  }
  done(r) { if (!r.ok) return r; const jump = this.jump; this.jump = this.doubt = false; this.goneAt = undefined; return { ...r, jump }; }
}
if (typeof module !== 'undefined') module.exports = People, module.exports.Finder = Finder;
