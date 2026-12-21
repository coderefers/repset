// Everything drawn on a canvas: skeleton, labels, graph, the 1080x1920 video layout and the summary picture.
import { SEEN, frameAt, phaseAt } from './engine.js';

export const COL = { lime: '#c8f53a', ok: '#c8f53a', mid: '#ffb03a', bad: '#ff6675', dim: '#a6a8b0', off: '#55575f', white: '#ffffff', ink: '#0b0d08' };
const FONT = 'Urbanist, system-ui, sans-serif';
const font = (size, w = 600) => `${w} ${size}px ${FONT}`;

export function text(ctx, s, x, y, size, color = COL.white, w = 600, align = 'left') {
  ctx.font = font(size, w); ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}
// Shrinks a line until it fits.
function fit(ctx, s, x, y, size, max, color, w, align) {
  ctx.font = font(size, w);
  const k = Math.min(1, max / ctx.measureText(s).width);
  text(ctx, s, x, y, size * k, color, w, align);
}
export function wrap(ctx, s, size, max, w = 600) {
  ctx.font = font(size, w);
  const lines = [''];
  for (const word of s.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (ctx.measureText(next).width > max && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines;
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
export function card(ctx, x, y, w, h, r = 20, { active = false, border } = {}) {
  ctx.save();
  if (active) { ctx.shadowColor = 'rgba(200,245,58,.45)'; ctx.shadowBlur = 26; }
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  if (active) { g.addColorStop(0, '#e4ff86'); g.addColorStop(0.3, '#c8f53a'); g.addColorStop(1, '#a9dc22'); } else { g.addColorStop(0, '#34363c'); g.addColorStop(0.35, '#1f2126'); g.addColorStop(1, '#131418'); }
  rr(ctx, x, y, w, h, r); ctx.fillStyle = g; ctx.fill(); ctx.shadowBlur = 0;
  ctx.clip();
  if (!active) { // soft reflection in the top left corner
    ctx.fillStyle = 'rgba(255,255,255,.045)';
    ctx.beginPath(); ctx.ellipse(x + w * 0.2, y, w * 0.75, Math.min(h * 0.55, 90), 0, 0, 7); ctx.fill();
  }
  ctx.restore();
  rr(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, r); ctx.lineWidth = border ? 2.5 : 1.5;
  ctx.strokeStyle = border || (active ? 'rgba(255,255,255,.35)' : 'rgba(255,255,255,.13)'); ctx.stroke();
}
export function ring(ctx, x, y, r, width, value, max = 100) {
  const a = -Math.PI / 2, b = a + Math.PI * 2 * Math.max(0.001, Math.min(1, value / max));
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#33353c'; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  if (value == null) return;
  ctx.strokeStyle = 'rgba(200,245,58,.3)'; ctx.lineWidth = width * 1.55; ctx.beginPath(); ctx.arc(x, y, r, a, b); ctx.stroke();
  ctx.strokeStyle = COL.lime; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(x, y, r, a, b); ctx.stroke();
}

/** The part of the video to show: always contains the whole tracked body, at the wanted shape. */
export function cropFor(A, vw, vh, aspect) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const head = 20 / (A.cm || 0.3);
  for (const S of [A.P, A.Q]) {
    for (const j in S) {
      for (const p of S[j]) {
        if (p.v < SEEN) continue;
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y - (j === 'ear' ? head : 0)); y1 = Math.max(y1, p.y);
      }
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: vw, h: vh };
  const pad = 0.09 * Math.max(x1 - x0, (y1 - y0) * 0.7);
  x0 = Math.max(0, x0 - pad); x1 = Math.min(vw, x1 + pad); y0 = Math.max(0, y0 - pad); y1 = Math.min(vh, y1 + pad);
  // Prefer a picture without black bars when the whole body still fits.
  let w = Math.max(x1 - x0, (y1 - y0) * aspect), h = w / aspect;
  const full = Math.min(vw, vh * aspect);
  if (full >= w && full / w < 1.25) { w = full; h = w / aspect; }
  const place = (a, b, size, total) => (size >= total ? (total - size) / 2 : Math.max(0, Math.min(total - size, (a + b - size) / 2)));
  return { x: place(x0, x1, w, vw), y: place(y0, y1, h, vh), w, h };
}
export function drawVideo(ctx, img, vw, vh, crop, dx, dy, dw, dh) {
  ctx.fillStyle = '#000'; ctx.fillRect(dx, dy, dw, dh);
  const s = dw / crop.w, x0 = Math.max(0, crop.x), y0 = Math.max(0, crop.y);
  const x1 = Math.min(vw, crop.x + crop.w), y1 = Math.min(vh, crop.y + crop.h);
  if (x1 > x0 && y1 > y0) ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, dx + (x0 - crop.x) * s, dy + (y0 - crop.y) * s, (x1 - x0) * s, (y1 - y0) * s);
}

const SEGS = [['sh', 'el'], ['el', 'wr'], ['sh', 'hip'], ['hip', 'kn'], ['kn', 'an'], ['an', 'he'], ['he', 'to']];
const ARC = { knee: ['hip', 'kn', 'an'], elbow: ['sh', 'el', 'wr'], line: ['sh', 'hip', 'an'] };
const BEHIND = new Set(['lean', 'hip', 'line', 'arm', 'tilt']);

/**
 * Draws the skeleton for one moment. xf maps video pixels to the canvas: x * s + dx.
 * o: {u: size unit, box: [x0, y0, x1, y1], focus: {joints, level}, labels, raw}
 */
export function overlay(ctx, A, fr, xf, o) {
  const u = o.u, front = A.spec.view === 'front', main = new Set(A.spec.main);
  const at = (S, j) => {
    const a = S[j][fr.lo], b = S[j][fr.j], kx = o.raw ? 'rx' : 'x', ky = o.raw ? 'ry' : 'y';
    return { x: (a[kx] + (b[kx] - a[kx]) * fr.q) * xf.s + xf.dx, y: (a[ky] + (b[ky] - a[ky]) * fr.q) * xf.s + xf.dy, v: Math.min(a.v, b.v) };
  };
  const bodies = (front ? [A.P, A.Q] : [A.P]).map(S => Object.fromEntries(Object.keys(S).map(j => [j, at(S, j)])));
  const focus = new Set(o.focus?.joints || []), fcol = COL[o.focus?.level] || COL.bad;
  const ok = p => p.v >= SEEN;
  ctx.save(); ctx.lineCap = 'round';
  const dots = (x0, y0, x1, y1, color, gap = 11, r = 1.7) => {
    const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / (gap * u));
    ctx.fillStyle = color;
    for (let k = 0; k <= n; k++) { ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, r * u, 0, 7); ctx.fill(); }
  };
  const b0 = bodies[0];
  if (o.labels && A.spec.guide && ok(b0[A.spec.guide])) dots(o.box[0], b0[A.spec.guide].y, o.box[2], b0[A.spec.guide].y, 'rgba(255,255,255,.65)');
  if (o.trail) {
    ctx.fillStyle = COL.lime;
    let last = null;
    const S = A.C[A.spec.mover];
    for (let i = fr.i; i >= 0 && A.t[fr.i] - A.t[i] < 0.75; i--) {
      if (S[i].v < SEEN) continue;
      const x = S[i].x * xf.s + xf.dx, y = S[i].y * xf.s + xf.dy;
      if (last && Math.hypot(x - last.x, y - last.y) < 16 * u) continue;
      last = { x, y }; ctx.beginPath(); ctx.arc(x, y, 2.8 * u, 0, 7); ctx.fill();
    }
  }
  const line = (a, b, color, w) => { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
  const seg = (a, b, id) => {
    if (!ok(a) || !ok(b)) return;
    const f = focus.has(id), c = f ? fcol : main.has(id) ? COL.lime : COL.white;
    if (f || main.has(id)) { ctx.globalAlpha = f ? 0.5 : 0.35; line(a, b, c, (f ? 22 : 16) * u); ctx.globalAlpha = 1; }
    line(a, b, c, (f ? 9 : main.has(id) ? 7 : 5) * u);
  };
  for (const B of bodies) for (const [a, b] of SEGS) seg(B[a], B[b], `${a}-${b}`);
  if (front) { seg(bodies[0].sh, bodies[1].sh, 'sh-sh'); seg(bodies[0].hip, bodies[1].hip, 'hip-hip'); }
  if (o.labels) {
    const arc = A.spec.labels.map(l => l[2]).find(k => k === 'knee' || k === 'elbow');
    if (arc && !front) {
      const [p, q, r] = ARC[arc].map(j => b0[j]);
      if (ok(p) && ok(q) && ok(r)) {
        const s = Math.atan2(p.y - q.y, p.x - q.x), e = Math.atan2(r.y - q.y, r.x - q.x);
        const cw = ((e - s) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) > Math.PI;
        ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.arc(q.x, q.y, 42 * u, s, e, cw); ctx.closePath();
        ctx.fillStyle = 'rgba(200,245,58,.45)'; ctx.fill();
        ctx.beginPath(); ctx.arc(q.x, q.y, 42 * u, s, e, cw); ctx.strokeStyle = '#eaffa0'; ctx.lineWidth = 3 * u; ctx.stroke();
      }
    }
    if (A.spec.labels.some(l => l[2] === 'lean') && ok(b0.hip)) dots(b0.hip.x, b0.hip.y, b0.hip.x, b0.hip.y - 190 * u, 'rgba(255,255,255,.75)');
  }
  for (const B of bodies) {
    for (const j of ['sh', 'el', 'wr', 'hip', 'kn', 'an', 'he', 'to']) {
      const p = B[j]; if (!ok(p)) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, 8.5 * u, 0, 7); ctx.fillStyle = COL.ink; ctx.fill();
      ctx.lineWidth = 4 * u; ctx.strokeStyle = COL.white; ctx.stroke();
    }
  }
  if (o.labels) drawLabels(ctx, A, fr, b0, o, ok);
  ctx.restore();
}
function drawLabels(ctx, A, fr, B, o, ok) {
  const u = o.u, h = 62 * u, [x0, y0, x1, y1] = o.box, tags = [];
  for (const [joint, name, key] of A.spec.labels) {
    const p = joint === 'lean' ? { x: (B.sh.x + B.hip.x * 2) / 3, y: B.hip.y - 170 * u, v: Math.min(B.sh.v, B.hip.v) } : B[joint];
    if (!ok(p)) continue;
    const val = `${Math.round(Math.abs(A.m[key][fr.i]))}°`;
    ctx.font = font(26 * u, 600); const wn = ctx.measureText(name).width;
    ctx.font = font(34 * u, 800); const w = wn + ctx.measureText(val).width + 44 * u;
    const dir = (BEHIND.has(key) ? -1 : 1) * A.face;
    const anchor = joint === 'lean' ? (A.face > 0 ? Math.min(B.sh.x, B.hip.x) : Math.max(B.sh.x, B.hip.x)) : p.x;
    const x = Math.max(x0 + 8 * u, Math.min(x1 - w - 8 * u, dir > 0 ? anchor + 58 * u : anchor - 58 * u - w));
    tags.push({ x, y: p.y - h / 2, w, wn, name, val });
  }
  tags.sort((a, b) => a.y - b.y);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < tags.length; i++) {
      for (let k = 0; k < i; k++) {
        const a = tags[k], b = tags[i];
        const cross = a.x < b.x + b.w + 6 * u && b.x < a.x + a.w + 6 * u, d = a.y + h + 8 * u - b.y;
        if (cross && d > 0) { a.y -= d / 2; b.y += d / 2; }
      }
    }
  }
  for (const t of tags) {
    t.y = Math.max(y0 + 6 * u, Math.min(y1 - h - 6 * u, t.y));
    card(ctx, t.x, t.y, t.w, h, 16 * u, { border: 'rgba(200,245,58,.55)' });
    text(ctx, t.name, t.x + 17 * u, t.y + h / 2 + 9 * u, 26 * u, '#d9dbe0', 600);
    text(ctx, t.val, t.x + 27 * u + t.wn, t.y + h / 2 + 11 * u, 34 * u, COL.white, 800);
  }
}

