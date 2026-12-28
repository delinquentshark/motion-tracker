'use strict';
/* Plays several files as if they were one long video. Each file is a reel: it starts at off on a shared clock and lasts len.
   The rest of the app only sees that clock, so an effect at 73.2 s belongs to whichever file covers that moment. */
class Player extends EventTarget {
  constructor(first) { super(); this.first = first; this.reels = []; this.now = null; this.fast = 1; this.quiet = false; this.loud = 1; this.onframe = null; this.onreel = null; }
  // el = a <video>, or a Still for a photo
  add(id, el, off, len) {
    const r = { id, el, off, len, on: new AbortController() }; this.reels.push(r); this.reels.sort((a, b) => a.off - b.off); if (!this.now) this.now = r;
    for (const n of ['play', 'pause', 'ended', 'seeked', 'canplay']) el.addEventListener(n, () => { if (r === this.now) this.dispatchEvent(new Event(n)); }, { signal: r.on.signal });
    if (el instanceof Still) el.onframe = t => { if (r === this.now) this.onframe?.(off + t); };
    else if (Player.frames) { const f = (_, m) => { if (r.on.signal.aborted) return; if (r === this.now) this.onframe?.(off + m.mediaTime); el.requestVideoFrameCallback(f); }; el.requestVideoFrameCallback(f); }
    return r;
  }
  clear() { for (const r of this.reels) { r.on.abort(); r.el.pause(); if (r.el !== this.first && r.el.remove) { r.el.removeAttribute('src'); r.el.load(); r.el.remove(); } } this.reels = []; this.now = null; }
  at(t) { let r = this.reels[0]; for (const q of this.reels) if (q.off <= t + 0.5) r = q; return r; }
  get el() { return this.now?.el || this.first; }
  get pic() { return this.el.pic || this.el; } // what to draw
  get videoWidth() { return this.el.videoWidth; }
  get videoHeight() { return this.el.videoHeight; }
  get paused() { return this.el.paused; }
  get seeking() { return this.el.seeking; }
  get readyState() { return this.el.readyState; }
  get currentTime() { return (this.now?.off || 0) + this.el.currentTime; }
  set currentTime(t) {
    const r = this.at(t); if (!r) return; const here = t - r.off;
    if (r !== this.now) {
      const was = this.now, going = was && !was.el.paused; this.now = r; was?.el.pause();
      if (Math.abs(r.el.currentTime - here) > 0.02 || r.el.ended) r.el.currentTime = here; else setTimeout(() => { if (r === this.now) this.dispatchEvent(new Event('seeked')); });
      this.set(r.el); if (going) r.el.play()?.catch(() => {}); this.onreel?.(r); return;
    }
    r.el.currentTime = here;
  }
  cue(t) { const r = this.at(t); if (r && r !== this.now && Math.abs(r.el.currentTime - (t - r.off)) > 0.02 && !r.el.seeking) r.el.currentTime = t - r.off; } // have the next file ready
  set(el) { el.playbackRate = this.fast; el.muted = this.quiet; el.volume = this.loud; }
  play() { this.set(this.el); return this.el.play(); }
  pause() { this.el.pause(); }
  set playbackRate(v) { this.fast = v; this.el.playbackRate = v; }
  set muted(v) { this.quiet = v; for (const r of this.reels) r.el.muted = v; }
  set volume(v) { this.loud = v; for (const r of this.reels) r.el.volume = v; }
}
Player.frames = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

// A photo that behaves like a video of a moment that doesn't change.
class Still extends EventTarget {
  constructor(pic, len) { super(); this.pic = pic; this.duration = len; this.videoWidth = pic.width; this.videoHeight = pic.height; this.readyState = 4; this.paused = true; this.ended = this.seeking = false; this.t = 0; this.playbackRate = 1; this.onframe = null; }
  get currentTime() { return this.t; }
  set currentTime(t) { this.t = Math.max(0, Math.min(this.duration, t)); this.ended = false; this.last = performance.now(); setTimeout(() => { this.onframe?.(this.t); this.dispatchEvent(new Event('seeked')); }); }
  async play() {
    if (!this.paused) return; this.paused = false; this.last = performance.now(); this.dispatchEvent(new Event('play'));
    const f = () => {
      if (this.paused) return; const n = performance.now(); this.t = Math.min(this.duration, this.t + (n - this.last) / 1000 * this.playbackRate); this.last = n; this.onframe?.(this.t);
      if (this.t >= this.duration) { this.paused = this.ended = true; this.dispatchEvent(new Event('pause')); return this.dispatchEvent(new Event('ended')); } requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }
  pause() { if (this.paused) return; this.paused = true; this.dispatchEvent(new Event('pause')); }
}
