// Slow-motion playback that stops at the key moment of each rep and explains it. Also records the saved video.
import { frameAt, setStats } from './engine.js';
import { composite, cropFor, endCard, PRAISE } from './draw.js';

const readTime = s => Math.max(2.4, s.split(' ').length / 3.4);

/** One stop per rep. A correction is explained in full the first time and kept short when it repeats. */
export function moments(A) {
  const told = new Set();
  return A.reps.map(r => {
    const f = r.fix, id = f ? f.id : 'good', short = told.has(id); told.add(id);
    const c = f || { ...PRAISE, joints: A.spec.main, level: 'ok', at: r.i };
    return { t: A.t[c.at], rep: r, ...c, short, hold: short ? 1.3 : readTime(`${c.title} ${c.why}`) };
  }).sort((a, b) => a.t - b.t);
}

export class Player {
  /** draw(time, card) is called for every shown video frame; card is set while a stop is being explained. */
  constructor(video, A, draw, { speed = 0.5, coach = true, onState, onEnd } = {}) {
    Object.assign(this, { v: video, A, draw, coach, onState, onEnd, list: moments(A), next: 0, playing: false, card: null, dead: false });
    this.v.muted = true; this.speed = speed; this.t = 0;
    this.tick = this.tick.bind(this);
    if (video.requestVideoFrameCallback) {
      const cb = (_, m) => { if (this.dead) return; this.shown = m.mediaTime; video.requestVideoFrameCallback(cb); };
      video.requestVideoFrameCallback(cb);
    }
    requestAnimationFrame(this.tick);
  }
  get end() { return this.A.t[this.A.n - 1]; }
  set speed(s) { this._speed = s; this.v.playbackRate = s; }
  get speed() { return this._speed; }
  tick(now) {
    if (this.dead) return;
    requestAnimationFrame(this.tick);
    if (this.card) {
      if (this.playing && now > this.until) { this.card = null; this.v.play().catch(() => {}); }
    } else if (this.playing) {
      this.t = Math.min(this.end, this.shown ?? this.v.currentTime);
      const m = this.list[this.next];
      if (m && this.t >= m.t - 1e-3) {
        this.next++;
        if (this.coach) { this.v.pause(); this.card = m; this.until = now + m.hold * 1000; }
      } else if (this.v.ended || this.v.currentTime >= Math.max(this.end, 0.01)) {
        this.t = this.end; this.playing = false; this.v.pause(); this.onState?.(); this.onEnd?.();
      }
    }
    this.draw(this.t, this.card);
  }
  async play() {
    if (this.t >= this.end - 0.05 && !this.card) await this.seek(0);
    this.playing = true;
    if (this.card) this.until = performance.now() + this.card.hold * 1000; else await this.v.play().catch(() => { this.playing = false; });
    this.v.playbackRate = this._speed; this.onState?.();
  }
  pause() { this.playing = false; this.v.pause(); this.onState?.(); }
  toggle() { return this.playing ? this.pause() : this.play(); }
  skipCard() { if (this.card) this.until = 0; }
  async seek(t) {
    this.card = null; t = Math.max(0, Math.min(this.end, t));
    this.next = this.list.findIndex(m => m.t > t + 1e-3); if (this.next < 0) this.next = this.list.length;
    const was = this.playing; this.playing = false; this.v.pause();
    await new Promise(r => { const f = () => { clearTimeout(k); this.v.removeEventListener('seeked', f); r(); }; const k = setTimeout(f, 1500); this.v.addEventListener('seeked', f); this.v.currentTime = t + 0.002; });
    this.shown = null; this.t = t;
    if (was) { this.playing = true; await this.v.play().catch(() => {}); this.v.playbackRate = this._speed; }
  }
  destroy() { this.dead = true; this.v.pause(); }
}

/** Plays the whole coaching video once on a hidden canvas and records it. Returns {blob, ext}. */
export async function saveVideo(video, A, { onProgress, signal, speed = 0.5 } = {}) {
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
    .find(t => window.MediaRecorder?.isTypeSupported(t));
  if (!type) throw new Error('This browser cannot save videos. Try the latest Chrome, Edge or Safari.');
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1920;
  const ctx = cv.getContext('2d', { alpha: false }), vw = video.videoWidth, vh = video.videoHeight;
  const crop = cropFor(A, vw, vh, 712 / (1920 * 1099 / 1080)), stats = setStats(A.spec, A.reps);
  stats.top = topFix(A.reps, stats);
  const paint = (t, c) => composite(ctx, A, t, video, vw, vh, crop, { card: c });
  const rec = new MediaRecorder(cv.captureStream(30), { mimeType: type, videoBitsPerSecond: 10e6 }), parts = [];
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  let player, ending = 0, hide, blink = false;
  try {
    await new Promise((res, rej) => {
      rec.onstop = res; rec.onerror = () => rej(new Error('Saving the video failed.'));
      signal?.addEventListener('abort', () => rej(new DOMException('Stopped', 'AbortError')));
      hide = () => { if (document.hidden) rej(new Error('Saving stopped because this page was hidden. Keep it open and try again.')); };
      document.addEventListener('visibilitychange', hide);
      player = new Player(video, A, (t, c) => {
        paint(t, c);
        onProgress?.(t / player.end);
        if (ending) { endCard(ctx, A.spec, stats); if (performance.now() > ending && rec.state === 'recording') rec.stop(); }
        // Recorders skip pictures that do not change, which would shorten the stops. One flickering dark pixel prevents that.
        ctx.fillStyle = (blink = !blink) ? '#000' : '#040404'; ctx.fillRect(1078, 1918, 2, 2);
      }, { speed, onEnd: () => { ending = performance.now() + 2500; } });
      player.seek(0).then(() => { paint(0, null); rec.start(1000); return player.play(); }).catch(rej);
    });
  } finally {
    player?.destroy();
    document.removeEventListener('visibilitychange', hide);
    if (rec.state !== 'inactive') { rec.onstop = null; rec.stop(); }
  }
  return { blob: new Blob(parts, { type: type.split(';')[0] }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
}
/** The wording of the most expensive mistake of a set, taken from the rep where it was worst. */
export function topFix(reps, stats, n = 0) {
  const id = stats.fixes[n]?.id;
  return id ? wording(reps, id) : null;
}
export function wording(reps, id) {
  const all = reps.map(r => r.checks.find(c => c.id === id)).filter(c => c?.seen && c.q < 0.95).sort((a, b) => a.q - b.q);
  return all[0]?.fix ? { ...all[0].fix, level: all[0].level } : null;
}
export { frameAt };