/** Rep graph. The part already played is lime, the rest grey. */
export function graph(ctx, A, i, x, y, w, h, o = {}) {
  const T = A.t[A.n - 1] - A.t[0] || 1, s = A.sig, dir = A.spec.down ? 1 : -1;
  let hi = 0; for (const v of s) hi = Math.max(hi, v - A.base);
  const px = k => x + w * (A.t[k] - A.t[0]) / T;
  const py = k => { const q = Math.max(0, s[k] - A.base) / (hi || 1); return dir > 0 ? y + q * h : y + h - q * h; };
  const rest = dir > 0 ? y : y + h;
  const path = (a, b) => { ctx.beginPath(); for (let k = a; k <= b; k++) ctx.lineTo(px(k), py(k)); };
  ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = o.lw || 3;
  path(i, A.n - 1); ctx.strokeStyle = '#6d7079'; ctx.stroke();
  if (i > 0) {
    path(0, i); ctx.lineTo(px(i), rest); ctx.lineTo(px(0), rest); ctx.closePath();
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(dir > 0 ? 0 : 1, 'rgba(200,245,58,.08)'); g.addColorStop(dir > 0 ? 1 : 0, 'rgba(200,245,58,.5)');
    ctx.fillStyle = g; ctx.fill();
    path(0, i); ctx.strokeStyle = COL.lime; ctx.lineWidth = (o.lw || 3) * 1.5; ctx.stroke();
  }
  if (o.numbers && A.reps.length <= 12) A.reps.forEach(r => text(ctx, String(r.no), px(r.i), dir > 0 ? y + 22 : y + h - 8, 18, COL.white, 800, 'center'));
  ctx.strokeStyle = COL.white; ctx.lineWidth = o.lw || 3; ctx.beginPath(); ctx.moveTo(px(i), y - 8); ctx.lineTo(px(i), y + h + 8); ctx.stroke();
  ctx.beginPath(); ctx.arc(px(i), py(i), (o.lw || 3) * 2.2, 0, 7); ctx.fillStyle = COL.white; ctx.fill();
  ctx.restore();
}

