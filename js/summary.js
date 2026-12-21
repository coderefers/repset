// Turns the finished sets of a workout into a plain-language summary. No DOM in here.
import { setStats } from './engine.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** The wording of a mistake, taken from the rep where it was worst. */
function wording(reps, id) {
  const bad = reps.map(r => r.checks.find(c => c.id === id)).filter(c => c?.seen && c.fix).sort((a, b) => a.q - b.q)[0];
  return bad ? { ...bad.fix, level: bad.level } : null;
}

/** sets: [{spec, reps}] */
export function summarise(sets, now = new Date()) {
  const rows = sets.map(s => ({ ...s, stats: setStats(s.spec, s.reps) }));
  const reps = rows.flatMap(r => r.reps), scored = reps.filter(r => r.score != null);
  const avg = scored.length ? Math.round(scored.reduce((a, r) => a + r.score, 0) / scored.length) : null;
  const best = scored.length ? Math.max(...scored.map(r => r.score)) : null;
  const moving = reps.reduce((a, r) => a + r.go + r.hold + r.back, 0);

  // The same mistake in several sets of one exercise is counted together
  const groups = new Map();
  for (const r of rows) groups.set(r.spec.id, { spec: r.spec, reps: [...(groups.get(r.spec.id)?.reps || []), ...r.reps] });
  const fixes = [], good = [];
  for (const { spec, reps: all } of groups.values()) {
    const st = setStats(spec, all);
    for (const f of st.fixes) {
      const w = wording(all, f.id);
      if (w) fixes.push({ ...w, id: f.id, exercise: spec.name, lost: f.lost * all.length, line: `${spec.name}: ${f.missed} of ${plural(f.seen, 'rep')}` });
    }
    for (const g of st.good) good.push({ exercise: spec.name, name: g.name });
  }
  fixes.sort((a, b) => b.lost - a.lost);

  const notes = [];
  for (const r of rows) {
    const s = r.stats;
    if (s.fade != null && s.fade <= -5) notes.push(`${r.spec.name}: your score dropped ${-s.fade} points in the second half, so tiredness changed your form. Stop a rep or two earlier.`);
    else if (s.fade != null && s.fade >= 5) notes.push(`${r.spec.name}: you improved by ${s.fade} points in the second half.`);
    else if (s.count >= 3 && s.spread <= 6 && s.avg != null) notes.push(`${r.spec.name}: very steady, every rep was within ${plural(s.spread, 'point')}.`);
    else if (s.count >= 3 && s.spread >= 20) notes.push(`${r.spec.name}: your reps varied by ${s.spread} points. Try to make each one look the same.`);
  }
  const top = fixes[0];
  let next = 'Record a set to get a plan for next time.';
  if (top && avg < 90) next = `Next time: keep the same weight and work on one thing. ${top.title}.`;
  else if (top) next = `Next time: strong form. Polish one thing: ${top.title.toLowerCase()}.`;
  else if (scored.length) next = 'Next time: your form is ready for one or two more reps.';

  return {
    when: now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
    avg, best, count: reps.length, rows, fixes, good, notes: [...new Set(notes)], next,
    tiles: [['Sets', String(rows.length)], ['Reps', String(reps.length)], ['Best rep', String(best ?? '–')], ['Time moving', moving < 60 ? `${Math.round(moving)} s` : `${Math.floor(moving / 60)}m ${Math.round(moving % 60)}s`]],
    sets: rows.map(r => ({ name: r.spec.name, avg: r.stats.avg, line: `${plural(r.stats.count, 'rep')}, lowering ${(r.spec.checks.find(c => c.id === 'tempo') && r.stats.count ? r.stats[r.spec.down ? 'go' : 'back'] : 0).toFixed(1)} s on average` })),
  };
}
