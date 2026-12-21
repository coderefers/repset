// Screens and buttons.
import { EXERCISES, byId } from './exercises.js';
import { analyse, frameAt, phaseAt, JOINTS, SEEN } from './engine.js';
import { loadTracker, openVideo, seek, trackVideo } from './tracker.js';
import { cropFor, drawVideo, overlay, graph, ring, text, motion, moved, summaryCard, PRAISE, COL } from './draw.js';
import { Player, saveVideo } from './player.js';
import { LiveSet, Voice } from './live.js';
import { summarise } from './summary.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const state = { spec: EXERCISES[0], quality: 'best', unit: 'cm', sets: [], cur: null };
const screens = ['start', 'live', 'work', 'fit', 'result', 'summary'];
function show(id) {
  for (const s of screens) $(s).hidden = s !== id;
  if (id !== 'result') player?.pause();
  if (id === 'start') $('to-summary').hidden = !state.sets.length;
  $('to-summary').textContent = `See your workout summary (${state.sets.length} ${state.sets.length === 1 ? 'set' : 'sets'})`;
  scrollTo(0, 0);
}
function tell(title, message) { $('dlg-title').textContent = title; $('dlg-text').textContent = message; $('dialog').showModal(); }
$('dlg-ok').onclick = () => $('dialog').close();
function radios(selector, key, pick) {
  const all = [...document.querySelectorAll(selector)];
  for (const b of all) b.onclick = () => { for (const x of all) x.setAttribute('aria-checked', x === b); pick(b.dataset[key]); };
}
const MARK = {
  ok: '<path d="M7.5 14.3l4 4 8-8.6"/>', mid: '<path d="M8 14h12"/>', bad: '<path d="M9.5 9.5l9 9m0-9l-9 9"/>',
};
function mark(level) {
  const s = el('span', { className: `mark ${level || 'none'}` });
  s.innerHTML = level
    ? `<svg viewBox="0 0 28 28" fill="none" stroke="#0b0d08" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="14" cy="14" r="13.5" fill="currentColor" stroke="none"/>${MARK[level]}</svg>`
    : '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  return s;
}
function drawRing(cv, score, small) {
  const c = cv.getContext('2d'), w = cv.width; c.clearRect(0, 0, w, w);
  ring(c, w / 2, w / 2, w * (small ? 0.4 : 0.4), w * (small ? 0.1 : 0.09), score);
  text(c, String(score ?? '–'), w / 2, w * (small ? 0.61 : 0.55), w * (small ? 0.33 : 0.31), COL.white, 800, 'center');
  if (!small) text(c, '/100', w / 2, w * 0.67, w * 0.085, COL.dim, 600, 'center');
  cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', score == null ? 'No score yet' : `Score ${score} out of 100`);
}
const setAdvice = (box, f) => box.replaceChildren(el('b', { textContent: f.title }), el('span', { textContent: f.sub }));

// ---------- Start ----------
for (const s of EXERCISES) {
  const b = el('button', { type: 'button' }, s.name, el('small', { textContent: `${s.view === 'front' ? 'front or back' : 'side'}${s.tested ? '' : ', beta'}` }));
  b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', s === state.spec); b.dataset.ex = s.id; $('exercises').append(b);
}
const tip = () => { $('tip').textContent = `${state.spec.tip} Phone at about hip height, standing still.`.replace(/(Phone (level|near)[^.]*\..*) Phone at about.*/, '$1'); };
radios('[data-ex]', 'ex', id => { state.spec = byId(id); tip(); }); tip();
radios('[data-quality]', 'quality', q => { state.quality = q; });
radios('[data-unit]', 'unit', u => {
  const h = height(false); state.unit = u; $('h-cm').hidden = u !== 'cm'; $('h-ft').hidden = u === 'cm';
  if (h) { if (u === 'cm') $('cm').value = Math.round(h); else { const i = Math.round(h / 2.54); $('ft').value = Math.floor(i / 12); $('inch').value = i % 12; } }
});
try { $('cm').value = localStorage.getItem('height') || ''; } catch { /* private mode */ }
function height(check = true) {
  const h = state.unit === 'cm' ? +$('cm').value : (+$('ft').value * 12 + +$('inch').value) * 2.54, ok = h >= 120 && h <= 230;
  if (check) {
    $('h-error').hidden = ok;
    if (ok) { try { localStorage.setItem('height', Math.round(h)); } catch { /* private mode */ } } else { const f = $(state.unit === 'cm' ? 'cm' : 'ft'); f.focus(); f.scrollIntoView({ block: 'center' }); }
  }
  return ok ? h : null;
}
const drop = $('drop');
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) fromFile(f); };
for (const n of ['dragover', 'dragleave', 'drop']) drop.addEventListener(n, e => { e.preventDefault(); drop.classList.toggle('over', n === 'dragover'); if (n === 'drop' && e.dataTransfer.files[0]) fromFile(e.dataTransfer.files[0]); });
function fromFile(f) {
  if (!height()) return;
  if (f.type && !f.type.startsWith('video/')) { tell('Not a video', 'Please choose a video file.'); return; }
  process(f, { spec: state.spec, height: height(), source: 'upload' });
}