function icon(ctx, x, y, r, level) {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
  if (!level) { ctx.strokeStyle = '#7b7e87'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore(); return; }
  ctx.fillStyle = COL[level]; ctx.fill(); ctx.strokeStyle = COL.ink; ctx.lineWidth = r * 0.24; ctx.beginPath();
  if (level === 'ok') { ctx.moveTo(x - r * 0.4, y); ctx.lineTo(x - r * 0.08, y + r * 0.32); ctx.lineTo(x + r * 0.42, y - r * 0.3); }
  if (level === 'mid') { ctx.moveTo(x - r * 0.42, y); ctx.lineTo(x + r * 0.42, y); }
  if (level === 'bad') { ctx.moveTo(x - r * 0.32, y - r * 0.32); ctx.lineTo(x + r * 0.32, y + r * 0.32); ctx.moveTo(x + r * 0.32, y - r * 0.32); ctx.lineTo(x - r * 0.32, y + r * 0.32); }
  ctx.stroke(); ctx.restore();
}
export const motion = v => (Math.abs(v) < 0.06 ? 'Still' : v > 0 ? 'Going up' : 'Going down');
export const moved = (A, i) => `${Math.max(0, Math.round(A.sig[i] - A.base))}${A.spec.unit}`;
export const PRAISE = { title: 'Great rep', sub: 'Keep this form', why: 'Every check passed. Do the next one the same way.' };

