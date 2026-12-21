// The 8 exercises: how a rep is found, and the scoring rules.
// The limits are common coaching guides, not an official standard. Change them here.
import { ramp, over, argBy } from './engine.js';

const deg = v => `${Math.round(v)}°`, sec = v => `${v.toFixed(1)} s`;
const cms = v => `${Math.abs(v) < 0.5 ? 0 : Math.round(v)} cm`, signed = v => `${v >= 0.5 ? '+' : ''}${cms(v)}`;
const max = (a, b) => Math.max(a, b), min = (a, b) => Math.min(a, b);
const gt = (a, b) => a > b, lt = (a, b) => a < b;
const spread = (arr, a, b) => over(arr, a, b, max) - over(arr, a, b, min);
const xs = pts => pts.map(p => p.x), ys = pts => pts.map(p => p.y);
const TORSO = ['sh-hip'], ARM = ['sh-el', 'el-wr'], LEG = ['hip-kn', 'kn-an'], FOOT = ['an-he', 'he-to'];

// The part of the rep where the body or weight comes down.
const tempo = (which, pts, needs, show) => ({
  id: 'tempo', name: 'Lowering 1 s or more', pts, needs, show,
  at: (A, r) => (which === 'go' ? r.c : r.b), known: r => (which === 'go' ? r.c : r.b),
  value: (A, r) => r[which], score: v => ramp(v, 0, 1), text: sec,
  fix: v => ({
    title: 'Lower slower', sub: `${sec(v)}, aim for 1 s`, say: 'Go down slower',
    why: `You came down in ${sec(v)}. Take 1 full second so your muscles control the movement, not gravity.`,
  }),
});
const pause = (name, aim, pts, needs, show, where) => ({
  id: 'pause', name: `${name} ${aim} s`, pts, needs, show, at: (A, r) => r.i, known: r => r.e,
  value: (A, r) => r.hold, score: v => ramp(v, 0, aim), text: sec,
  fix: v => ({
    title: `Pause ${where}`, sub: `${sec(v)}, aim for ${aim} s`, say: `Pause ${where}`,
    why: `You spent ${sec(v)} ${where}. Pausing for ${aim} s stops you bouncing and keeps the muscle working.`,
  }),
});
// A joint angle that must get past a limit at one moment of the rep.
const reach = (id, name, pts, metric, zero, full, at, needs, show, fix, extra = {}) => ({
  id, name, pts, needs, show, at, known: r => r.e, value: (A, r) => A.m[metric][at(A, r)],
  score: v => ramp(v, zero, full), text: deg, fix, ...extra,
});
const restStart = metric => (A, r) => argBy(A.m[metric], r.l, r.a, gt);
const restEnd = metric => (A, r) => argBy(A.m[metric], r.b, r.done, gt);
const feetStill = (A, r) => spread(xs(A.C.an), r.a, r.b) * A.cm < 25;
const handDrift = A => A.P.wr.map((w, i) => Math.abs(w.x - (A.P.an[i].x + A.P.to[i].x) / 2) * A.cm);
const third = r => r.a + Math.ceil((r.c - r.a) / 2);

