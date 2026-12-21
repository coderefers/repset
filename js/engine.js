// Turns tracked body points into reps, measurements and scores. No DOM in here, so it can be tested with Node.
export const JOINTS = {
  nose: [0, 0], ear: [7, 8], mouth: [9, 10], sh: [11, 12], el: [13, 14], wr: [15, 16],
  hip: [23, 24], kn: [25, 26], an: [27, 28], he: [29, 30], to: [31, 32],
};
export const NAMES = Object.keys(JOINTS);
const FEET = new Set(['an', 'he', 'to']);
export const SEEN = 0.35; // below this confidence a joint is hidden and not scored

export const ramp = (v, zero, full) => Math.max(0, Math.min(1, (v - zero) / (full - zero)));
const pct = (arr, p) => {
  const s = arr.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] : NaN;
};
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
export function angleAt(a, b, c) {
  const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
  const d = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / d))) * 180 / Math.PI;
}

// Median of 5 removes single-frame jumps; the Gaussian removes jitter without adding delay.
function smooth(v, t, sigma) {
  const n = v.length, m = new Float64Array(n), out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) w.push(v[k]);
    w.sort((a, b) => a - b);
    m[i] = w.length % 2 ? w[w.length >> 1] : (w[w.length / 2 - 1] + w[w.length / 2]) / 2;
  }
  for (let i = 0; i < n; i++) {
    let s = 0, ws = 0;
    for (let d = -1; d <= 1; d += 2) {
      for (let k = d < 0 ? i : i + 1; k >= 0 && k < n; k += d) {
        const z = (t[k] - t[i]) / sigma;
        if (Math.abs(z) > 4) break;
        const w = Math.exp(-0.5 * z * z);
        s += w * m[k]; ws += w;
      }
    }
    out[i] = s / ws;
  }
  return out;
}

function fillGaps(frames) {
  // Frames without a person get points interpolated from their neighbours, with zero confidence.
  const good = frames.map((f, i) => (f.lm ? i : -1)).filter(i => i >= 0);
  if (!good.length) return null;
  let g = 0;
  return frames.map((f, i) => {
    if (f.lm) return f.lm;
    while (g < good.length - 1 && good[g + 1] < i) g++;
    const a = good[g], b = good[Math.min(g + 1, good.length - 1)];
    const q = b === a ? 0 : Math.max(0, Math.min(1, (i - a) / (b - a)));
    return frames[a].lm.map((p, k) => {
      const r = frames[b].lm[k];
      return { x: p.x + (r.x - p.x) * q, y: p.y + (r.y - p.y) * q, v: 0 };
    });
  });
}

/**
 * frames: [{t: seconds, lm: [{x, y, v} * 33] | null}] in video pixels
 * opts: {height, side?, cm?, face?, fixes?: [{t, k: landmark index, dx, dy}]}
 */