/** The full 1080x1920 picture used for the saved video. Laid out on a 1099 wide grid taken from the design. */
export function composite(ctx, A, t, img, vw, vh, crop, st = {}) {
  const fr = frameAt(A, t), i = fr.i, spec = A.spec, k = 1080 / 1099, H = 1920 / k, VW = 712;
  ctx.save(); ctx.scale(k, k);
  ctx.fillStyle = '#050605'; ctx.fillRect(0, 0, 1099, H);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, VW, H); ctx.clip();
  drawVideo(ctx, img, vw, vh, crop, 0, 0, VW, H);
  let g = ctx.createLinearGradient(610, 0, VW, 0); g.addColorStop(0, 'rgba(5,6,5,0)'); g.addColorStop(1, '#050605'); ctx.fillStyle = g; ctx.fillRect(610, 0, 102, H);
  g = ctx.createLinearGradient(0, H - 420, 0, H); g.addColorStop(0, 'rgba(5,6,5,0)'); g.addColorStop(1, 'rgba(5,6,5,.95)'); ctx.fillStyle = g; ctx.fillRect(0, H - 420, VW, 420);
  const s = VW / crop.w;
  overlay(ctx, A, fr, { s, dx: -crop.x * s, dy: -crop.y * s }, { u: 1, box: [0, 0, VW - 6, H - 40], labels: true, trail: true, focus: st.card });
  ctx.restore();

  const L = 712, W = 370, R = L + W, ph = phaseAt(A, i), rep = A.reps[ph.k], n = A.reps.length;
  const done = A.reps.filter(r => i >= r.done), last = done.at(-1);
  text(ctx, spec.name, L, 82, 54, COL.white, 800);
  const sw = text(ctx, `${spec.view === 'front' ? 'Front' : 'Side'} view, `, L, 113, 23, COL.dim, 600);
  text(ctx, n ? `rep ${ph.k + 1} of ${n}` : 'no reps', L + sw, 113, 23, COL.lime, 700);
  card(ctx, L, 148, W, 229, 24);
  ring(ctx, L + 111, 262, 82, 18, last?.score ?? null);
  text(ctx, last?.score != null ? String(last.score) : '–', L + 111, 274, 66, COL.white, 800, 'center'); text(ctx, '/100', L + 111, 303, 20, COL.dim, 600, 'center');
  text(ctx, last ? `Rep ${last.no} score` : 'First rep', L + 224, 210, 21, COL.lime, 700);
  ctx.fillStyle = 'rgba(255,255,255,.1)'; ctx.fillRect(L + 224, 225, 128, 1);
  fit(ctx, spec.speed, L + 224, 257, 21, 135, COL.dim, 600);
  const vw2 = text(ctx, Math.abs(A.vel[i]).toFixed(2), L + 224, 301, 42, COL.white, 800); text(ctx, 'm/s', L + 230 + vw2, 301, 20, COL.dim, 600);
  text(ctx, motion(A.vel[i]), L + 224, 331, 21, COL.white, 700);
  const tw = (W - 27) / 4;
  spec.phases.forEach((p, q) => { const x = L + q * (tw + 9); card(ctx, x, 406, tw, 60, 18, { active: q === ph.p }); fit(ctx, p, x + tw / 2, 444, 21, tw - 12, q === ph.p ? COL.ink : COL.white, 700, 'center'); });
  const first = Math.max(0, Math.min(n - 4, ph.k - 2));
  A.reps.slice(first, first + 4).forEach((r, q) => {
    const x = L + q * (tw + 9), on = r === rep;
    card(ctx, x, 496, tw, 113, 18, { border: on ? COL.lime : null });
    text(ctx, `Rep ${r.no}`, x + 11, 524, 19, COL.dim, 600); text(ctx, i >= r.done && r.score != null ? String(r.score) : '–', x + 11, 572, 36, COL.white, 800);
    r.checks.forEach((c, m) => { ctx.beginPath(); ctx.arc(x + 15 + m * 11, 593, 4, 0, 7); ctx.fillStyle = i >= c.known && c.level ? COL[c.level] : COL.off; ctx.fill(); });
  });
  card(ctx, L, 639, W, 189, 22); text(ctx, spec.graph, L + 16, 676, 25, COL.white, 700);
  text(ctx, `${A.t[i].toFixed(1)} of ${A.t[A.n - 1].toFixed(1)} s`, R - 16, 676, 20, COL.dim, 600, 'right');
  graph(ctx, A, i, L + 16, 702, W - 32, 104, { numbers: true, lw: 3 });
  const stats = [...spec.labels.map(l => [l[1], `${Math.round(Math.abs(A.m[l[2]][i]))}°`, COL.lime]), [spec.move, moved(A, i), COL.white]];
  if (stats.length === 3) stats.splice(2, 0, ['Time', `${A.t[i].toFixed(1)} s`, COL.white]);
  stats.slice(0, 4).forEach(([a, b, c], q) => {
    const x = L + (q % 2) * 190, y = q < 2 ? 857 : 965;
    card(ctx, x, y, 180, 99, 18); fit(ctx, a === 'Lean' ? 'Torso lean' : /°/.test(b) && a.length < 6 ? `${a} angle` : a, x + 16, y + 33, 22, 150, COL.dim, 600); text(ctx, b, x + 16, y + 81, 40, c, 800);
  });
  card(ctx, L, 1093, W, 435, 22); text(ctx, n ? `Rep ${rep.no} checks` : 'Checks', L + 16, 1131, 25, COL.white, 700); text(ctx, 'Points', R - 16, 1131, 19, COL.dim, 600, 'right');
  const rh = 376 / spec.checks.length;
  (rep?.checks || []).forEach((c, q) => {
    const y = 1144 + q * rh, know = i >= c.known, col = know && c.level ? COL[c.level] : COL.dim, mid = y + rh / 2;
    ctx.fillStyle = 'rgba(255,255,255,.09)'; ctx.fillRect(L + 16, y, W - 32, 1);
    icon(ctx, L + 32, mid, 14, know ? c.level : null);
    fit(ctx, c.name, L + 59, mid - 3, 22, 224, know ? COL.white : '#c4c6cc', 600); text(ctx, know ? c.text : 'Waiting', L + 59, mid + 21, 19, col, 700);
    text(ctx, know && c.seen ? `${Math.round(c.pts)}/${c.max}` : `–/${c.max}`, R - 16, mid + 7, 22, col, 700, 'right');
  });
  card(ctx, L, 1558, W, 122, 22); text(ctx, n ? `Rep ${rep.no} timing` : 'Timing', L + 16, 1594, 25, COL.white, 700);
  if (rep) [[1, rep.go, rep.c], [2, rep.hold, rep.e], [3, rep.back, rep.b]].forEach(([p, v, at], q) => { const x = L + 16 + q * 116; text(ctx, spec.phases[p], x, 1625, 20, COL.dim, 600); text(ctx, i >= at ? `${v.toFixed(1)} s` : '–', x, 1660, 32, COL.white, 800); });
  if (last) {
    const f = last.fix || PRAISE;
    card(ctx, L, 1709, W, 92, 22, { active: true }); badge(ctx, L + 43, 1755, 24, last.fix);
    fit(ctx, f.title, L + 83, 1752, 33, W - 100, COL.ink, 800); fit(ctx, f.sub, L + 83, 1780, 21, W - 100, COL.ink, 700);
  }
  text(ctx, `cm based on height ${Math.round(A.height)} cm`, L, 1848, 19, COL.dim, 600); text(ctx, 'Single-camera estimate', L, 1871, 19, COL.dim, 600);
  if (st.card) explain(ctx, st.card, 24, H - 90, 660);
  ctx.restore();
}
function badge(ctx, x, y, r, fix) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = COL.ink; ctx.fill();
  ctx.save(); ctx.strokeStyle = COL.lime; ctx.lineWidth = r * 0.14; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
  if (fix) { ctx.moveTo(x, y - r * 0.42); ctx.lineTo(x, y + r * 0.1); ctx.moveTo(x, y + r * 0.42); ctx.lineTo(x, y + r * 0.421); } else { ctx.moveTo(x - r * 0.4, y); ctx.lineTo(x - r * 0.1, y + r * 0.3); ctx.lineTo(x + r * 0.42, y - r * 0.3); }
  ctx.stroke(); ctx.restore();
}
// The explanation shown while the saved video is paused; its bottom edge is at y.
function explain(ctx, c, x, y, w) {
  const lines = c.short ? [c.sub] : wrap(ctx, c.why, 32, w - 60, 600), h = 104 + lines.length * 42;
  card(ctx, x, y - h, w, h, 26, { border: COL[c.level] || COL.lime });
  text(ctx, c.title, x + 30, y - h + 62, 46, COL[c.level] || COL.lime, 800);
  lines.forEach((l, q) => text(ctx, l, x + 30, y - h + 112 + q * 42, 32, COL.white, 600));
}
/** Closing picture of the saved video. */
export function endCard(ctx, spec, st) {
  ctx.fillStyle = 'rgba(5,6,5,.86)'; ctx.fillRect(0, 0, 1080, 1920);
  text(ctx, spec.name, 540, 480, 84, COL.white, 800, 'center'); text(ctx, `${st.count} ${st.count === 1 ? 'rep' : 'reps'}`, 540, 545, 42, COL.dim, 600, 'center');
  ring(ctx, 540, 830, 190, 40, st.avg); text(ctx, String(st.avg ?? '–'), 540, 865, 150, COL.white, 800, 'center'); text(ctx, 'average', 540, 925, 38, COL.dim, 600, 'center');
  const f = st.fixes[0], b = f && st.top;
  card(ctx, 120, 1150, 840, 190, 40, { active: true });
  fit(ctx, b ? `Fix first: ${b.title}` : 'Great set', 540, 1240, 58, 760, COL.ink, 800, 'center'); fit(ctx, b ? `Missed in ${f.missed} of ${f.seen} reps` : 'Every check passed', 540, 1300, 36, 760, COL.ink, 700, 'center');
}