export const EXERCISES = [
  {
    id: 'squat', name: 'Squat', view: 'side', tested: true, phases: ['Stand', 'Lower', 'Bottom', 'Rise'],
    down: true, minMove: 18, mover: 'hip', graph: 'Hip depth', speed: 'Hip speed', move: 'Hip dropped', unit: ' cm',
    signal: (A, i) => A.C.hip[i].y * A.cm, main: ['sh-hip', 'hip-kn', 'kn-an', 'an-he', 'he-to'],
    labels: [['kn', 'Knee', 'knee'], ['hip', 'Hip', 'hip'], ['lean', 'Lean', 'lean']],
    guide: 'kn', valid: (A, r) => feetStill(A, r) && A.m.knee[r.i] < 135,
    tip: 'Turn sideways, with your head and feet in the picture.',
    checks: [
      {
        id: 'depth', name: 'Depth: hip below knee', pts: 25, needs: ['hip', 'kn'], show: ['hip-kn'],
        at: (A, r) => r.i, value: (A, r) => (A.P.hip[r.i].y - A.P.kn[r.i].y) * A.cm,
        score: v => ramp(v, -10, 0), text: signed,
        fix: v => ({
          title: 'Sit deeper', sub: `Hip ${cms(-v)} above the knee`, say: 'Go deeper',
          why: `Your hip stopped ${cms(-v)} above your knee. Sit down until your hip is level with your knee.`,
        }),
      },
      {
        id: 'lean', name: 'Torso lean 45° or less', pts: 20, needs: ['sh', 'hip'], show: TORSO,
        at: (A, r) => argBy(A.m.lean, r.a, r.b, gt), value: (A, r) => over(A.m.lean, r.a, r.b, max),
        score: v => ramp(v, 60, 45), text: deg,
        fix: v => ({
          title: 'Chest up', sub: `You lean ${deg(v)}, aim for 45°`, say: 'Chest up',
          why: `Your chest tipped ${deg(v)} forward. Lift it so your legs do the work, not your lower back.`,
        }),
      },
      {
        id: 'heels', name: 'Heels stay down', pts: 15, needs: ['he', 'to'], show: FOOT,
        at: (A, r) => argBy(ys(A.P.he), r.a, r.b, lt),
        value: (A, r) => {
          // The heel must rise both from the floor and compared with the toes, so camera shake does not count.
          const h = ys(A.P.he), t = ys(A.P.to);
          const lift = h.map(v => h[r.a] - v), rel = h.map((v, i) => (t[i] - v) - (t[r.a] - h[r.a]));
          return Math.max(0, Math.min(over(lift, r.a, r.b, max), over(rel, r.a, r.b, max)) * A.cm);
        },
        score: v => ramp(v, 6, 3), text: v => (v <= 3 ? 'Yes' : `Up ${cms(v)}`),
        fix: v => ({
          title: 'Heels down', sub: `Heels rose ${cms(v)}`, say: 'Keep your heels down',
          why: `Your heels lifted about ${cms(v)}. Push the floor away through your whole foot.`,
        }),
      },
      tempo('go', 15, ['hip'], LEG),
      pause('Near bottom', 0.5, 10, ['hip'], LEG, 'at the bottom'),
      reach('tall', 'Stand tall, knee 165°+', 15, 'knee', 145, 165, restEnd('knee'), ['hip', 'kn', 'an'], LEG, v => ({
        title: 'Stand tall', sub: `Knee ${deg(v)}, aim for 165°`, say: 'Stand up tall',
        why: `Your knees stopped at ${deg(v)}. Finish each rep standing fully upright.`,
      }), { end: true }),
    ],
    warn: (A, i) => (A.m.lean[i] > 58 ? { say: 'Chest up', joints: TORSO } : null),
  },
  {
    id: 'deadlift', name: 'Deadlift', view: 'side', phases: ['Floor', 'Pull', 'Lockout', 'Lower'],
    minMove: 35, mover: 'sh', graph: 'Hip angle', speed: 'Shoulder speed', move: 'Hips opened', unit: '°',
    signal: (A, i) => A.m.hip[i], main: ['sh-hip', 'hip-kn', 'kn-an', 'an-he', 'he-to'],
    labels: [['kn', 'Knee', 'knee'], ['hip', 'Hip', 'hip'], ['lean', 'Lean', 'lean']], valid: feetStill,
    tip: 'Turn sideways, whole body in the picture. The app cannot see if your lower back is rounded.',
    checks: [
      reach('lock', 'Lockout, hip 165°+', 25, 'hip', 145, 165, (A, r) => r.i, ['sh', 'hip', 'kn'], ['sh-hip', 'hip-kn'], v => ({
        title: 'Finish the lockout', sub: `Hip ${deg(v)}, aim for 165°`, say: 'Stand up fully',
        why: `Your hips stopped at ${deg(v)}. Squeeze your glutes and stand fully upright at the top.`,
      })),
      {
        id: 'path', name: 'Hands close to body', pts: 20, needs: ['wr', 'an', 'to'], show: ARM,
        at: (A, r) => argBy(handDrift(A), r.a, r.b, gt), value: (A, r) => over(handDrift(A), r.a, r.b, max),
        score: v => ramp(v, 25, 11), text: v => `${cms(v)} off`,
        fix: v => ({
          title: 'Keep it close', sub: `Hands ${cms(v)} from mid-foot`, say: 'Keep the bar close',
          why: `Your hands drifted ${cms(v)} from the middle of your foot. Slide the weight up along your legs.`,
        }),
      },
      {
        id: 'hips', name: 'Hips and chest rise together', pts: 15, needs: ['sh', 'hip'], show: TORSO,
        at: (A, r) => argBy(A.m.lean, r.a, third(r), gt),
        value: (A, r) => over(A.m.lean, r.a, third(r), max) - A.m.lean[r.a],
        score: v => ramp(v, 20, 8), text: v => (v <= 8 ? 'Yes' : `Chest dipped ${deg(v)}`),
        fix: v => ({
          title: 'Lift the chest too', sub: `Chest dipped ${deg(v)}`, say: 'Chest and hips together',
          why: `Your hips shot up first and your chest dipped ${deg(v)}. Raise both at the same speed.`,
        }),
      },
      {
        id: 'hinge', name: 'Hips above knees at start', pts: 10, needs: ['hip', 'kn'], show: ['hip-kn'],
        at: (A, r) => r.a, known: r => r.a, value: (A, r) => (A.P.kn[r.a].y - A.P.hip[r.a].y) * A.cm,
        score: v => ramp(v, 0, 5), text: signed,
        fix: () => ({
          title: 'Start with hips higher', sub: 'They were level with the knees', say: 'Hips higher',
          why: 'You started very low, like a squat. Set your hips above your knees before you pull.',
        }),
      },
      {
        id: 'back', name: 'No leaning back at top', pts: 10, needs: ['sh', 'hip'], show: TORSO,
        at: (A, r) => argBy(A.m.lean, r.c, r.e, lt), value: (A, r) => Math.max(0, -over(A.m.lean, r.c, r.e, min)),
        score: v => ramp(v, 20, 10), text: deg,
        fix: v => ({
          title: "Don't lean back", sub: `You lean back ${deg(v)}`, say: "Don't lean back",
          why: `You leaned back ${deg(v)} at the top. Stop when you are standing straight.`,
        }),
      },
      tempo('back', 10, ['sh', 'hip'], TORSO),
      pause('Lockout hold', 0.3, 10, ['sh', 'hip'], TORSO, 'at the top'),
    ],
  },
  {
    id: 'bench', name: 'Bench press', view: 'side', phases: ['Top', 'Lower', 'Chest', 'Press'],
    down: true, minMove: 40, mover: 'wr', graph: 'Elbow bend', speed: 'Hand speed', move: 'Elbow bent', unit: '°',
    signal: (A, i) => 180 - A.m.elbow[i], main: ARM, labels: [['el', 'Elbow', 'elbow'], ['wr', 'Forearm tilt', 'forearm']],
    tip: 'Phone level with the bench, nothing blocking your arm. Turn the phone sideways if you need more room.',
    checks: [
      reach('depth', 'Depth, elbow 90° or less', 25, 'elbow', 120, 90, (A, r) => r.i, ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Lower it further', sub: `Elbow ${deg(v)}, aim for 90°`, say: 'Lower further',
        why: `Your elbows only bent to ${deg(v)}. Bring the weight down close to your chest.`,
      })),
      reach('lock', 'Full press, elbow 160°+', 20, 'elbow', 140, 160, restEnd('elbow'), ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Press all the way', sub: `Elbow ${deg(v)}, aim for 160°`, say: 'Press all the way up',
        why: `Your arms stopped at ${deg(v)}. Straighten them at the top of every rep.`,
      }), { end: true }),
      reach('stack', 'Wrist over elbow', 20, 'forearm', 40, 15, (A, r) => r.i, ['el', 'wr'], ['el-wr'], v => ({
        title: 'Wrist over elbow', sub: `Forearm tilted ${deg(v)}`, say: 'Wrists over elbows',
        why: `Your forearm tilted ${deg(v)} at the bottom. Keep your wrist straight above your elbow.`,
      })),
      tempo('go', 15, ['el', 'wr'], ARM),
      pause('At chest', 0.3, 10, ['el', 'wr'], ARM, 'at the chest'),
      {
        id: 'feet', name: 'Feet stay planted', pts: 10, needs: ['an'], show: FOOT, at: (A, r) => r.i, known: r => r.b,
        value: (A, r) => Math.hypot(spread(xs(A.P.an), r.a, r.b), spread(ys(A.P.an), r.a, r.b)) * A.cm,
        score: v => ramp(v, 14, 6), text: v => (v <= 6 ? 'Yes' : `Moved ${cms(v)}`),
        fix: v => ({
          title: 'Plant your feet', sub: `They moved ${cms(v)}`, say: 'Keep your feet still',
          why: `Your feet moved about ${cms(v)}. Press them into the floor to stay stable.`,
        }),
      },
    ],
  },
  {
    id: 'press', name: 'Overhead press', view: 'side', phases: ['Start', 'Press', 'Lockout', 'Lower'],
    minMove: 18, mover: 'wr', graph: 'Hand height', speed: 'Hand speed', move: 'Hands raised', unit: ' cm',
    signal: (A, i) => (A.P.sh[i].y - A.P.wr[i].y) * A.cm, main: [...ARM, 'sh-hip'],
    labels: [['el', 'Elbow', 'elbow'], ['lean', 'Lean', 'lean']], valid: feetStill,
    tip: 'Turn sideways and leave space above your head for your arms.',
    checks: [
      reach('lock', 'Full press, elbow 160°+', 25, 'elbow', 135, 160, (A, r) => argBy(A.m.elbow, r.c, r.e, gt), ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Press all the way', sub: `Elbow ${deg(v)}, aim for 160°`, say: 'Press all the way up',
        why: `Your arms stopped at ${deg(v)}. Straighten them fully overhead.`,
      })),
      {
        id: 'back', name: 'Back lean 10° or less', pts: 25, needs: ['sh', 'hip'], show: TORSO, known: r => r.b,
        at: (A, r) => argBy(A.m.lean, r.a, r.b, lt), value: (A, r) => Math.max(0, -over(A.m.lean, r.a, r.b, min)),
        score: v => ramp(v, 25, 10), text: deg,
        fix: v => ({
          title: "Don't lean back", sub: `You lean back ${deg(v)}, aim for 10°`, say: 'Stand straight',
          why: `You leaned back ${deg(v)}. Tighten your stomach and glutes to protect your lower back.`,
        }),
      },
      {
        id: 'over', name: 'Hands over shoulders', pts: 20, needs: ['sh', 'wr'], show: ARM, at: (A, r) => r.i,
        value: (A, r) => Math.abs(A.P.wr[r.i].x - A.P.sh[r.i].x) * A.cm, score: v => ramp(v, 22, 10), text: v => `${cms(v)} off`,
        fix: v => ({
          title: 'Press straight up', sub: `Hands ${cms(v)} off line`, say: 'Straight up',
          why: `At the top your hands were ${cms(v)} away from the line of your shoulders. Finish directly over them.`,
        }),
      },
      {
        id: 'start', name: 'Start at shoulder level', pts: 10, needs: ['sh', 'wr'], show: ARM, at: (A, r) => r.l, known: r => r.a,
        value: (A, r) => (A.P.sh[r.l].y - A.P.wr[r.l].y) * A.cm, score: v => ramp(v, 28, 15), text: signed,
        fix: v => ({
          title: 'Lower to shoulders', sub: `Hands stayed ${cms(v)} above`, say: 'Lower to your shoulders',
          why: `You began with your hands ${cms(v)} above your shoulders. Start lower for a full rep.`,
        }),
      },
      {
        id: 'legs', name: 'No push from legs', pts: 10, needs: ['hip', 'kn', 'an'], show: LEG, at: (A, r) => argBy(A.m.knee, r.a, r.c, lt),
        value: (A, r) => over(A.m.knee, r.a, r.c, min), score: v => ramp(v, 145, 162), text: v => `Knee ${deg(v)}`,
        fix: v => ({
          title: 'Keep legs straight', sub: `Knee bent to ${deg(v)}`, say: 'Legs straight',
          why: `Your knees bent to ${deg(v)} to help the lift. Keep them straight so your shoulders do the work.`,
        }),
      },
      tempo('back', 10, ['wr'], ARM),
    ],
  },
  {
    id: 'pullup', name: 'Pull-up', view: 'front', phases: ['Hang', 'Pull', 'Top', 'Lower'],
    minMove: 14, mover: 'sh', graph: 'Body height', speed: 'Body speed', move: 'Body raised', unit: ' cm',
    signal: (A, i) => (A.C.wr[i].y - A.C.sh[i].y) * A.cm, main: [...ARM, 'sh-sh', 'sh-hip'],
    labels: [['el', 'Elbow', 'elbow'], ['sh', 'Tilt', 'tilt']],
    tip: 'Film from the front or back, with your hands and hips in the picture.',
    checks: [
      {
        id: 'chin', name: 'Chin over hands', pts: 30, needs: ['wr', 'sh'], show: ARM, at: (A, r) => r.i,
        // The chin sits about 4 cm below the mouth. From behind, the mouth position is an estimate.
        value: (A, r) => (A.C.wr[r.i].y - A.C.mouth[r.i].y) * A.cm - 4, score: v => ramp(v, -12, 0), text: signed,
        fix: v => ({
          title: 'Pull higher', sub: `Chin ${cms(-v)} below your hands`, say: 'Pull higher',
          why: `Your chin stayed about ${cms(-v)} below your hands. Drive your elbows down to get over the bar.`,
        }),
      },
      reach('hang', 'Full hang, elbow 155°+', 20, 'elbow', 125, 155, restStart('elbow'), ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Go to a full hang', sub: `Elbow ${deg(v)}, aim for 155°`, say: 'Full hang at the bottom',
        why: `You started with your elbows at ${deg(v)}. Straighten your arms at the bottom of each rep.`,
      }), { known: r => r.a }),
      {
        id: 'even', name: 'Both sides even', pts: 15, needs: ['sh'], show: ['sh-sh'], known: r => r.b,
        at: (A, r) => argBy(A.m.tilt, r.a, r.b, gt), value: (A, r) => over(A.m.tilt, r.a, r.b, max),
        score: v => ramp(v, 16, 7), text: v => `${deg(v)} tilt`,
        fix: v => ({
          title: 'Pull evenly', sub: `Shoulders tilt ${deg(v)}`, say: 'Pull with both sides',
          why: `One shoulder was higher, a tilt of ${deg(v)}. Pull equally with both arms.`,
        }),
      },
      {
        id: 'swing', name: 'No swinging', pts: 15, needs: ['hip'], show: ['sh-hip'], at: (A, r) => r.i, known: r => r.b,
        value: (A, r) => spread(xs(A.C.hip), r.a, r.b) * A.cm, score: v => ramp(v, 25, 10), text: v => `${cms(v)} sway`,
        fix: v => ({
          title: 'Stop the swing', sub: `Hips swayed ${cms(v)}`, say: 'Stay still, no swing',
          why: `Your hips swayed ${cms(v)}. Tighten your stomach and squeeze your legs together.`,
        }),
      },
      tempo('back', 10, ['sh'], ARM),
      pause('Top hold', 0.2, 10, ['sh'], ARM, 'at the top'),
    ],
  },
  {
    id: 'pushup', name: 'Push-up', view: 'side', phases: ['Top', 'Lower', 'Bottom', 'Push'],
    down: true, minMove: 35, mover: 'sh', graph: 'Elbow bend', speed: 'Chest speed', move: 'Elbow bent', unit: '°',
    signal: (A, i) => 180 - A.m.elbow[i], main: [...ARM, 'sh-hip', 'hip-kn', 'kn-an'],
    labels: [['el', 'Elbow', 'elbow'], ['hip', 'Body line', 'line']],
    tip: 'Phone near the floor, turned sideways so your whole body fits.',
    checks: [
      reach('depth', 'Depth, elbow 90° or less', 25, 'elbow', 120, 90, (A, r) => r.i, ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Go lower', sub: `Elbow ${deg(v)}, aim for 90°`, say: 'Go lower',
        why: `Your elbows only bent to ${deg(v)}. Lower your chest until they reach 90°.`,
      })),
      {
        id: 'line', name: 'Body in a straight line', pts: 30, needs: ['sh', 'hip', 'an'], show: ['sh-hip', 'hip-kn', 'kn-an'], known: r => r.b,
        at: (A, r) => argBy(A.m.line, r.a, r.b, lt),
        value: (A, r) => {
          const i = argBy(A.m.line, r.a, r.b, lt), s = A.P.sh[i], a = A.P.an[i], h = A.P.hip[i];
          const y = s.y + (a.y - s.y) * ((h.x - s.x) / ((a.x - s.x) || 1));
          return (180 - A.m.line[i]) * (h.y > y ? 1 : -1); // positive means the hips sag
        },
        score: v => ramp(Math.abs(v), 35, 15),
        text: v => (Math.abs(v) <= 15 ? 'Yes' : `${v > 0 ? 'Hips sag' : 'Hips high'} ${deg(Math.abs(v))}`),
        fix: v => (v > 0 ? {
          title: 'Lift your hips', sub: `Hips sag ${deg(v)}`, say: 'Lift your hips',
          why: `Your hips dropped and bent your body ${deg(v)}. Tighten your stomach and glutes to stay straight.`,
        } : {
          title: 'Lower your hips', sub: `Hips too high by ${deg(-v)}`, say: 'Lower your hips',
          why: `Your hips were too high, a bend of ${deg(-v)}. Bring them in line with your shoulders and feet.`,
        }),
      },
      reach('lock', 'Full push, elbow 155°+', 15, 'elbow', 135, 155, restEnd('elbow'), ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Push all the way up', sub: `Elbow ${deg(v)}, aim for 155°`, say: 'Push all the way up',
        why: `Your arms stopped at ${deg(v)}. Straighten them at the top.`,
      }), { end: true }),
      {
        id: 'hands', name: 'Hands under shoulders', pts: 15, needs: ['sh', 'wr'], show: ARM, at: (A, r) => r.l, known: r => r.a,
        value: (A, r) => Math.abs(A.P.wr[r.l].x - A.P.sh[r.l].x) * A.cm, score: v => ramp(v, 28, 14), text: v => `${cms(v)} off`,
        fix: v => ({
          title: 'Hands under shoulders', sub: `They are ${cms(v)} off`, say: 'Hands under your shoulders',
          why: `Your hands were ${cms(v)} away from your shoulders. Place them directly underneath.`,
        }),
      },
      tempo('go', 15, ['sh'], ARM),
    ],
    warn: (A, i) => (A.m.line[i] < 148 && A.seen('an', i) ? { say: 'Keep your body straight', joints: ['sh-hip', 'hip-kn'] } : null),
  },
  {
    id: 'curl', name: 'Bicep curl', view: 'side', phases: ['Bottom', 'Curl', 'Squeeze', 'Lower'],
    minMove: 45, mover: 'wr', graph: 'Elbow bend', speed: 'Hand speed', move: 'Elbow bent', unit: '°',
    signal: (A, i) => 180 - A.m.elbow[i], main: [...ARM, 'sh-hip'],
    labels: [['el', 'Elbow', 'elbow'], ['sh', 'Upper arm', 'arm'], ['lean', 'Lean', 'lean']], valid: feetStill,
    tip: 'Turn sideways with the working arm nearest the camera.',
    checks: [
      reach('top', 'Full curl, elbow 60° or less', 20, 'elbow', 90, 60, (A, r) => r.i, ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Curl higher', sub: `Elbow ${deg(v)}, aim for 60°`, say: 'Curl higher',
        why: `Your elbow only closed to ${deg(v)}. Bring the weight up towards your shoulder.`,
      })),
      reach('stretch', 'Full stretch, elbow 150°+', 20, 'elbow', 125, 150, restStart('elbow'), ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Straighten your arm', sub: `Elbow ${deg(v)}, aim for 150°`, say: 'Straighten your arm at the bottom',
        why: `You started with your elbow at ${deg(v)}. Lower the weight until your arm is nearly straight.`,
      }), { known: r => r.a }),
      {
        id: 'pin', name: 'Elbow stays still', pts: 20, needs: ['sh', 'el', 'hip'], show: ['sh-el'], known: r => r.b,
        at: (A, r) => argBy(A.m.arm, r.a, r.b, gt), value: (A, r) => spread(A.m.arm, r.a, r.b),
        score: v => ramp(v, 40, 18), text: v => `${deg(v)} drift`,
        fix: v => ({
          title: 'Pin your elbow', sub: `It drifts ${deg(v)}`, say: 'Keep your elbow still',
          why: `Your upper arm moved ${deg(v)}. Keep your elbow beside your ribs so your biceps do the work.`,
        }),
      },
      {
        id: 'swing', name: 'No body swing', pts: 20, needs: ['sh', 'hip'], show: TORSO, known: r => r.b,
        at: (A, r) => argBy(A.m.lean, r.a, r.b, lt), value: (A, r) => spread(A.m.lean, r.a, r.b),
        score: v => ramp(v, 20, 8), text: v => `${deg(v)} swing`,
        fix: v => ({
          title: "Don't swing", sub: `Body swings ${deg(v)}`, say: "Don't swing your body",
          why: `Your body swung ${deg(v)} to help the weight up. Stand still, or use a lighter weight.`,
        }),
      },
      tempo('back', 15, ['el', 'wr'], ARM),
      pause('Squeeze', 0.2, 5, ['el', 'wr'], ARM, 'at the top'),
    ],
    warn: (A, i) => (A.m.lean[i] < -18 ? { say: "Don't lean back", joints: TORSO } : null),
  },
  {
    id: 'row', name: 'Row', view: 'side', phases: ['Stretch', 'Pull', 'Squeeze', 'Lower'],
    minMove: 35, mover: 'wr', graph: 'Elbow bend', speed: 'Hand speed', move: 'Elbow bent', unit: '°',
    signal: (A, i) => 180 - A.m.elbow[i], main: [...ARM, 'sh-hip'],
    labels: [['el', 'Elbow', 'elbow'], ['lean', 'Lean', 'lean']],
    tip: 'For bent-over rows. Turn sideways with the working arm nearest the camera.',
    checks: [
      reach('top', 'Full pull, elbow 95° or less', 25, 'elbow', 125, 95, (A, r) => r.i, ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Pull higher', sub: `Elbow ${deg(v)}, aim for 95°`, say: 'Pull higher',
        why: `Your elbow only bent to ${deg(v)}. Pull the weight to your waist.`,
      })),
      reach('stretch', 'Full stretch, elbow 150°+', 20, 'elbow', 125, 150, restStart('elbow'), ['sh', 'el', 'wr'], ARM, v => ({
        title: 'Stretch at the bottom', sub: `Elbow ${deg(v)}, aim for 150°`, say: 'Stretch at the bottom',
        why: `You started with your elbow at ${deg(v)}. Let your arm hang nearly straight before you pull.`,
      }), { known: r => r.a }),
      {
        id: 'steady', name: 'Torso stays still', pts: 25, needs: ['sh', 'hip'], show: TORSO, known: r => r.b,
        at: (A, r) => argBy(A.m.lean, r.a, r.b, lt), value: (A, r) => spread(A.m.lean, r.a, r.b),
        score: v => ramp(v, 28, 11), text: v => `Moves ${deg(v)}`,
        fix: v => ({
          title: 'Keep your torso still', sub: `It moves ${deg(v)}`, say: 'Keep your torso still',
          why: `Your chest rose and fell ${deg(v)}. Hold it still so your back does the pulling.`,
        }),
      },
      {
        id: 'hinge', name: 'Bent over 35° or more', pts: 10, needs: ['sh', 'hip'], show: TORSO, at: (A, r) => r.a, known: r => r.a,
        value: (A, r) => A.m.lean[r.a], score: v => ramp(v, 15, 35), text: deg,
        fix: v => ({
          title: 'Bend over more', sub: `Lean ${deg(v)}, aim for 35°`, say: 'Bend over more',
          why: `You leaned only ${deg(v)}. Push your hips back so your chest faces the floor more.`,
        }),
      },
      tempo('back', 10, ['el', 'wr'], ARM),
      pause('Squeeze', 0.2, 10, ['el', 'wr'], ARM, 'at the top'),
    ],
  },
];
export const byId = id => EXERCISES.find(e => e.id === id);