// ---------- Tracking a recorded video ----------
let job;
async function process(blob, info) {
  closeSet();
  const { spec } = info, ctl = new AbortController(); job = ctl;
  $('work-title').textContent = info.source === 'live' ? 'Checking your set again' : 'Tracking your body';
  $('work-sub').textContent = 'Loading the tracker. The first time takes a little longer.';
  $('work-bar').style.width = '0'; $('work-canvas').hidden = true; show('work');
  const src = URL.createObjectURL(blob); let video, tracker;
  try {
    [video, tracker] = await Promise.all([openVideo(src), loadTracker('heavy')]);
    if (ctl.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    const cv = $('work-canvas'), ctx = cv.getContext('2d'), t0 = performance.now(); let shown = 0;
    const frames = await trackVideo(video, tracker, {
      step: 1 / (state.quality === 'best' || info.source === 'live' ? 30 : 15), max: info.source === 'live' ? 125 : 60, signal: ctl.signal,
      onProgress(q, pic, f, k) {
        const now = performance.now(); if (now - shown < 120) return; shown = now;
        cv.hidden = false; cv.width = pic.width; cv.height = pic.height; ctx.drawImage(pic, 0, 0);
        if (f.lm) for (const p of f.lm.slice(11)) if (p.v > 0.5) { ctx.beginPath(); ctx.arc(p.x * k, p.y * k, pic.height / 130, 0, 7); ctx.fillStyle = COL.lime; ctx.fill(); }
        const left = (now - t0) / 1000 / Math.max(q, 0.01) * (1 - q);
        $('work-bar').style.width = `${q * 100}%`; $('work-bar').parentNode.setAttribute('aria-valuenow', Math.round(q * 100));
        $('work-sub').textContent = q < 0.04 ? 'Looking at every frame.' : `About ${Math.max(1, Math.round(left))} s left. Keep this page open.`;
      },
    });
    const A = analyse(frames, spec, { height: info.height });
    if (!A || frames.filter(f => f.lm).length < frames.length * 0.4) throw new Error('No person was found in most of the video. Film with good light and your whole body in the picture.');
    if (!Number.isFinite(A.cm)) throw new Error('Too little of your body is visible. Film with your whole body in the picture.');
    state.cur = { ...info, src, video, frames, A, fixes: [], cut: info.source !== 'live' && video.duration > 60.5 };
    openFit();
  } catch (e) {
    video?.remove(); URL.revokeObjectURL(src);
    if (info.live?.length) { // the live scores are still good, so keep them
      keepSet({ ...info, reps: info.live }); openSummary();
      tell('Replay not available', 'The recording could not be checked again, so this summary uses the live scores.');
    } else { show('start'); if (e.name !== 'AbortError') tell('That did not work', e.message); }
  } finally { tracker?.close(); }
}
$('work-stop').onclick = () => job?.abort();
function closeSet() { player?.destroy(); player = null; const c = state.cur; if (c) { c.video?.remove(); URL.revokeObjectURL(c.src); } state.cur = null; }

// ---------- Does the skeleton fit? ----------
let fitI = 0, fitView, drag;
function openFit() {
  const { A } = state.cur, box = $('fit-moments'); show('fit');
  const r = A.reps[0], mid = A.reps[A.reps.length >> 1], list = r ? [['Start', r.a], [A.spec.phases[2], r.i], ['Middle', mid.i], ['End', A.reps.at(-1).done]] : [['Start', 0], ['Early', A.n >> 2], ['Middle', A.n >> 1], ['End', A.n - 1]];
  box.replaceChildren(...list.map(([n, i]) => el('button', { type: 'button', textContent: n, onclick: () => goFit(i) })));
  $('fit-scrub').max = A.n - 1; fitText(); goFit(list[1][1]);
}
function fitText() {
  const { A, cut, fixes } = state.cur, w = [];
  if (!A.reps.length) w.push(`No full ${A.spec.name.toLowerCase()} reps were found. Check that you picked the right exercise and that each rep starts and ends in the picture.`);
  if (A.spec.view === 'side' && A.turn > 0.7) w.push('You seem to face the camera. This exercise is measured from the side, so the angles may be wrong.');
  if (A.spec.view === 'front' && A.turn < 0.35) w.push('You seem to stand sideways. This exercise is measured from the front or back.');
  const hid = [...new Set(A.reps.flatMap(r => r.checks.filter(c => !c.seen).map(c => c.name)))];
  if (hid.length) w.push(`Not scored because a joint is hidden: ${hid.join(', ')}.`);
  if (cut) w.push('Only the first 60 seconds were checked.');
  $('fit-warn').hidden = !w.length; $('fit-warn').textContent = w.join(' ');
  $('fit-undo').disabled = !fixes.length; $('fit-ok').disabled = !A.reps.length;
}
let fitBusy, fitNext;
async function goFit(i) {
  fitNext = i; if (fitBusy) return; fitBusy = true;
  const c = state.cur;
  while (fitNext != null && state.cur === c) { fitI = fitNext; fitNext = null; $('fit-scrub').value = fitI; await seek(c.video, c.A.t[fitI] + 0.002).catch(() => {}); if (state.cur === c) paintFit(); }
  fitBusy = false;
}
function paintFit() {
  const { A, video } = state.cur, cv = $('fit-canvas'), vw = video.videoWidth, vh = video.videoHeight;
  const crop = cropFor(A, vw, vh, Math.max(0.6, Math.min(1.3, vw / vh))); cv.width = 900; cv.height = Math.round(900 * crop.h / crop.w);
  const s = 900 / crop.w, ctx = cv.getContext('2d'); fitView = { s, dx: -crop.x * s, dy: -crop.y * s };
  drawVideo(ctx, video, vw, vh, crop, 0, 0, cv.width, cv.height);
  overlay(ctx, A, { lo: fitI, j: fitI, q: 0, i: fitI }, fitView, { u: 1.1, box: [0, 0, cv.width, cv.height], focus: null });
}
function fitPoint(e) { const c = $('fit-canvas'), r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) * c.width / r.width - fitView.dx) / fitView.s, y: ((e.clientY - r.top) * c.height / r.height - fitView.dy) / fitView.s, tol: 46 * c.width / r.width / fitView.s }; }
$('fit-canvas').onpointerdown = e => {
  const { A, fixes } = state.cur, p = fitPoint(e); let best = p.tol;
  for (const [S, side] of [[A.P, A.side], [A.Q, 1 - A.side]]) {
    for (const j of ['sh', 'el', 'wr', 'hip', 'kn', 'an', 'he', 'to']) {
      const q = S[j]?.[fitI]; if (!q || q.v < SEEN) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < best) { best = d; drag = { k: JOINTS[j][side], ox: p.x, oy: p.y }; }
    }
  }
  if (!drag) return;
  $('fit-canvas').setPointerCapture(e.pointerId); drag.fix = { t: A.t[fitI], k: drag.k, dx: 0, dy: 0 }; fixes.push(drag.fix);
};
let fitDraw;
$('fit-canvas').onpointermove = e => {
  if (!drag) return;
  const p = fitPoint(e); drag.fix.dx = p.x - drag.ox; drag.fix.dy = p.y - drag.oy;
  fitDraw ??= requestAnimationFrame(() => { fitDraw = null; if (state.cur) { rescore(); paintFit(); } });
};
$('fit-canvas').onpointerup = $('fit-canvas').onpointercancel = () => { if (!drag) return; if (Math.hypot(drag.fix.dx, drag.fix.dy) < 1) state.cur.fixes.pop(); drag = null; rescore(); fitText(); paintFit(); };
function rescore() { const c = state.cur; c.A = analyse(c.frames, c.spec, { height: c.height, side: c.A.side, fixes: c.fixes }); }
$('fit-undo').onclick = () => { state.cur.fixes.length = 0; rescore(); fitText(); paintFit(); };
$('fit-scrub').oninput = e => goFit(+e.target.value);
$('fit-ok').onclick = () => openResult();