/** Summary picture to save and share. */
export function summaryCard(s) {
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1920;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(540, 300, 50, 540, 300, 1300); g.addColorStop(0, '#1b2210'); g.addColorStop(0.6, '#070807'); g.addColorStop(1, '#050605');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1920);
  text(ctx, 'Workout summary', 70, 150, 76, COL.white, 800); text(ctx, s.when, 70, 205, 36, COL.dim, 600);
  ring(ctx, 270, 450, 160, 34, s.avg); text(ctx, String(s.avg ?? '–'), 270, 482, 122, COL.white, 800, 'center'); text(ctx, 'average', 270, 532, 32, COL.dim, 600, 'center');
  s.tiles.forEach(([a, b], q) => { const x = 510 + (q % 2) * 255, y = 290 + (q >> 1) * 170; card(ctx, x, y, 240, 150, 28); text(ctx, a, x + 26, y + 50, 30, COL.dim, 600); fit(ctx, b, x + 26, y + 116, 56, 190, COL.white, 800); });
  let y = 700;
  text(ctx, 'Sets', 70, y, 42, COL.white, 800); y += 28;
  for (const z of s.sets.slice(0, 4)) {
    card(ctx, 70, y, 940, 116, 28); text(ctx, z.name, 104, y + 52, 38, COL.white, 700); text(ctx, z.line, 104, y + 92, 28, COL.dim, 600);
    text(ctx, String(z.avg ?? '–'), 976, y + 76, 58, COL.lime, 800, 'right'); y += 132;
  }
  if (s.sets.length > 4) { text(ctx, `and ${s.sets.length - 4} more`, 70, y + 30, 30, COL.dim, 600); y += 50; }
  y += 50; text(ctx, s.fixes.length ? 'Fix these first' : 'Nothing to fix', 70, y, 42, COL.white, 800); y += 28;
  for (const f of s.fixes.slice(0, 3)) {
    if (y > 1590) break;
    card(ctx, 70, y, 940, 116, 28); icon(ctx, 126, y + 58, 26, f.level); fit(ctx, f.title, 178, y + 52, 38, 800, COL.white, 700); fit(ctx, f.line, 178, y + 92, 28, 800, COL.dim, 600); y += 132;
  }
  y = Math.min(y + 20, 1690);
  const lines = wrap(ctx, s.next, 34, 860, 700).slice(0, 2); card(ctx, 70, y, 940, 60 + lines.length * 44, 28, { active: true });
  lines.forEach((l, q) => text(ctx, l, 106, y + 62 + q * 44, 34, COL.ink, 700));
  text(ctx, 'Form Check. Camera estimate, not medical advice.', 540, 1880, 26, COL.dim, 600, 'center');
  return cv;
}
