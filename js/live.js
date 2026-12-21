// Live camera mode: checks the position, counts down, counts and scores reps, and speaks short corrections.
import { prepare, findReps, scoreRep, JOINTS } from './engine.js';
import { overlay } from './draw.js';

const MAX_SET = 120; // seconds

export class Voice {
  constructor(on = true) { this.on = on && 'speechSynthesis' in window; this.last = 0; }
  /** Browsers only allow speech after a tap, so this is called from the button. */
  unlock() { if (this.on) speechSynthesis.speak(new SpeechSynthesisUtterance(' ')); }
  say(s, urgent = false) {
    this.said = s;
    if (!this.on) return;
    if (urgent) speechSynthesis.cancel(); else if (speechSynthesis.speaking) return;
    const u = new SpeechSynthesisUtterance(s); u.lang = 'en-US'; u.rate = 1.05;
    this.last = performance.now(); speechSynthesis.speak(u);
  }
  stop() { if (this.on) speechSynthesis.cancel(); }
}

/**
 * Runs one live set. ui receives updates: {stage, message, count, A, i, rep, reps, phase, advice}.
 * finish() ends the set; the promise from run() gives {blob, reps} or null when nothing was recorded.
 */
export class LiveSet {
  constructor({ video, canvas, spec, height, tracker, voice, target, mirror, ui }) {
    Object.assign(this, { video, canvas, spec, height, tracker, voice, target, mirror, ui });
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.need = [...new Set(spec.checks.flatMap(c => c.needs))].filter(j => !['mouth', 'to', 'he'].includes(j));
    this.stage = 'place'; this.buf = []; this.reps = []; this.parts = []; this.fps = 0;
  }
  run() {
    return new Promise((res, rej) => { this.res = res; this.rej = rej; this.t0 = performance.now(); this.loop(); });
  }
  loop() {
    if (this.over) return;
    const next = () => {
      if (this.over) return;
      try { this.frame(); } catch (e) { this.cancel(); this.rej(e); return; }
      this.loop();
    };
    // Only look at new camera pictures
    if (this.video.requestVideoFrameCallback) this.video.requestVideoFrameCallback(next); else requestAnimationFrame(next);
  }
  frame() {
    const { video, canvas, ctx } = this, vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    const k = Math.min(1, 960 / Math.max(vw, vh)), w = Math.round(vw * k), h = Math.round(vh * k);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; this.buf = []; }
    ctx.save(); if (this.mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(video, 0, 0, w, h); ctx.restore();
    const now = performance.now(), t = (now - this.t0) / 1000;
    if (this.prev) this.fps += (1000 / (now - this.prev) - this.fps) * 0.08; this.prev = now;
    // The skeleton is drawn on the very picture it was found in, so it cannot trail behind the body.
    const lm = this.tracker.detect(canvas, t, w, h);
    this.buf.push({ t, lm });
    if (this.stage === 'place') this.place(t, lm, w, h);
    else if (this.stage === 'count') this.countdown(t, lm, w, h);
    else this.exercise(t, lm, w, h);
  }
  fits(lm, w, h) {
    if (!lm) return 'Step into the picture';
    const both = this.spec.view === 'front';
    const vis = s => this.need.reduce((a, j) => a + lm[JOINTS[j][s]].v, 0);
    const s = vis(0) > vis(1) ? 0 : 1;
    const pts = this.need.flatMap(j => (both ? JOINTS[j] : [JOINTS[j][s]]));
    const missing = pts.filter(k => lm[k].v < 0.5 || lm[k].x < 0 || lm[k].x > w || lm[k].y < 0 || lm[k].y > h);
    if (missing.length) return missing.some(k => k >= 25) ? 'Step back so your feet are in the picture' : 'Move so your whole body is in the picture';
    const mid = k => (lm[k].x + lm[k + 1].x) / 2, midY = k => (lm[k].y + lm[k + 1].y) / 2;
    const turn = Math.abs(lm[11].x - lm[12].x) / (Math.hypot(mid(11) - mid(23), midY(11) - midY(23)) || 1);
    if (!both && turn > 0.62) return 'Turn sideways to the camera';
    if (both && turn < 0.35) return 'Face the camera, or turn your back to it';
    return null;
  }
  place(t, lm, w, h) {
    const bad = this.fits(lm, w, h);
    if (this.buf.length > 90) this.buf.shift();
    this.goodSince = bad ? null : this.goodSince ?? t;
    if (bad && bad !== this.told && t - (this.toldAt ?? -9) > 4) { this.voice.say(bad); this.told = bad; this.toldAt = t; }
    this.sketch(lm);
    this.ui({ stage: 'place', message: bad || 'Good. Hold still', fps: this.fps });
    if (!bad && t - this.goodSince > 1.2) { this.stage = 'count'; this.goAt = t + 3; this.said = 4; }
  }
  countdown(t, lm, w, h) {
    const left = Math.ceil(this.goAt - t);
    if (left > 0 && left < this.said) { this.said = left; this.voice.say(String(left), true); }
    this.sketch(lm);
    this.ui({ stage: 'count', count: Math.max(1, left) });
    if (t < this.goAt) return;
    // Lock side, direction and scale from the frames where the whole body was seen
    const ok = this.buf.filter(f => f.lm && !this.fits(f.lm, w, h));
    if (ok.length < 5) { this.stage = 'place'; this.goodSince = null; this.buf = []; return; }
    const A = prepare(ok, this.spec, { height: this.height });
    this.lock = { height: this.height, side: A.side, cm: A.cm, face: A.face };
    this.buf = []; this.stage = 'go'; this.start = t; this.lastSeen = t;
    this.record(); this.voice.say('Go', true);
  }
  record() {
    const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(x => window.MediaRecorder?.isTypeSupported(x));
    if (!type) return;
    try {
      this.rec = new MediaRecorder(this.video.srcObject, { mimeType: type, videoBitsPerSecond: 8e6 });
      this.rec.ondataavailable = e => { if (e.data.size) this.parts.push(e.data); };
      this.rec.start(1000);
    } catch { this.rec = null; }
  }
  exercise(t, lm) {
    if (lm) this.lastSeen = t;
    if (this.buf.length > 5 && t - this.buf[0].t > 14) this.buf.splice(0, this.buf.findIndex(f => f.t > t - 10)); // long rest between reps
    const A = this.buf.some(f => f.lm) ? prepare(this.buf, this.spec, this.lock) : null;
    let rep = null;
    if (A) {
      const i = A.n - 1, r = findReps(A, true)[0];
      if (r) {
        rep = scoreRep(A, r); rep.no = this.reps.length + 1;
        // Keep the figures, not the frames
        this.reps.push(rep); this.size = this.size ? this.size * 0.6 + r.size * 0.4 : r.size;
        this.advice = rep.fix || { title: 'Great rep', sub: 'Keep this form', say: 'Good', level: 'ok' };
        this.focus = rep.fix && { joints: rep.fix.joints, level: rep.fix.level, until: t + 1.6 };
        const repeat = rep.fix && this.lastFix === rep.fix.id && rep.no - this.fixAt < 3; // do not nag on every rep
        this.voice.say(rep.fix && !repeat ? `${rep.no}. ${rep.fix.say}` : rep.fix ? `${rep.no}` : `${rep.no}. Good`, true);
        if (rep.fix && !repeat) { this.lastFix = rep.fix.id; this.fixAt = rep.no; }
        this.buf.splice(0, r.b);
      }
      const w = this.spec.warn?.(A, i);
      if (w && lm) {
        this.warnFrom ??= t;
        if (t - this.warnFrom > 0.35 && t - (this.warned ?? -9) > 5) { this.warned = t; this.voice.say(w.say); this.advice = { title: w.say, sub: 'Right now', level: 'bad' }; }
        if (t - this.warnFrom > 0.2) this.focus = { joints: w.joints, level: 'bad', until: t + 0.3 };
      } else this.warnFrom = null;
      if (this.focus && t > this.focus.until) this.focus = null;
      if (lm) {
        overlay(this.ctx, A, { lo: i, j: i, q: 0, i }, { s: 1, dx: 0, dy: 0 }, {
          u: Math.max(this.canvas.width, this.canvas.height) / 1300, box: [0, 0, this.canvas.width, this.canvas.height], labels: true, trail: false, raw: true, focus: this.focus,
        });
      }
      this.ui({ stage: 'go', A, i, rep, reps: this.reps, phase: this.phase(A, i), advice: this.advice, fps: this.fps, secs: t - this.start });
    } else this.ui({ stage: 'go', reps: this.reps, advice: this.advice, secs: t - this.start, fps: this.fps });
    if (this.target && this.reps.length >= this.target && !this.ending) this.ending = t + 1;
    const gone = t - this.lastSeen > 4;
    if ((this.ending && t > this.ending) || gone || t - this.start > MAX_SET) this.finish();
  }
  phase(A, i) {
    let lo = Infinity; for (const v of A.sig) lo = Math.min(lo, v);
    const q = (A.sig[i] - lo) / (this.size || this.spec.minMove * 2.2), b = Math.max(0, i - 3);
    const d = i > b ? (A.sig[i] - A.sig[b]) / (A.t[i] - A.t[b]) / (this.size || this.spec.minMove * 2.2) : 0;
    if (q < 0.12) return 0;
    if (q > 0.86) return 2;
    if (Math.abs(d) > 0.12) this.dir = d > 0 ? 1 : 3;
    return this.dir || 1;
  }
  // Plain skeleton for the positioning step
  sketch(lm) {
    if (!lm) return;
    const { ctx } = this, u = Math.max(this.canvas.width, this.canvas.height) / 1300;
    ctx.lineWidth = 6 * u; ctx.lineCap = 'round'; ctx.strokeStyle = '#c8f53a';
    for (const [a, b] of [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]]) {
      if (lm[a].v < 0.5 || lm[b].v < 0.5) continue;
      ctx.beginPath(); ctx.moveTo(lm[a].x, lm[a].y); ctx.lineTo(lm[b].x, lm[b].y); ctx.stroke();
    }
  }
  async finish() {
    if (this.over) return;
    this.over = true;
    let blob = null;
    if (this.rec && this.rec.state !== 'inactive') {
      await new Promise(r => { this.rec.onstop = r; this.rec.stop(); });
      if (this.parts.length) blob = new Blob(this.parts, { type: this.rec.mimeType.split(';')[0] });
    }
    this.res(this.stage === 'go' ? { blob, reps: this.reps } : null);
  }
  cancel() { this.over = true; if (this.rec && this.rec.state !== 'inactive') this.rec.stop(); this.voice.stop(); }
}