// ---------- Results ----------
let player, repNo = 0, scrubbing = false;
function keepSet(c) {
  c.kept ??= { spec: c.spec }; c.kept.reps = c.reps || c.A.reps;
  if (!state.sets.includes(c.kept)) state.sets.push(c.kept);
}
function openResult() {
  const c = state.cur, { A, video, spec } = c; keepSet(c); show('result'); player?.destroy();
  $('r-name').textContent = spec.name; $('r-graph-name').textContent = spec.graph; $('r-move-name').textContent = { cm: 'Moved' }[spec.unit.trim()] || 'Bend';
  if (spec.down && spec.id === 'squat') $('r-move-name').textContent = 'Dropped';
  $('r-phases').replaceChildren(...spec.phases.map(p => el('span', { textContent: p })));
  const cv = $('play'), vw = video.videoWidth, vh = video.videoHeight;
  // Wide videos get a wide picture, so a push-up is not tiny
  const free = cropFor(A, vw, vh, 0.68), body = Math.max(0.8, Math.min(1.5, vw / vh)), crop = vw > vh ? cropFor(A, vw, vh, body) : free;
  cv.width = 900; cv.height = Math.round(900 * crop.h / crop.w); cv.style.aspectRatio = `${cv.width} / ${cv.height}`;
  const ctx = cv.getContext('2d', { alpha: false }), g = $('r-graph').getContext('2d'), s = 900 / crop.w;
  let sig = '';
  player = new Player(video, A, (t, card) => {
    const fr = frameAt(A, t), i = fr.i, ph = phaseAt(A, i), rep = A.reps[ph.k], last = A.reps.filter(r => i >= r.done).at(-1);
    drawVideo(ctx, video, vw, vh, crop, 0, 0, cv.width, cv.height);
    overlay(ctx, A, fr, { s, dx: -crop.x * s, dy: -crop.y * s }, { u: 1.05, box: [0, 100, cv.width, cv.height], labels: true, trail: true, focus: card });
    const now = `${i}|${card?.t}`; if (now === sig) return; sig = now;
    $('r-sub').innerHTML = `${spec.view === 'front' ? 'Front' : 'Side'} view, <em>rep ${ph.k + 1} of ${A.reps.length}</em>`;
    drawRing($('r-ring'), last?.score ?? null, true); $('r-rep').textContent = last ? `Rep ${last.no} score` : 'First rep';
    [...$('r-phases').children].forEach((p, q) => p.classList.toggle('on', q === ph.p));
    g.clearRect(0, 0, 560, 190); graph(g, A, i, 10, 18, 540, 152, { lw: 5 });
    $('r-time').textContent = `${A.t[i].toFixed(1)} s`; $('r-speed').textContent = Math.abs(A.vel[i]).toFixed(2); $('r-dir').textContent = `m/s ${{ Still: 'still', 'Going up': 'up', 'Going down': 'down' }[motion(A.vel[i])]}`; $('r-move').textContent = moved(A, i);
    $('r-card').hidden = !card;
    if (card) { $('r-card').firstChild.textContent = card.title; $('r-card').firstChild.className = card.level; $('r-card').lastChild.textContent = card.short ? card.sub : card.why; $('r-card').style.borderColor = COL[card.level]; }
    if (!scrubbing) $('r-scrub').value = t / player_end * 1000;
    if (player?.playing && rep && repNo !== ph.k && i >= rep.a) { repNo = ph.k; detail(); }
  }, { speed: +document.querySelector('[data-speed][aria-checked=true]').dataset.speed, coach: $('r-coach').checked, onState: () => { $('r-play').textContent = player?.playing ? 'Pause' : 'Play'; } });
  const player_end = A.t[A.n - 1] || 1;
  repNo = 0; detail(); player.seek(0).then(() => player?.play());
}
$('r-play').onclick = () => player.toggle();
$('play').onclick = () => (player.card ? player.skipCard() : player.toggle());
$('r-card').onclick = () => player.skipCard();
$('r-coach').onchange = e => { player.coach = e.target.checked; if (!e.target.checked) player.skipCard(); };
radios('[data-speed]', 'speed', s => { player.speed = +s; });
$('r-scrub').oninput = e => { scrubbing = true; player.pause(); player.seek(e.target.value / 1000 * player.end); };
$('r-scrub').onchange = () => { scrubbing = false; };
function detail() {
  const { A, spec, height: h } = state.cur, r = A.reps[repNo], p = spec.phases;
  $('d-title').textContent = `Rep ${r.no}`; drawRing($('d-ring'), r.score);
  $('d-times').replaceChildren(...[[p[1], r.go], [p[2], r.hold], [p[3], r.back]].map(([n, v]) => el('div', {}, n, el('b', { textContent: `${v.toFixed(1)} s` }))));
  $('d-reps').replaceChildren(...A.reps.map((x, k) => {
    const b = el('button', { type: 'button', onclick: () => { repNo = k; detail(); player.pause(); player.seek(Math.max(0, A.t[x.a] - 0.15)).then(() => player.play()); } }, `Rep ${x.no}`, el('b', { textContent: x.score ?? '–' }));
    b.setAttribute('aria-pressed', k === repNo); return b;
  }));
  $('d-checks').replaceChildren(...r.checks.map(c => el('li', {}, mark(c.level), el('span', {}, c.name, el('small', { className: c.level || 'none', textContent: c.text })), el('strong', { className: c.level || 'none', textContent: c.seen ? `${Math.round(c.pts)}/${c.max}` : `–/${c.max}` }))));
  setAdvice($('d-advice'), r.fix ? { title: r.fix.title, sub: r.fix.why } : { title: PRAISE.title, sub: PRAISE.why });
  $('d-note').textContent = `cm based on height ${Math.round(h)} cm, single-camera estimate`;
}
$('a-fit').onclick = () => { player.destroy(); player = null; openFit(); };
$('a-more').onclick = () => { closeSet(); show('start'); };
$('a-done').onclick = () => openSummary();
$('a-save').onclick = async () => {
  const c = state.cur, ctl = new AbortController(); job = ctl; player.destroy(); player = null;
  $('work-title').textContent = 'Saving your video'; $('work-canvas').hidden = true; show('work');
  let v;
  try {
    v = await openVideo(c.src);
    const { blob, ext } = await saveVideo(v, c.A, { signal: ctl.signal, onProgress: q => { $('work-bar').style.width = `${q * 100}%`; $('work-sub').textContent = 'It plays through once while saving. Keep this page open.'; } });
    await give(blob, `form-check-${c.spec.id}.${ext}`);
  } catch (e) { if (e.name !== 'AbortError') tell('Video not saved', e.message); } finally { v?.remove(); if (state.cur === c) openResult(); }
};
/** Phones get the share sheet when the browser allows it, everything else a download. */
async function give(blob, name) {
  const f = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// ---------- Live ----------
let live, stream, wake;
$('go-live').onclick = async () => {
  if (!height()) return;
  const spec = state.spec, voice = new Voice($('voice').checked); voice.unlock();
  if (!navigator.mediaDevices?.getUserMedia) { tell('Camera not available', 'The camera only works on a secure address (https) or on this computer. You can still upload a video.'); return; }
  const facing = $('camera').value; let tracker;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); } catch (e) {
    tell('Camera not started', e.name === 'NotAllowedError' ? 'Allow the camera for this page in your browser, then try again.' : 'No camera was found, or another app is using it.'); return;
  }
  closeSet();
  $('live-name').textContent = spec.name; $('live-sub').textContent = 'Getting ready'; $('live-msg').textContent = 'Loading the tracker';
  $('live-phases').replaceChildren(...spec.phases.map(p => el('span', { textContent: p }))); $('live-advice').hidden = true; $('live-count').textContent = '0';
  $('live-k1').textContent = spec.labels[0][1]; $('live-k2').textContent = spec.labels[1][1]; $('live-v1').textContent = $('live-v2').textContent = '–';
  $('live-place').hidden = false; $('live-place').className = 'center'; $('live-finish').disabled = true; drawRing($('live-ring'), null, true); $('live-rep').textContent = 'First rep'; show('live');
  const cam = $('cam'); cam.srcObject = stream; let out = null, cancelled = false;
  $('live-cancel').onclick = () => { cancelled = true; live?.cancel(); stopCamera(); show('start'); };
  $('live-finish').onclick = () => live?.finish();
  try {
    await cam.play(); wake = await navigator.wakeLock?.request('screen').catch(() => null);
    tracker = await loadTracker('full'); if (cancelled) return;
    live = new LiveSet({ video: cam, canvas: $('live-canvas'), spec, height: height(), tracker, voice, target: +$('target').value, mirror: facing === 'user', ui: liveUi });
    out = await live.run();
  } catch (e) { if (!cancelled) { stopCamera(); show('start'); tell('Live mode stopped', e.message); } return; } finally { if (!cancelled) stopCamera(); tracker?.close(); live = null; }
  if (cancelled) return;
  if (!out || (!out.reps.length && !out.blob)) { show('start'); return; }
  const n = out.reps.length, sc = out.reps.filter(r => r.score != null);
  voice.say(n ? `Set done. ${n} ${n === 1 ? 'rep' : 'reps'}.${sc.length ? ` Average ${Math.round(sc.reduce((a, r) => a + r.score, 0) / sc.length)}.` : ''}` : 'Set done', true);
  const info = { spec, height: height(), source: 'live', live: out.reps };
  if (out.blob) process(out.blob, info); else { keepSet({ ...info, reps: out.reps }); openSummary(); }
};
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('cam').srcObject = null; wake?.release?.().catch(() => {}); wake = null; }
function liveUi(u) {
  const place = $('live-place');
  if (u.stage === 'place') { place.hidden = false; place.className = 'center'; $('live-msg').textContent = u.message; return; }
  if (u.stage === 'count') { place.className = 'center count'; $('live-msg').textContent = u.count; return; }
  place.hidden = true; $('live-finish').disabled = false;
  const spec = live.spec, s = Math.floor(u.secs);
  $('live-sub').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}${live.target ? `, goal ${live.target} reps` : ''}`;
  if (u.phase != null) [...$('live-phases').children].forEach((p, q) => p.classList.toggle('on', q === u.phase));
  if (u.A) { $('live-v1').textContent = `${Math.round(Math.abs(u.A.m[spec.labels[0][2]][u.i]))}°`; $('live-v2').textContent = `${Math.round(Math.abs(u.A.m[spec.labels[1][2]][u.i]))}°`; }
  if (u.rep) { $('live-count').textContent = u.reps.length; drawRing($('live-ring'), u.rep.score, true); $('live-rep').textContent = `Rep ${u.rep.no} score`; }
  if (u.advice && u.advice !== liveUi.last) { liveUi.last = u.advice; $('live-advice').hidden = false; setAdvice($('live-advice'), u.advice); }
}

// ---------- Summary ----------
function openSummary() {
  const s = summarise(state.sets); show('summary'); $('s-when').textContent = s.when; drawRing($('s-ring'), s.avg);
  $('s-tiles').replaceChildren(...s.tiles.map(([a, b]) => el('div', { className: 'card tile' }, el('span', { textContent: a }), el('b', { textContent: b }))));
  setAdvice($('s-next'), { title: 'Next time', sub: s.next.replace(/^Next time: (.)/, (_, c) => c.toUpperCase()) });
  $('s-fix-box').hidden = !s.fixes.length;
  $('s-fixes').replaceChildren(...s.fixes.slice(0, 3).map(f => el('div', { className: 'card fix' }, el('b', { className: f.level, textContent: f.title }), el('small', { textContent: f.line }), el('p', { textContent: f.why }))));
  $('s-good-box').hidden = !s.good.length;
  $('s-good').replaceChildren(...s.good.slice(0, 5).map(g => el('li', {}, mark('ok'), el('span', {}, g.name, ' ', el('small', { textContent: g.exercise })))));
  $('s-notes-box').hidden = !s.notes.length; $('s-notes').replaceChildren(...s.notes.map(n => el('li', { textContent: n })));
  $('s-sets').replaceChildren(...s.sets.map((z, k) => el('div', { className: 'card set' }, el('span', {}, el('b', { textContent: `${k + 1}. ${z.name}` }), el('small', { textContent: z.line })), el('b', { textContent: z.avg ?? '–' }))));
  $('s-save').onclick = () => summaryCard(s).toBlob(b => give(b, 'workout-summary.png'), 'image/png');
}
$('to-summary').onclick = openSummary;
$('s-more').onclick = () => { closeSet(); show('start'); };
$('s-new').onclick = () => { closeSet(); state.sets = []; show('start'); };
addEventListener('beforeunload', e => { if (state.sets.length || live) e.preventDefault(); });
document.fonts.load('800 40px Urbanist'); document.fonts.load('600 40px Urbanist');