export function prepare(frames, spec, opts) {
  const lm = fillGaps(frames);
  if (!lm) return null;
  const n = frames.length, t = frames.map(f => f.t), front = spec.view === 'front';
  const fixes = opts.fixes || [];
  const val = (i, k, c) => {
    let v = lm[i][k][c];
    for (const f of fixes) {
      const d = Math.abs(t[i] - f.t);
      if (f.k === k && d < 0.5) v += (c === 'x' ? f.dx : f.dy) * Math.cos(d * Math.PI) ** 2;
    }
    return v;
  };
  const sideVis = s => mean(['sh', 'el', 'wr', 'hip', 'kn', 'an'].map(j => mean(lm.map(f => f[JOINTS[j][s]].v))));
  const side = opts.side ?? (sideVis(0) > sideVis(1) ? 0 : 1);
  const track = (k, sigma) => {
    const xs = [], ys = [], vs = [];
    for (let i = 0; i < n; i++) { xs.push(val(i, k, 'x')); ys.push(val(i, k, 'y')); vs.push(lm[i][k].v); }
    const x = smooth(xs, t, sigma), y = smooth(ys, t, sigma), v = smooth(vs, t, 0.1);
    const fixed = fixes.filter(f => f.k === k);
    return Array.from({ length: n }, (_, i) => ({
      x: x[i], y: y[i], rx: xs[i], ry: ys[i],
      v: fixed.some(f => Math.abs(f.t - t[i]) < 0.5) ? 1 : v[i],
    }));
  };
  const P = {}, Q = {};
  for (const j of NAMES) {
    const sg = FEET.has(j) ? 0.12 : 0.04;
    P[j] = track(JOINTS[j][side], sg);
    if (front) Q[j] = track(JOINTS[j][1 - side], sg);
  }
  const C = Object.fromEntries(NAMES.map(j => [j, front
    ? P[j].map((p, i) => ({ x: (p.x + Q[j][i].x) / 2, y: (p.y + Q[j][i].y) / 2, v: Math.min(p.v, Q[j][i].v) }))
    : P[j]]));

  // Scale: longest seen length of each body segment against its usual share of standing height.
  let px = 0, share = 0;
  for (const [a, b, s] of [['sh', 'hip', 0.288], ['hip', 'kn', 0.245], ['kn', 'an', 0.246]]) {
    const len = C[a].map((p, i) => (p.v > 0.5 && C[b][i].v > 0.5 ? Math.hypot(p.x - C[b][i].x, p.y - C[b][i].y) : NaN));
    if (len.filter(Number.isFinite).length > n * 0.15) { px += pct(len, 0.85); share += s; }
  }
  const cm = opts.cm ?? (px ? opts.height * share / px : NaN);
  let toe = pct(P.to.map((p, i) => p.x - P.he[i].x), 0.5);
  if (Math.abs(toe) * cm < 5) toe = pct(P.nose.map((p, i) => p.x - P.ear[i].x), 0.5);
  const face = opts.face ?? (toe < 0 ? -1 : 1);

  const ang = (a, b, c) => {
    const f = S => S[b].map((_, i) => angleAt(S[a][i], S[b][i], S[c][i]));
    const one = f(P);
    if (!front) return one;
    const two = f(Q);
    return one.map((v, i) => (v + two[i]) / 2);
  };
  const m = {
    knee: ang('hip', 'kn', 'an'), hip: ang('sh', 'hip', 'kn'), elbow: ang('sh', 'el', 'wr'),
    line: ang('sh', 'hip', 'an'), arm: ang('hip', 'sh', 'el'),
    lean: C.sh.map((s, i) => Math.atan2((s.x - C.hip[i].x) * face, C.hip[i].y - s.y) * 180 / Math.PI),
    forearm: C.wr.map((w, i) => Math.atan2(Math.abs(w.x - C.el[i].x), Math.abs(w.y - C.el[i].y)) * 180 / Math.PI),
    tilt: P.sh.map((p, i) => (front
      ? Math.atan2(Math.abs(p.y - Q.sh[i].y), Math.abs(p.x - Q.sh[i].x) || 1) * 180 / Math.PI : 0)),
  };
  const A = {
    n, t, side, face, cm, P, Q, C, m, spec, height: opts.height, reps: [],
    seen: (j, i) => Math.min(P[j][i].v, front ? Q[j][i].v : 1) >= SEEN,
  };
  A.sig = Float64Array.from({ length: n }, (_, i) => spec.signal(A, i));
  A.base = pct([...A.sig], 0.1);
  // Speed of the joint that moves the most, in m/s, positive when it goes up.
  const mv = C[spec.mover];
  A.vel = mv.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return b > a ? -(mv[b].y - mv[a].y) * cm / 100 / (t[b] - t[a]) : 0;
  });
  // Shoulder width against torso length tells a side view from a front view.
  A.turn = pct(lm.map((f, i) => Math.abs(f[11].x - f[12].x)
    / (Math.hypot(C.sh[i].x - C.hip[i].x, C.sh[i].y - C.hip[i].y) || 1)), 0.5);
  return A;
}

// Alternating low and high points that differ by at least th.
export function zigzag(s, th) {
  const out = []; let dir = 0, lo = 0, hi = 0;
  for (let i = 1; i < s.length; i++) {
    if (s[i] > s[hi]) hi = i;
    if (s[i] < s[lo]) lo = i;
    if (dir >= 0 && s[hi] - s[i] >= th) { out.push({ i: hi, top: true }); dir = -1; lo = i; }
    else if (dir <= 0 && s[i] - s[lo] >= th) { out.push({ i: lo, top: false }); dir = 1; hi = i; }
  }
  if (dir < 0) out.push({ i: lo, top: false, open: true });
  if (dir > 0) out.push({ i: hi, top: true, open: true });
  return out;
}

export function findReps(A, live = false) {
  const s = A.sig, T = A.t, last = A.n - 1;
  const range = pct([...s], 0.95) - pct([...s], 0.05);
  const z = zigzag(s, live ? A.spec.minMove : Math.max(A.spec.minMove, 0.45 * range)), reps = [];
  for (let k = 1; k < z.length - 1; k++) {
    if (!z[k].top || z[k - 1].top) continue;
    const l = z[k - 1].i, i = z[k].i, r = z[k + 1].i, open = z[k + 1].open;
    const up = s[i] - s[l], dn = s[i] - s[r];
    if (open && dn < (live ? 0.88 : 0.6) * up) continue; // the last rep was not finished
    let a = i, c = i, e = i, b = i;
    while (a > l && s[a] > s[l] + 0.1 * up) a--;
    while (c > l && s[c] > s[l] + 0.9 * up) c--;
    while (e < r && s[e] > s[r] + 0.9 * dn) e++;
    while (b < r && s[b] > s[r] + 0.1 * dn) b++;
    let done = b;
    while (done < last && T[done] < T[b] + 0.25) done++;
    if (live && open && T[last] < T[b] + 0.25) continue; // wait a moment so the end position is measured
    const rep = { l, a, c, i, e, b, r, done, go: T[c] - T[a], hold: T[e] - T[c], back: T[b] - T[e], size: up };
    if (A.spec.valid && !A.spec.valid(A, rep)) continue;
    reps.push(rep);
  }
  return reps;
}

