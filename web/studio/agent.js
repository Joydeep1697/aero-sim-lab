/* VEDA autonomous design agent.
 *
 * Given a goal ("a 150-seat airliner for 6,000 km that copes with monsoon storms"),
 * the agent runs a closed engineering loop by itself:
 *
 *   1. UNDERSTAND  turn the goal into requirements (payload, range, Mach, weather,
 *                  runway, priorities); an LLM can supply them, a parser is the fallback
 *   2. CONCEPT     pick the closest aircraft class and starting point
 *   3. EVALUATE    run every analysis: sizing, aerodynamics, stability, structure,
 *                  cabin, fuel, landing gear, heating, and each required weather case
 *   4. DIAGNOSE    rank what fails, most fundamental first (the design must close
 *                  before stability or tanks are worth fixing)
 *   5. ACT         try engineering fixes for the top failure, each a small, explainable
 *                  change; keep a fix only if it reduces the failure penalty, else roll
 *                  it back and try the next idea
 *   6. REPEAT      until nothing fails or the budget runs out; then optimise the wing
 *                  for the stated priority while keeping every check passing
 *   7. REPORT      decisions, evidence and what still needs a specialist
 *
 * Pure module: no DOM. app.js animates the steps; tests run it in Node.
 */
(function (root) {
'use strict';
const A = root.AeroCore || (typeof require !== 'undefined' ? require('./core.js') : null);

const clamp = (path, v) => { const L = A.LIMITS[path]; return L ? Math.min(L[1], Math.max(L[0], v)) : v; };
const mul = (d, path, k) => ({ path, value: clamp(path, +(A.get(d, path) * k).toFixed(4)) });
const add = (d, path, k) => ({ path, value: clamp(path, +(A.get(d, path) + k).toFixed(4)) });
const setv = (path, value) => ({ path, value });

/* ---------------- 1. understand: goal text -> requirements ---------------- */
const WX_WORDS = [
  [/monsoon|storm|heavy rain|thunder/, 'monsoon'], [/hot (and|&) high|high[- ]altitude airport|leh|la paz|himalaya|desert heat/, 'hothigh'],
  [/ic(e|ing)|winter|snow|cold/, 'icing'], [/jet ?stream|headwind|strong wind/, 'jetstream'],
];
function parseGoal(text) {
  const s = ' ' + String(text).toLowerCase().replace(/,/g, '') + ' ';
  const num = re => { const m = s.match(re); return m ? +m[1] : null; };
  const req = { text: String(text), weather: [], priority: 'fuel' };
  req.pax = num(/(\d+)\s*(?:-?\s*)(?:seat|seater|passenger|pax|people)/);
  let r = num(/(\d+(?:\.\d+)?)\s*(?:km|kilomet)/); const nm = num(/(\d+(?:\.\d+)?)\s*(?:nm|nautical)/), mi = num(/(\d+(?:\.\d+)?)\s*(?:mi\b|miles)/);
  req.range_km = r || (nm ? nm * 1.852 : mi ? mi * 1.609 : null);
  req.mach = num(/mach\s*(\d+(?:\.\d+)?)/);
  if (!req.mach && /hypersonic/.test(s)) req.mach = 6;
  if (!req.mach && /supersonic/.test(s)) req.mach = 1.8;
  req.runway_m = num(/(\d{3,4})\s*m(?:etre|eter)?s?\s*(?:long\s*)?runway/) || num(/runway\s*(?:of\s*)?(\d{3,4})\s*m/);
  for (const [re, k] of WX_WORDS) if (re.test(s)) req.weather.push(k);
  if (/every weather|all weather|any weather|all conditions/.test(s)) req.weather = ['monsoon', 'hothigh', 'icing', 'jetstream'];
  if (/light(est)?\b|low weight|mtow/.test(s)) req.priority = 'mtow';
  if (/efficien|glide|l\/d/.test(s)) req.priority = 'ld';
  if (/cheap|fuel|green|emission|economical/.test(s)) req.priority = 'fuel';
  if (/hydrogen|lh2/.test(s)) req.fuel = 'h2';
  if (/carbon|composite/.test(s)) req.composite = true;
  if (/blended|flying wing|bwb/.test(s)) req.cls = 'bwb';
  else if (/fighter|combat/.test(s)) req.cls = 'fighter';
  else if (/business jet|bizjet|private jet|executive/.test(s)) req.cls = 'bizjet';
  else if (/turboprop|propeller|regional prop/.test(s)) req.cls = 'turboprop';
  else if (/trainer|light aircraft|cessna|small plane|2-seat|4-seat/.test(s)) req.cls = 'light';
  else if (/hypersonic|scramjet|ramjet/.test(s)) req.cls = 'hypersonic';
  else if (/widebody|long[- ]haul|twin[- ]aisle/.test(s)) req.cls = 'widebody';
  return req;
}

/* ---------------- 2. concept: requirements -> starting design ---------------- */
function concept(req) {
  let k = req.cls === 'widebody' ? 'widebody' : req.cls;
  const pax = req.pax, R = req.range_km, M = req.mach;
  if (!k) {
    if (M && M >= 3.5) k = 'hypersonic';
    else if (M && M > 1.2) k = (pax || 1) <= 2 ? 'fighter' : 'bizjet';
    else if ((pax || 0) >= 250 || (R || 0) > 9000) k = 'widebody';
    else if ((pax || 0) <= 4 && (R || 0) <= 1500 && (!M || M < 0.35)) k = 'light';
    else if ((pax || 0) <= 19 && (pax || 0) > 0) k = 'bizjet';
    else if ((pax || 0) <= 90 && (R || 0) <= 2000 && (!M || M <= 0.65)) k = 'turboprop';
    else k = 'narrowbody';
  }
  const presetKey = { widebody: 'widebody', bwb: 'bwb', bizjet: 'bizjet', fighter: 'fighter', turboprop: 'turboprop', light: 'light', hypersonic: 'hypersonic', narrowbody: 'narrowbody', transport: 'narrowbody' }[k] || 'narrowbody';
  const d = A.ensureInt(A.clone(A.PRESETS[presetKey]));
  const why = [];
  if (pax) { d.pax = pax; why.push(`${pax} seats`); }
  if (R) { d.range_km = Math.round(R); why.push(`${Math.round(R).toLocaleString()} km`); }
  if (M) { d.mach = M; why.push(`Mach ${M}`); }
  if (req.composite) d.composite = true;
  if (req.fuel) d.int.fuel = req.fuel;
  // engine family that can actually fly the requested Mach
  if (M) d.eng.type = pickEngine(d, M);
  if (['ramjet', 'scramjet', 'ramscram', 'tbcc'].includes(d.eng.type)) d.eng.mount = 'belly';
  else if (d.eng.mount === 'belly') d.eng.mount = d.eng.type === 'internal' ? 'internal' : 'wing';
  // fuselage length roughly with seats for tube aircraft
  if (pax && d.fus.on && d.cls !== 'bwb' && d.cls !== 'fighter' && d.cls !== 'hypersonic') {
    const base = A.PRESETS[presetKey];
    if (base.pax) {
      d.fus.L = clamp('fus.L', +(base.fus.L * Math.pow(pax / base.pax, 0.6)).toFixed(1));
      const kL = d.fus.L / base.fus.L;                         // wing and tails move with the fuselage
      d.wing.x_le = +(base.wing.x_le * kL).toFixed(2);
      if (d.ht.on) d.ht.x_le = +(base.ht.x_le * kL).toFixed(2);
      d.vt.x_le = +(base.vt.x_le * kL).toFixed(2);
    }
  }
  // size the wing for the new weight: keep the class's proven wing loading
  const ws0 = (() => { const p = A.ensureInt(A.clone(A.PRESETS[presetKey])), r = A.analyse(p); return r.W0 / r.S; })();
  for (let i = 0; i < 3 && !['fighter', 'hypersonic'].includes(d.cls); i++) {
    const r = A.analyse(d), f = Math.min(1.8, Math.max(0.55, (r.W0 / ws0) / r.S));
    if (Math.abs(f - 1) < 0.03) break;
    const k = Math.sqrt(f), lim = A.CLASS[d.cls].span;
    d.wing.span = clamp('wing.span', Math.min(d.wing.span * k, lim || 1e9));
    for (const c of ['cr', 'ck', 'ct']) d.wing[c] = clamp('wing.' + c, d.wing[c] * k);
    if (i === 0) why.push(`wing ${f > 1 ? 'enlarged' : 'reduced'} to keep the class wing loading`);
  }
  d.name = 'VEDA concept';
  return { design: d, presetKey, why: `Started from the ${A.PRESETS[presetKey].name} and set ${why.join(', ') || 'its defaults'}.` };
}
function pickEngine(d, M) {
  const C = A.CLASS[d.cls];
  if (!C.jet) return d.eng.type;
  if (M <= 0.92) return d.cls === 'fighter' ? 'internal' : 'turbofan';
  if (M <= 2.5) return 'internal';
  if (M <= 10) return 'tbcc';
  return 'scramjet';
}

/* ---------------- 3. evaluate ---------------- */
function evaluate(d, req) {
  const R = A.analyse(d), I = A.internals(d, R);
  const checks = R.checks.map(c => ({ ...c, src: 'design' })).concat(I.checks.map(c => ({ ...c, src: c.sys || 'inside' })));
  const wx = [];
  for (const k of req.weather || []) {
    const W0 = A.clone(A.WEATHER[k]); if (req.runway_m) W0.rwy = req.runway_m;
    const W = A.weather(d, R, I, W0); wx.push({ key: k, name: W0.name, W });
    for (const c of W.res) {
      let cc = { ...c, src: 'weather:' + k, wxName: W0.name };
      if (/Range with this wind/.test(c.label) && req.range_km) { const need = req.range_km; cc.state = W.rangeW >= need * 0.98 ? 'ok' : W.rangeW >= need * 0.9 ? 'warn' : 'fail'; cc.val = `${Math.round(W.rangeW).toLocaleString()} km of ${Math.round(need).toLocaleString()} km`; }
      checks.push(cc);
    }
  }
  if (req.runway_m && R.selfTO !== false) checks.push({ state: R.tofl <= req.runway_m ? 'ok' : R.tofl <= req.runway_m * 1.08 ? 'warn' : 'fail', label: `Take-off within the ${req.runway_m} m runway you asked for`, val: `${Math.round(R.tofl)} m`, src: 'requirement' });
  if (req.range_km && !R.feasible) { /* already a failing 'design closes' check */ }
  const fails = checks.filter(c => c.state === 'fail' && !INFO.some(re => re.test(c.label)));
  const warns = checks.filter(c => c.state === 'warn' && !INFO.some(re => re.test(c.label)));
  const notes = checks.filter(c => c.state !== 'ok' && INFO.some(re => re.test(c.label)));
  const penalty = fails.length * 10 + warns.length * 2 + (R.feasible ? 0 : 50);
  return { R, I, wx, checks, fails, warns, notes, penalty };
}
// requirements the geometry cannot fix: systems items for the report
const INFO = [/Ice protection needed/, /Lightning strike protection/];

/* ---------------- 4/5. diagnose + act: fix catalogue ---------------- */
const MAT_UP = { al2024: 'al7075', al7075: 'alli', alli: 'cfrp', cfrp: 'ti', ti: 'inconel', inconel: 'cmc', cmc: 'cmc' };
const HEAT_UP = { al2024: 'ti', al7075: 'ti', alli: 'ti', cfrp: 'ti', ti: 'inconel', inconel: 'cmc', cmc: 'cmc' };
const STIFF_UP = { cfrp: 'alli', al2024: 'alli', al7075: 'alli', alli: 'ti', ti: 'inconel', inconel: 'inconel', cmc: 'ti' };
const scaleChord = (d, k) => [mul(d, 'wing.cr', k), mul(d, 'wing.ck', k), mul(d, 'wing.ct', k)];
const sweep = (d, k) => [add(d, 'wing.sweep_in', k), add(d, 'wing.sweep_out', k)];

// Each rule: which failing check it addresses, its priority (lower = more fundamental) and
// candidate fixes in the order an engineer would try them.
const RULES = [
  { re: /Mission range not reachable|Design closes/, pr: 0, fixes: (d, ev, req) => [
    !d.composite && { why: 'switch to composite structure to cut empty weight', ch: [setv('composite', true)] },
    { why: 'stretch the span for less induced drag', ch: [mul(d, 'wing.span', 1.08)] },
    d.eng.type === 'turbofan' && { why: 'raise the bypass ratio for lower fuel burn', ch: [add(d, 'int.bpr', 2)] },
    { why: 'add wing area to carry the fuel', ch: scaleChord(d, 1.08) },
    !req.mach && d.mach < 1 && { why: 'cruise slightly slower to improve range', ch: [add(d, 'mach', -0.03)] },
    d.mach >= 1 && { why: 'cruise higher to reduce drag', ch: [add(d, 'alt', 2000)] },
  ] },
  { re: /works at Mach/, pr: 1, fixes: d => [{ why: `fit an engine family that can run at Mach ${d.mach}`, ch: [setv('eng.type', pickEngine(d, d.mach))].concat(['ramjet', 'scramjet', 'ramscram', 'tbcc'].includes(pickEngine(d, d.mach)) ? [setv('eng.mount', 'belly')] : []) }] },
  { re: /gives no thrust standing still/, pr: 1, fixes: d => [{ why: 'use a combined-cycle engine with a turbine stage for runway take-off', ch: [setv('eng.type', 'tbcc'), setv('eng.mount', 'belly')] }, { why: 'add a rocket booster / carrier drop', ch: [setv('eng.boost', true)] }] },
  { re: /Leading edges survive/, pr: 2, fixes: d => [{ why: 'upgrade the wing to a hotter-rated material', ch: [setv('int.mat_wing', HEAT_UP[d.int.mat_wing] || 'ti')] }, { why: 'fly higher to cut heating', ch: [add(d, 'alt', 3000)] }] },
  { re: /Fuselage skin survives/, pr: 2, fixes: d => [{ why: 'upgrade the fuselage skin to a hotter-rated material', ch: [setv('int.mat_fus', HEAT_UP[d.int.mat_fus] || 'ti')] }, { why: 'fly higher to cut heating', ch: [add(d, 'alt', 3000)] }] },
  { re: /air-breathing corridor/, pr: 2, fixes: (d, ev) => [{ why: ev.R.q > 95e3 ? 'climb: dynamic pressure is too high' : 'descend: dynamic pressure too low for combustion', ch: [add(d, 'alt', ev.R.q > 95e3 ? 2500 : -2500)] }] },
  { re: /Enough thrust/, dir: 1, pr: 3, fixes: d => [{ why: 'install more thrust', ch: [mul(d, 'tw', 1.12)] }, { why: 'cruise lower where engines give more thrust', ch: [add(d, 'alt', -1000)] }] },
  { re: /drag-divergence/, pr: 3, fixes: d => [{ why: 'add sweep to delay shock formation', ch: sweep(d, 3) }, { why: 'thin the wing section', ch: [add(d, 'wing.tc', -0.01)] }] },
  { re: /Küchemann/, pr: 4, fixes: d => [{ why: 'more sweep and a thinner wing to cut wave drag', ch: sweep(d, 3).concat([add(d, 'wing.tc', -0.004)]) }, { why: 'adjust cruise altitude toward best lift coefficient', ch: [add(d, 'alt', 2000)] }] },
  { re: /^Span ≤/, pr: 4, fixes: d => [{ why: 'shorten the span to the airport gate limit and add chord to keep area', ch: [mul(d, 'wing.span', 0.95)].concat(scaleChord(d, 1.05)) }] },
  { re: /Static margin/, dir: 0, pr: 5, fixes: (d, ev) => { const C = A.CLASS[d.cls], low = ev.R.SM < C.sm[0], L = d.fus.on ? d.fus.L : d.wing.cr;
    return d.cls === 'bwb' ? [{ why: low ? 'more sweep moves the neutral point aft' : 'less sweep moves the neutral point forward', ch: sweep(d, low ? 2 : -2) }]
      : [{ why: low ? 'move the wing aft for more stability' : 'move the wing forward: too stable costs trim drag', ch: [add(d, 'wing.x_le', Math.max(-0.12 * L, Math.min(0.12 * L, -(ev.R.SM - 0.5 * (C.sm[0] + C.sm[1])) * ev.R.cbar * 0.8)))] },
         { why: low ? 'move the wing aft a little for more stability' : 'move the wing forward a little', ch: [add(d, 'wing.x_le', (low ? 1 : -1) * 0.02 * L)] },
         d.ht.on && { why: low ? 'enlarge the horizontal tail' : 'shrink the horizontal tail', ch: [mul(d, 'ht.span', low ? 1.08 : 0.94)] }]; } },
  { re: /Horizontal tail volume/, dir: 0, pr: 5, fixes: (d, ev) => [{ why: 'resize the horizontal tail', ch: [mul(d, 'ht.span', ev.R.VH < 0.45 ? 1.1 : 0.92)] }] },
  { re: /Vertical tail volume|Crosswind within fin/, dir: -1, pr: 5, fixes: d => [{ why: 'taller fin for directional control', ch: [mul(d, 'vt.height', 1.1)] }] },
  { re: /Take-off field|Take-off on a|Take-off within/, dir: -1, pr: 6, fixes: d => [{ why: 'more powerful engines for a shorter take-off run', ch: [mul(d, 'tw', 1.1)] }, { why: 'better high-lift flaps', ch: [add(d, 'clmax', 0.15)] }, { why: 'more wing area', ch: scaleChord(d, 1.06) }] },
  { re: /Approach speed|Landing on a/, dir: -1, pr: 6, fixes: d => [{ why: 'better high-lift flaps for a slower approach', ch: [add(d, 'clmax', 0.15)] }, { why: 'more wing area for a slower approach', ch: scaleChord(d, 1.06) }] },
  { re: /Gust load/, dir: -1, pr: 6, fixes: d => [{ why: 'raise wing loading: a smaller wing rides gusts better', ch: [mul(d, 'wing.span', 0.95)].concat(scaleChord(d, 0.92)) },{ why: 'raise wing loading: a smaller wing rides gusts better', ch: scaleChord(d, 0.95) }, { why: 'more sweep lowers the lift slope and the gust response', ch: sweep(d, 3) }] },
  { re: /Range with this wind/, dir: 1, pr: 7, grow: true, fixes: (d, ev, req) => { const w = ev.wx.map(x => x.W.rangeW).filter(Boolean), worst = Math.min(...w), need = req.range_km || d.range_km;
    return [{ why: 'size the fuel for extra range so the headwind case still arrives', ch: [mul(d, 'range_km', Math.min(1.6, Math.max(1.05, need / worst * 1.03)))] }]; } },
  { re: /Wing box deep|Root skin thickness/, dir: -1, pr: 7, fixes: d => [{ why: 'thicker wing section gives a deeper, lighter wing box', ch: [add(d, 'wing.tc', 0.01)] }, { why: 'stronger wing material', ch: [setv('int.mat_wing', MAT_UP[d.int.mat_wing] || 'alli')] }, { why: 'longer root chord for a deeper box', ch: scaleChord(d, 1.05) }] },
  { re: /tip deflection/, dir: -1, pr: 7, fixes: d => [{ why: 'thicker wing section for stiffness', ch: [add(d, 'wing.tc', 0.01)] }, { why: 'stiffer wing material', ch: [setv('int.mat_wing', STIFF_UP[d.int.mat_wing] || 'ti')] }] },
  { re: /hoop stress/, pr: 7, fixes: d => [{ why: 'stronger fuselage skin material', ch: [setv('int.mat_fus', MAT_UP[d.int.mat_fus] || 'alli')] }] },
  { re: /Cabin length fits|passengers fit/, dir: -1, pr: 8, fixes: d => d.cls === 'bwb' ? [{ why: 'longer centre body for more seats', ch: scaleChord(d, 1.06) }] : [{ why: 'stretch the fuselage to fit every seat', ch: [mul(d, 'fus.L', 1.06)] }, { why: 'tighter seat pitch', ch: [add(d, 'int.seat_pitch', -0.03)] }] },
  { re: /cargo holds/, pr: 8, fixes: d => [{ why: 'widen the fuselage for more hold volume', ch: [mul(d, 'fus.D', 1.04)] }, { why: 'stretch the fuselage', ch: [mul(d, 'fus.L', 1.04)] }] },
  { re: /Tanks hold/, dir: 1, pr: 8, fixes: d => [d.int.tank_span < 0.95 && { why: 'extend the wing tanks outboard', ch: [add(d, 'int.tank_span', 0.05)] }, !d.int.centre_tank && { why: 'use the centre-wing tank', ch: [setv('int.centre_tank', true)] }, { why: 'add an auxiliary tank', ch: [add(d, 'int.aux_tank', 4)] }, { why: 'thicker wing holds more fuel', ch: [add(d, 'wing.tc', 0.01)] }] },
  { re: /Nose-wheel load/, pr: 9, fixes: (d, ev) => [{ why: 're-position the main gear to balance the nose-wheel load', ch: [add(d, 'int.tipback', ev.I.gear && ev.I.gear.noseShare < 0.06 ? 1 : -1)] }] },
  { re: /Tail-strike|ground clearance/, dir: 1, pr: 9, fixes: d => [{ why: 'longer landing-gear legs', ch: [add(d, 'int.gear_h', 0.2)] }] },
];

function applyCh(d, ch) {
  const t = A.clone(d);
  for (const { path, value } of ch) A.set(t, path, value);
  if (['ramjet', 'scramjet', 'ramscram', 'tbcc'].includes(t.eng.type)) t.eng.mount = 'belly';
  else if (t.eng.mount === 'belly') t.eng.mount = t.eng.type === 'internal' ? 'internal' : 'wing';
  return A.ensureInt(t);
}

const firstNum = v => { const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? +m[0] : 0; };
function nextFailure(ev, stuck) {
  const rank = list => list.map(c => ({ c, rule: RULES.find(r => r.re.test(c.label)) })).filter(x => x.rule && !stuck.has(x.c.label)).sort((a, b) => a.rule.pr - b.rule.pr);
  return rank(ev.fails)[0] || rank(ev.warns)[0] || null;
}

/* ---------------- 6. the loop (generator: yields every step for the UI) ---------------- */
function* run(req, opt = {}) {
  const maxIter = opt.maxIter || 40;
  const c = concept(req);
  let d = c.design, ev = evaluate(d, req);
  yield { kind: 'concept', text: c.why, design: d, ev };
  const stuck = new Set(), history = [], fixedCount = {};
  let iter = 0;
  while (iter < maxIter) {
    const target = nextFailure(ev, stuck);
    if (!target) break;
    const cand = target.rule.fixes(d, ev, req).filter(Boolean);
    let accepted = null;
    for (const f of cand) {
      iter++;
      const t = applyCh(d, f.ch), e2 = evaluate(t, req);
      const after = e2.checks.find(x => x.label === target.c.label);
      const moved = target.rule.dir && after && after.state === target.c.state ? target.rule.dir * (firstNum(after.val) - firstNum(target.c.val)) / Math.max(Math.abs(firstNum(target.c.val)), 1e-6) : 0;
      const traded = target.rule.grow && after && after.state === 'ok' && e2.penalty <= ev.penalty + 10;   // fixes the target, may expose one fixable follow-on (e.g. tank volume)
      const better = traded || e2.penalty < ev.penalty || (e2.penalty === ev.penalty && (target.rule.grow || e2.R.W0 <= ev.R.W0 * 1.05) && (!after || after.state !== target.c.state || moved > 0.004));
      yield { kind: 'try', text: f.why, check: target.c, accepted: better, before: ev.penalty, after: e2.penalty, design: better ? t : d, ev: better ? e2 : ev };
      if (better) {
        const last = history[history.length - 1];
        if (last && last.label === target.c.label && last.fix === f.why) { last.times = (last.times || 1) + 1; last.w0 = e2.R.W0; last.problem = `${target.c.label} (${target.c.val})`; }
        else history.push({ label: target.c.label, problem: `${target.c.label} (${target.c.val})`, fix: f.why, w0: e2.R.W0 });
        d = t; ev = e2; accepted = f;
        fixedCount[target.c.label] = (fixedCount[target.c.label] || 0) + 1;
        // a check that only creeps toward its limit after 4 accepted steps is left for the engineer
        if (fixedCount[target.c.label] >= 4 && ev.checks.some(x => x.label === target.c.label && x.state !== 'ok')) stuck.add(target.c.label);
        break;
      }
      if (iter >= maxIter) break;
    }
    if (!accepted) { stuck.add(target.c.label); yield { kind: 'stuck', text: `No geometry change fixed “${target.c.label}”; flagging it for the report.`, check: target.c, design: d, ev }; }
  }
  // optimise the wing for the stated priority, keep it only if nothing new fails
  if (!ev.fails.length && ev.R.feasible) {
    const o = A.optimise(d, req.priority || 'fuel', 120), d2 = A.ensureInt(o.design), e2 = evaluate(d2, req);
    const keep = e2.penalty <= ev.penalty;
    yield { kind: 'optimise', text: `Optimised the wing for ${({ fuel: 'minimum fuel', mtow: 'minimum take-off weight', ld: 'best lift-to-drag' })[req.priority || 'fuel']}`, accepted: keep, before: ev, after: e2, design: keep ? d2 : d, ev: keep ? e2 : ev };
    if (keep) { history.push({ problem: 'priority: ' + (req.priority || 'fuel'), fix: 'wing optimisation (span, chord, sweep, thickness, position)', w0: e2.R.W0 }); d = d2; ev = e2; }
  }
  d.name = 'VEDA design';
  yield { kind: 'done', design: d, ev, history, stuck: [...stuck], req, iterations: iter, presetKey: c.presetKey };
}

function report(fin) {
  const { design: d, ev, history, req } = fin, R = ev.R, I = ev.I, C = A.CLASS[d.cls];
  const t1 = w => (w / 1000).toFixed(1) + ' t';
  const L = [];
  L.push(`# VEDA design report: ${C.label}`, '');
  L.push(`**Goal:** ${req.text}`, '');
  L.push(`**Verdict:** ${ev.fails.length ? `${ev.fails.length} requirement(s) still fail and need a specialist decision.` : ev.warns.length ? `meets every requirement; ${ev.warns.length} item(s) are close to their limits.` : 'meets every requirement checked.'}`, '');
  L.push('## Requirements understood', '', `| Item | Value |`, `| --- | --- |`,
    `| Seats | ${d.pax} |`, `| Design range | ${(req.range_km || d.range_km).toLocaleString()} km |`, `| Cruise | Mach ${(+d.mach).toFixed(2)} at ${Math.round(d.alt).toLocaleString()} m |`,
    `| Weather cases | ${(req.weather || []).map(k => A.WEATHER[k].name).join(', ') || 'standard day'} |`, `| Runway | ${req.runway_m ? req.runway_m + ' m' : 'class standard'} |`, `| Priority | ${req.priority} |`, '');
  L.push('## Final design', '', '| Quantity | Value |', '| --- | --- |',
    `| Take-off weight | ${t1(R.W0)} |`, `| Empty weight | ${t1(R.We)} |`, `| Mission fuel | ${t1(R.Wf)} |`, `| Wing span / area / aspect ratio | ${R.b.toFixed(1)} m / ${R.S.toFixed(0)} m² / ${R.AR.toFixed(1)} |`,
    `| Sweep / thickness | ${(+d.wing.sweep_out).toFixed(1)}° / ${(d.wing.tc * 100).toFixed(1)} % |`, `| Cruise L/D | ${R.LD.toFixed(1)} |`, `| Static margin | ${(R.SM * 100).toFixed(1)} % MAC |`,
    `| Take-off field / approach speed | ${isFinite(R.tofl) ? Math.round(R.tofl) + ' m' : 'air launch'} / ${R.Vapp.toFixed(0)} m/s |`,
    `| Engines | ${d.eng.n} × ${(A.ENGINES[d.eng.type] || {}).label || d.eng.type}, T/W ${d.tw} |`, `| Wing / fuselage material | ${A.MATERIALS[d.int.mat_wing].label} / ${A.MATERIALS[d.int.mat_fus].label} |`,
    `| Fuel capacity | ${t1(I.fuel.cap)} (${I.fuel.kind}) |`, '');
  L.push('## Decisions VEDA made', '');
  if (history.length) history.forEach((h, i) => L.push(`${i + 1}. **${h.problem}** → ${h.fix}${h.times > 1 ? ` (×${h.times})` : ''} (take-off weight ${t1(h.w0)})`));
  else L.push('The starting concept already met every requirement.');
  L.push('');
  if (ev.wx.length) { L.push('## Weather stress tests', '', '| Case | Gust load | Take-off | Landing | Result |', '| --- | --- | --- | --- | --- |');
    ev.wx.forEach(w => L.push(`| ${w.name} | ${w.W.nGust.toFixed(2)} g | ${R.selfTO === false ? 'air launch' : Math.round(w.W.tofl) + ' m'} | ${Math.round(w.W.lfl)} m | ${w.W.res.filter(c => c.state === 'fail').length ? 'fails' : w.W.res.filter(c => c.state === 'warn').length ? 'passes, with warnings' : 'passes'} |`)); L.push(''); }
  const open = ev.fails.concat(ev.warns, ev.notes);
  L.push('## Open items for a specialist', '');
  if (open.length) open.forEach(c => L.push(`- ${c.state === 'fail' ? 'FAIL' : c.state === 'warn' ? 'Close to limit' : 'Systems'}: ${c.label} (${c.val})${c.wxName ? ' in ' + c.wxName : ''}`));
  else L.push('- None from the conceptual checks. Next: preliminary design, 3D CFD and structural finite-element analysis.');
  L.push('', '*Conceptual-design accuracy is about ±10–15 %. Generated by VEDA in the Aero Design Studio.*');
  return L.join('\n');
}

const API = { parseGoal, concept, evaluate, run, report, RULES };
if (typeof module !== 'undefined') module.exports = API; else root.AeroAgent = API;
})(typeof window !== 'undefined' ? window : globalThis);
