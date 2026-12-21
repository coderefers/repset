// Body tracking with MediaPipe Pose. Everything runs in the browser; no video leaves the device.
import { FilesetResolver, PoseLandmarker } from '../vendor/vision_bundle.mjs';

let files;
const url = p => new URL(`../${p}`, import.meta.url).href;

/** model: 'heavy' (most accurate) or 'full' (fast enough for live) */
export async function loadTracker(model) {
  files ??= await FilesetResolver.forVisionTasks(url('vendor/wasm'));
  const make = delegate => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: url(`models/pose_landmarker_${model}.task`), delegate },
    runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  let lm, delegate = 'GPU';
  try { lm = await make('GPU'); } catch { delegate = 'CPU'; lm = await make('CPU'); }
  let clock = 0;
  return {
    delegate,
    /** Returns 33 points in the pixels of a w x h picture, or null when nobody is found. */
    detect(img, seconds, w, h) {
      clock = Math.max(clock + 1, Math.round(seconds * 1000)); // timestamps must always increase
      const r = lm.detectForVideo(img, clock).landmarks[0];
      return r ? r.map(p => ({ x: p.x * w, y: p.y * h, v: p.visibility ?? 1 })) : null;
    },
    close: () => lm.close(),
  };
}

const once = (el, ev, ms = 15000) => new Promise((res, rej) => {
  const t = setTimeout(() => { end(); rej(new Error(`The video stopped responding (${ev}).`)); }, ms);
  const ok = () => { end(); res(); }, bad = () => { end(); rej(new Error('This video could not be opened.')); };
  const end = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); };
  el.addEventListener(ev, ok); el.addEventListener('error', bad);
});

export async function openVideo(src) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.className = 'offscreen';
  document.body.append(v);
  try {
    const ready = once(v, 'loadeddata'); v.src = src; await ready;
    if (!Number.isFinite(v.duration)) { // recordings made in the browser do not store their length
      const got = once(v, 'seeked'); v.currentTime = 1e7; await got;
      const back = once(v, 'seeked'); v.currentTime = 0; await back;
    }
    if (!v.videoWidth) throw new Error('This file has no picture.');
  } catch (e) { v.remove(); throw e; }
  return v;
}

/** Moves to a moment and returns the exact time of the frame that is now shown. */
export async function seek(v, t) {
  let shown = null;
  const frame = v.requestVideoFrameCallback && !v.noFrameTimes
    ? new Promise(r => { v.requestVideoFrameCallback((_, m) => { shown = m.mediaTime; r(); }); }) : null;
  const s = once(v, 'seeked'); v.currentTime = t; await s;
  if (frame) {
    await Promise.race([frame, new Promise(r => { setTimeout(r, 80); })]);
    if (shown == null) { v.misses = (v.misses || 0) + 1; if (v.misses > 4) v.noFrameTimes = true; } else v.misses = 0;
  }
  return shown ?? v.currentTime;
}

/** Tracks a whole video frame by frame. step is the time between checked frames. */
export async function trackVideo(v, tracker, { step, max = 60, onProgress, signal }) {
  const w = v.videoWidth, h = v.videoHeight, k = Math.min(1, 1280 / Math.max(w, h));
  const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const ctx = cv.getContext('2d', { alpha: false }), end = Math.min(v.duration, max), frames = [];
  for (let t = 0; t < end - 0.01; t += step) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const at = await seek(v, Math.min(t + 0.002, end - 0.005));
    if (frames.length && at <= frames.at(-1).t + 1e-3) continue; // the same frame again
    ctx.drawImage(v, 0, 0, cv.width, cv.height);
    frames.push({ t: at, lm: tracker.detect(cv, at, w, h) });
    onProgress?.(t / end, cv, frames.at(-1), k);
  }
  return frames;
}