export const over = (arr, a, b, f) => { let v = arr[a]; for (let i = a; i <= b; i++) v = f(v, arr[i]); return v; };
export const argBy = (arr, a, b, f) => { let k = a; for (let i = a; i <= b; i++) if (f(arr[i], arr[k])) k = i; return k; };

export function scoreRep(A, rep) {
  let got = 0, max = 0;
  rep.checks = A.spec.checks.map(c => {
    const seen = c.needs.every(j => {
      let ok = 0, tot = 0;
      for (let i = rep.a; i <= rep.b; i++) { tot++; if (A.seen(j, i)) ok++; }
      return ok / tot >= 0.6;
    });
    const base = {
      id: c.id, name: c.name, max: c.pts, at: c.at(A, rep),
      known: c.end ? rep.done : c.known ? c.known(rep) : rep.e,
    };
    base.known = Math.max(base.known, c.end ? 0 : Math.min(base.at, rep.done));
    if (!seen) return { ...base, seen: false, q: null, pts: null, text: 'Not clearly seen' };
    const v = c.value(A, rep), q = c.score(v);
    got += q * c.pts; max += c.pts;
    return { ...base, seen: true, v, q, pts: q * c.pts, text: c.text(v), level: q >= 0.95 ? 'ok' : q >= 0.5 ? 'mid' : 'bad', fix: q < 0.95 ? c.fix(v) : null };
  });
  rep.score = max >= 65 ? Math.round(got / max * 100) : null; // too little visible to be fair
  const worst = rep.checks.filter(c => c.seen && c.q < 0.95).sort((x, y) => y.max * (1 - y.q) - x.max * (1 - x.q))[0];
  rep.fix = null;
  if (worst) {
    const c = A.spec.checks.find(x => x.id === worst.id);
    rep.fix = { id: c.id, at: worst.at, level: worst.level, joints: c.show, ...worst.fix };
  }
  return rep;
}

export function analyse(frames, spec, opts) {
  const A = prepare(frames, spec, opts);
  if (!A) return null;
  A.reps = findReps(A).map(r => scoreRep(A, r));
  A.reps.forEach((r, i) => { r.no = i + 1; });
  return A;
}

// Which rep and which phase a frame belongs to. Phase 0 is the rest position.
export function phaseAt(A, i) {
  for (let k = 0; k < A.reps.length; k++) {
    const r = A.reps[k];
    if (i >= r.a && i <= r.b) return { k, p: i < r.c ? 1 : i <= r.e ? 2 : 3 };
  }
  return { k: Math.max(0, A.reps.filter(r => r.b < i).length - 1), p: 0 };
}

// The two tracked frames around a moment, so the skeleton can be drawn for the exact video frame.
export function frameAt(A, t) {
  let lo = 0, hi = A.n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (A.t[m] <= t + 1e-4) lo = m; else hi = m - 1; }
  const j = Math.min(A.n - 1, lo + 1);
  const q = j === lo ? 0 : Math.max(0, Math.min(1, (t - A.t[lo]) / (A.t[j] - A.t[lo])));
  return { i: q > 0.5 ? j : lo, lo, j, q };
}

// Figures for a finished set.
export function setStats(spec, reps) {
  const scored = reps.filter(r => r.score != null), sc = scored.map(r => r.score);
  const avg = f => (reps.length ? mean(reps.map(f)) : 0);
  const checks = spec.checks.map(c => {
    const all = reps.map(r => r.checks.find(x => x.id === c.id)).filter(x => x && x.seen);
    const q = all.length ? mean(all.map(x => x.q)) : null, bad = all.filter(x => x.q < 0.95);
    const worst = [...bad].sort((x, y) => x.q - y.q)[0];
    return {
      id: c.id, name: c.name, max: c.pts, q, seen: all.length, missed: bad.length,
      lost: q == null ? 0 : (1 - q) * c.pts, worst: worst ? worst.v : null,
    };
  });
  const half = Math.floor(sc.length / 2);
  return {
    count: reps.length, avg: sc.length ? Math.round(mean(sc)) : null,
    best: scored.length ? scored.reduce((a, b) => (b.score > a.score ? b : a)) : null,
    worst: scored.length ? scored.reduce((a, b) => (b.score < a.score ? b : a)) : null,
    spread: sc.length ? Math.max(...sc) - Math.min(...sc) : 0,
    fade: half >= 2 ? Math.round(mean(sc.slice(-half)) - mean(sc.slice(0, half))) : null,
    go: avg(r => r.go), hold: avg(r => r.hold), back: avg(r => r.back), checks,
    fixes: checks.filter(c => c.missed && c.lost >= 0.5).sort((a, b) => b.lost - a.lost),
    good: checks.filter(c => c.seen && c.q >= 0.95).sort((a, b) => b.max - a.max),
  };
}
