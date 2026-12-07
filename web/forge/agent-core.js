/* VEDA autonomous design agent for the Forge labs (battery, engine/motor, vehicle, drone).

   One sentence in ("Design a battery pack for Dubai delivery scooters: 50 °C summers, 150 km a day, under $800"),
   then a closed engineering loop, step by step:

     1. PLAN      turn the sentence into a mission: lab, fixed choices, targets, objective, climate
     2. EXPLORE   search thousands of designs from every preset, keep the ones that meet every target and check
     3. STRESS    stress-test the best 5 (different families, not 5 copies of one idea) in the mission climate
     4. DIAGNOSE  explain each failure in words: what breaks and the physics behind it
     5. FIX       try rule-based engineering fixes, smallest first; keep a fix only if the design gets better
                  overall and still meets every target, otherwise roll it back and say why
     6. RETEST    run every stress test again on the fixed designs
     7. VERIFY    recompute the winner from scratch, check targets against a ±15 % model uncertainty and
                  test with 5 °C of extra heat
     8. REPORT    the design, its numbers, what was changed and why, and what still fails

   Deterministic: the same sentence and seed give the same design, so it runs offline and in node tests.
   Online, VEDA's reasoning service calls this same agent as a tool and writes the explanation.
   Every result is a concept estimate from the lab models, never "verified". Pure module: no DOM. */
(function (root) {
  'use strict';
  const F = root.Forge && root.Forge.Drone ? root.Forge : (typeof require !== 'undefined' ? require('./drone-core.js') : root.Forge);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const fmt = (x, dp = 0) => x == null || !isFinite(x) ? '—' : (+x).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const nice = (x) => fmt(x, Math.abs(x) < 10 ? 1 : 0);
  const RANK = { ok: 0, warn: 1, fail: 2 };
  const aan = (w) => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w;
  const lc1 = (x) => /^(NdFeB|LFP|NMC|NCA|LTO|IP\d)/.test(x) ? String(x) : String(x).charAt(0).toLowerCase() + String(x).slice(1);   // lower-case the first letter only, so °C, N and Dubai survive
  const UNCERTAINTY = 0.15;   // concept models are trusted to about ±15 % (the project reference-design rule)

  const STEPS = [
    { id: 'plan', name: 'Plan' }, { id: 'explore', name: 'Explore' }, { id: 'stress', name: 'Stress-test the top 5' },
    { id: 'diagnose', name: 'Diagnose' }, { id: 'fix', name: 'Fix' }, { id: 'retest', name: 'Retest' },
    { id: 'verify', name: 'Verify' }, { id: 'report', name: 'Report' },
  ];

  /* result keys in words */
  const KEY = {
    range: ['range', 'km'], rangeKm: ['range', 'km'], cost: ['cost', 'USD'], packKg: ['pack mass', 'kg'], mass: ['mass', 'kg'],
    peakKw: ['peak power', 'kW'], peakRpm: ['peak-power speed', 'rpm'], peakTq: ['peak torque', 'Nm'], t100: ['0–100 km/h', 's'], vmax: ['top speed', 'km/h'],
    enduranceMin: ['flight time', 'min'], chargeMin: ['fast charge 10–80%', 'min'], cycles: ['cycle life', 'cycles'], kwh: ['energy', 'kWh'],
    whkg: ['pack density', 'Wh/kg'], kwkg: ['power density', 'kW/kg'], eta: ['efficiency', ''], whkm: ['consumption', 'Wh/km'],
    vnom: ['voltage', 'V'], maxPayload: ['max payload', 'kg'], tw: ['thrust/weight', ''], concept: ['unproven technology', ''],
  };
  const keyName = (k) => (KEY[k] || [k])[0];
  const valText = (k, v) => { const u = (KEY[k] || [k, ''])[1]; return u === 'USD' ? '$' + fmt(v, 0) : (u === 's' || u === 'min') && Math.abs(v) < 100 ? fmt(v, 1) + ' ' + u : nice(v) + (u ? ' ' + u : ''); };   // times keep a decimal: 13.8 s is not 14 s
  const opText = (op) => op === '>=' ? '≥' : op === '<=' ? '≤' : op;
  const consText = (c) => c.key === 'concept' ? 'only technology in production today' : `${keyName(c.key)} ${opText(c.op)} ${valText(c.key, c.value)}`;
  const meets = (R, c) => { const v = R[c.key]; return v != null && isFinite(v) && (c.op === '<' ? v < c.value : c.op === '>' ? v > c.value : c.op === '<=' ? v <= c.value : v >= c.value); };

  /* ================================================================ 1. PLAN: sentence -> mission */
  const LAB_FALLBACK = {
    drone: /drone|multi-?rotor|quad-?copter|hexa-?copter|octo-?copter|\bhexa\b|\bocto\b|quad-?plane|\bvtol\b|\bfpv\b|air taxi|\bufo\b|saucer|flying dis[ck]/,
    battery: /battery|\bpack\b|\bcells?\b/, engine: /\bengine|\bmotor\b|cylinder|piston/,
    vehicle: /vehicle|\bcar\b|bike|motorcycle|scooter|truck|chassis|sedan|suv|hatch|pickup|supercar|hypercar/,
  };
  function labOf(s) {
    const A = (root.VEDA && root.VEDA.Offline && root.VEDA.Offline.LAB_ALIASES) || LAB_FALLBACK;
    for (const id of ['drone', 'battery', 'engine', 'vehicle']) if ((A[id] || LAB_FALLBACK[id]).test(s)) return id;
    return null;
  }
  const CFG_NAMES = { quad: 'quadcopter', hexa: 'hexacopter', octo: 'octocopter', vtol: 'VTOL quad-plane', saucer: 'disc VTOL (saucer)' };
  const CURRENCY = { aed: 1 / 3.67, dirham: 1 / 3.67, dirhams: 1 / 3.67, inr: 1 / 83, rupees: 1 / 83, '₹': 1 / 83 };

  /* opts: { lab (the page's guess), current (the lab's current design: fills mission choices the sentence leaves open) } */
  function parseGoal(text, opts = {}) {
    const s = ' ' + String(text).toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/[–—]/g, '-').replace(/\s+/g, ' ') + ' ';
    const lab = labOf(s) || (opts.lab && F.LABS[opts.lab] ? opts.lab : 'battery');
    const cur = opts.current && opts.lab === lab ? opts.current : {};
    const req = { text: String(text).trim(), lab, fixed: {}, constraints: [], objective: null, env: {}, notes: [], assumptions: [], keep: [] };
    const add = (key, op, value) => req.constraints.push({ key, op, value: +(+value).toFixed(3) });
    const has = (k) => req.constraints.some(c => c.key === k);
    let m;

    // climate: one shared table (Forge.CLIMATES); a stated temperature wins over the place
    Object.assign(req.env, F.climateOf(s));
    if (req.env.where && !/\d{2}\s*(?:°|º|deg|c\b)/.test(s)) req.assumptions.push(`Heat tests at ${req.env.hot} °C for ${req.env.where}. ${F.CLIMATE_SOURCE}`);
    { const e = req.env, extra = F.envText({ cold: e.cold, alt: e.alt, sand: e.sand, wind: e.wind, windName: e.windName, rain: e.rain, salt: e.salt, humid: e.humid });
      if (extra) req.assumptions.push(`${e.where || 'This place'} also has ${extra}${e.gust ? ` (gusts ${Math.round(e.gust * 3.6)} km/h)` : ''}: those stress tests are added.${e.windName === 'Shamal' ? ' ' + F.SOURCES.SHAMAL.basis : ''}`); }
    if (/sand|dust/.test(s)) req.notes.push('Sand and dust are not modelled yet: sealing (IP rating) and filters belong in the build pack.');

    // money: "under $800", "budget 3000 AED", "within ₹60,000"
    if ((m = s.match(/(?:under|below|less than|within|budget(?: of)?|max(?:imum)?(?: of)?|at most|cheaper than)\s*(\$|usd|aed|inr|₹)?\s*(\d+(?:\.\d+)?)\s*(k\b)?\s*(usd|dollars?|aed|dirhams?|inr|rupees|\$)?(?!\s*(?:kg|min|km|kw|nm|s\b|sec|mm|m\b|°|v\b|wh|ah|\d|%))/))) {
      const cur$ = (m[1] || m[4] || 'usd').replace(/s$/, ''), k = CURRENCY[cur$] || CURRENCY[cur$ + 's'] || 1;
      add('cost', '<=', +m[2] * (m[3] ? 1000 : 1) * k);
      if (k !== 1) req.assumptions.push(`Budget converted to about $${fmt(+m[2] * (m[3] ? 1000 : 1) * k, 0)}.`);
    }
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*km(?!\s*\/\s*h|ph|h\b)/))) {
      add(lab === 'drone' ? 'rangeKm' : 'range', '>=', +m[1]);
      if (/a day|per day|daily|each day|every day|shift/.test(s)) req.assumptions.push(`${m[1]} km a day on one full charge (no top-up during the shift).`);
    }
    if ((m = s.match(/(?:under|lighter than|less than|below|max(?:imum)?)\s*(\d+(?:\.\d+)?)\s*kg/))) add(lab === 'battery' ? 'packKg' : 'mass', '<=', +m[1]);
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*kw\b/)) && lab !== 'vehicle') add('peakKw', '>=', +m[1]);
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*nm\b/)) && lab === 'engine') add('peakTq', '>=', +m[1]);
    if ((m = s.match(/(\d+)\s*cycles/))) add('cycles', '>=', +m[1]);
    if (lab === 'battery' && (m = s.match(/\b(\d{2,3})\s*v\b/))) { add('vnom', '>=', +m[1] * 0.9); add('vnom', '<=', +m[1] * 1.1); }
    if (lab === 'battery' && (m = s.match(/charges? (?:in|within|under)\s*(\d+)\s*min|(\d+)\s*min(?:ute)?s? (?:fast )?charge/))) add('chargeMin', '<=', +(m[1] || m[2]));
    if (lab === 'vehicle') {
      if ((m = s.match(/0\s*-?\s*(?:to\s*)?100\D{0,12}?(\d+(?:\.\d+)?)\s*s|(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)\b\D{0,12}100/))) add('t100', '<=', +(m[1] || m[2]));
      if ((m = s.match(/top speed\D{0,10}(\d+)|(\d+)\s*km\s*\/?\s*h(?:our)?\s*top/))) add('vmax', '>=', +(m[1] || m[2]));
    }
    if (lab === 'drone' && (m = s.match(/(\d+(?:\.\d+)?)\s*(?:min|minute)/))) add('enduranceMin', '>=', +m[1]);

    // mission choices the search must not change
    if (lab === 'battery') {
      const t = s.match(/scooter|e-?bike|motor ?bike|motorcycle|\bbike\b|\bbus\b|truck|\bsuv\b|\bcar\b|sedan|hatch|hypercar|supercar/);
      req.fixed.target = t ? (/e-?bike/.test(t[0]) ? 'ebike' : t[0] === 'scooter' ? 'scooter' : /bike|motorcycle/.test(t[0]) ? 'bike' : t[0] === 'bus' ? 'bus' : t[0] === 'truck' ? 'truck' : t[0] === 'suv' ? 'suv' : 'car') : (cur.target || 'car');
      if (t && /e-?bike/.test(t[0])) req.assumptions.push('E-bike: 15 Wh/km with little pedalling and a 1 kW peak motor; pedalling uses less.');
      if (!/solid.?state|concept|future/.test(s)) add('concept', '<=', 0);
      const V = { scooter: [40, 80], bike: [48, 150], car: [300, 900], suv: [300, 900], bus: [400, 900], truck: [500, 1000] }[req.fixed.target];
      if (V && !has('vnom')) { add('vnom', '>=', V[0]); add('vnom', '<=', V[1]); req.assumptions.push(`System voltage ${V[0]}–${V[1]} V, normal for a ${optName('battery', 'target', req.fixed.target).toLowerCase()} motor controller.`); }
    }
    if (lab === 'vehicle') {
      const t = s.match(/scooter|motor ?bike|motorcycle|\bbike\b|truck|pickup|\bsuv\b|supercar|hypercar|hatch|sedan|\bcar\b/);
      req.fixed.body = t ? (t[0] === 'scooter' ? 'scooter' : /bike|motorcycle/.test(t[0]) ? 'bike' : /truck|pickup/.test(t[0]) ? 'truck' : t[0] === 'suv' ? 'suv' : /super|hyper/.test(t[0]) ? 'super' : t[0] === 'hatch' ? 'hatch' : 'sedan') : (cur.body || 'sedan');
      req.fixed.pt = /electric|\bev\b|battery/.test(s) ? 'ev' : /petrol|diesel|combustion|gasoline|\bice\b|engine/.test(s) ? 'ice' : (cur.pt || 'ev');
      if (!/concept|future|record/.test(s)) add('concept', '<=', 0);   // production-level drag and pack density unless a concept is asked for
      // no performance target given: a usable minimum for this kind of vehicle, so the cheapest answer is not a car that cannot climb a hill
      if (!has('t100') && !has('vmax')) {
        const body = req.fixed.body, floor = body === 'scooter' ? null : body === 'super' ? 4 : body === 'bike' ? 20 : body === 'truck' ? 15 : 14;
        if (floor) { add('t100', '<=', floor); req.assumptions.push(`No acceleration target given, so 0–100 km/h in ${floor} s or less (a usable ${optName('vehicle', 'body', body).toLowerCase()}).`); }
        else { add('vmax', '>=', 45); req.assumptions.push('No speed target given, so a top speed of at least 45 km/h (a usable scooter).'); }
      }
    }
    if (lab === 'engine') {
      req.fixed.type = /motor|electric/.test(s) ? 'motor' : /engine|petrol|diesel|cylinder|turbo/.test(s) ? 'ice' : (cur.type || 'motor');
      if (req.fixed.type === 'ice') {
        const fuel = /petrol|gasoline|\bgas engine/.test(s) ? 'petrol' : /diesel/.test(s) ? 'diesel' : /\be85\b|ethanol/.test(s) ? 'e85' : /\bcng\b|natural gas/.test(s) ? 'cng' : /hydrogen|\bh2\b/.test(s) ? 'h2' : null;
        if (fuel) req.fixed.fuel = fuel;
        if (/truck|lorry|\bbus\b|tractor|generator|genset|marine|boat|ship|heavy.?duty/.test(s) && !has('peakRpm')) { add('peakRpm', '<=', 5000); req.assumptions.push('Heavy-duty use: peak power below 5,000 rpm, for long life at high load.'); }
      }
    }
    if (lab === 'drone') {
      const cfg = /\bufo\b|saucer|flying dis[ck]|\bdis[ck] (?:drone|vtol|craft|aircraft)/.test(s) ? 'saucer' : /vtol|quad-?plane|fixed.?wing/.test(s) ? 'vtol' : /octo/.test(s) ? 'octo' : /hexa/.test(s) ? 'hexa' : /\bquad/.test(s) ? 'quad' : null;
      if (cfg) req.fixed.config = cfg;
      if ((m = s.match(/(?:carr(?:y|ies|ying)|payload(?: of)?|lift(?:s|ing)?|deliver(?:s|ing)?|with)\D{0,14}?(\d+(?:\.\d+)?)\s*kg/) || s.match(/(\d+(?:\.\d+)?)\s*kg\s*(?:payload|parcel|package|camera|load|cargo)/))) req.fixed.payload = Math.min(500, +m[1]);
      else if (/passenger|person|people|air taxi/.test(s)) req.fixed.payload = 100;
      else req.fixed.payload = cur.payload != null ? cur.payload : 0;
      if ((m = s.match(/(\d+(?:\.\d+)?)\s*m(?:etre|eter)?s?\s*(?:wing|span)|(?:wing ?span|span)\D{0,8}(\d+(?:\.\d+)?)\s*m\b/))) { req.fixed.span = +(m[1] || m[2]); req.keep.push('span'); if (!cfg) req.fixed.config = 'vtol'; }
      req.allowVtol = !!req.fixed.config || /far|range|km|long|map|survey/.test(s);
      if (!/solid.?state|concept|future/.test(s)) add('concept', '<=', 0);
      // the mass cap is added below, once the objective is known
    }

    // objective: what "best" means
    let obj;
    if (/cheap|lowest cost|low cost|affordable|budget option/.test(s) && !has('cost')) obj = 'cost';
    else if (/\blight(?:er|est|weight)?\b/.test(s)) obj = lab === 'battery' ? 'packKg' : 'mass';
    else if (lab === 'battery' && /long(?:est)? life|durable|lifetime|most cycles/.test(s)) obj = 'cycles';
    else if (/fastest|quickest|\bquick\b|\bfast\b/.test(s) && !/fast.?charg/.test(s)) obj = lab === 'vehicle' ? 't100' : lab === 'drone' ? 'vmax' : 'peakKw';
    else if (lab === 'battery' && /fast.?charg/.test(s) && !has('chargeMin')) obj = 'chargeMin';
    else if (lab === 'engine' && /powerful|most power/.test(s)) obj = 'peakKw';
    else if (/efficien/.test(s)) obj = lab === 'engine' ? 'eta' : lab === 'vehicle' ? 'whkm' : lab === 'drone' ? 'enduranceMin' : 'whkg';
    else if (/farthest|longest range|most range|max(?:imum)? range/.test(s)) obj = lab === 'drone' ? 'rangeKm' : 'range';
    else if (lab === 'drone' && (/longest|maxim|most/.test(s) || !req.constraints.filter(c => c.key !== 'concept').length)) obj = 'enduranceMin';
    else if (lab === 'battery' && /fleet|delivery|daily|a day|per day|commercial|taxi/.test(s)) obj = 'cycles';   // fleets pay for packs by the cycle
    else obj = 'cost';   // targets given: the cheapest design that meets them all
    if (!(obj in F.LABS[lab].objectives)) obj = Object.keys(F.LABS[lab].objectives)[0];
    req.objective = obj;
    if (lab === 'drone' && F.LABS.drone.objectives[obj] > 0 && !has('mass') && !has('cost')) {   // maximising with nothing to stop it grows giant drones
      const cap = Math.max(25, req.fixed.payload * 3); add('mass', '<=', cap);
      req.assumptions.push(`Kept under ${fmt(cap, 0)} kg take-off mass${cap === 25 ? ' (the usual small-drone limit)' : ''}; give a weight or budget to change that.`);
    }
    return req;
  }

  /* ================================================================ describing designs */
  const L = (lab) => F.LABS[lab];
  const optName = (lab, k, v) => { const p = L(lab).params.find(x => x.k === k); const o = p && p.options && p.options.find(x => x[0] == v); return o ? o[1] : String(v); };
  function describe(lab, d) {
    if (lab === 'battery') return `${optName(lab, 'chem', d.chem).replace(/ \(concept\)/, '')} ${optName(lab, 'format', d.format).replace(/ cylindrical| \/ blade/, '')} ${d.s}s${d.p}p, ${optName(lab, 'cooling', d.cooling).toLowerCase()}, ${d.chargeC}C charge`;
    if (lab === 'engine') return d.type === 'motor' ? `${optName(lab, 'mtype', d.mtype)} ${d.od}×${d.stack} mm, ${optName(lab, 'magnet', d.magnet).replace(/ \(.*\)/, '')}, ${optName(lab, 'mcool', d.mcool).toLowerCase()}`
      : `${d.cyl}-cylinder ${fmt(d.cyl * Math.PI / 4 * (d.bore / 10) ** 2 * d.stroke / 10 / 1000, 1)} L ${optName(lab, 'aspiration', d.aspiration).toLowerCase()} ${optName(lab, 'fuel', d.fuel).replace(/ \(.*\)/, '').toLowerCase()}`;
    if (lab === 'vehicle') return `${optName(lab, 'body', d.body)}, ${d.pt === 'ev' ? `${d.kwh} kWh, ${d.motorKw} kW motor` : `${d.engKw} kW engine`}, ${optName(lab, 'mat', d.mat).replace(/ ti-6al-4v| 6061-t6/i, '')} ${d.rail}×${d.wall} mm frame`;
    if (lab === 'drone') return `${CFG_NAMES[d.config]}${d.config === 'vtol' ? ` ${d.span} m wing` : ` ${d.frame} m`}, ${d.propD}×${d.propP} in props, ${d.cells}S ${fmt(d.mah, 0)} mAh ${F.Drone.CELLS[d.chem].short || d.chem}`;
    return lab;
  }
  const family = (lab, d) => lab === 'battery' ? [d.chem, d.format, d.cooling].join('|') : lab === 'engine' ? (d.type === 'motor' ? [d.mtype, d.magnet, d.mcool] : [d.cyl, d.aspiration, d.fuel]).join('|')
    : lab === 'vehicle' ? [d.mat, d.drive].join('|') : [d.config, d.chem, d.armMat].join('|');
  function changeText(lab, a, b) {
    const out = [];
    for (const p of L(lab).params) {
      if (a[p.k] === b[p.k]) continue;
      if (p.type === 'select') out.push(`${p.label.toLowerCase()} ${optName(lab, p.k, a[p.k]).toLowerCase()} → ${optName(lab, p.k, b[p.k]).toLowerCase()}`);
      else if (p.type === 'bool') out.push(`${p.label.toLowerCase()} ${b[p.k] ? 'added' : 'removed'}`);
      else out.push(`${p.label.toLowerCase()} ${fmt(a[p.k], p.step < 1 ? (p.step < 0.1 ? 2 : 1) : 0)} → ${fmt(b[p.k], p.step < 1 ? (p.step < 0.1 ? 2 : 1) : 0)}${p.unit ? ' ' + p.unit : ''}`);
    }
    return out.join(', ');
  }
  /* apply a change set through the lab's own ranges and steps; null when nothing actually changes */
  function applyChange(lab, d, ch) {
    const out = Object.assign({}, d); let changed = false;
    for (const [k, v0] of Object.entries(ch)) {
      const p = L(lab).params.find(x => x.k === k); if (!p) continue;
      let v = v0;
      if (p.type === 'range') v = +clamp(Math.round(v / p.step) * p.step, p.min, p.max).toFixed(3);
      else if (p.type === 'select' && !p.options.some(o => o[0] == v)) continue;
      if (out[k] !== v) { out[k] = v; changed = true; }
    }
    return changed ? out : null;
  }

  /* ================================================================ judging a design */
  /* the parts of a mission climate the stress tests use: heat, sand, Shamal wind and gusts */
  const missionEnv = (e) => { const o = {}; if (e) for (const k of ['hot', 'cold', 'alt', 'sand', 'wind', 'gust', 'windName', 'rain', 'salt', 'humid']) if (e[k] != null && e[k] !== false) o[k] = e[k]; return o; };
  function assess(lab, d, env, cons) {
    const R = F.evaluate(lab, d), tests = F.runTests(lab, d, R, env);
    const misses = cons.filter(c => !meets(R, c)), checkFails = R.checks.filter(c => c.status === 'fail');
    const pen = 100 * (misses.length + checkFails.length) + tests.reduce((a, t) => a + (t.status === 'fail' ? 10 : t.status === 'warn' ? 1 : 0), 0);
    return { d, R, tests, misses, checkFails, pen };
  }
  const worst = (tests) => tests.reduce((a, t) => RANK[t.status] > RANK[a] ? t.status : a, 'ok');
  const dots = (tests) => tests.map(t => t.status === 'ok' ? '●' : t.status === 'warn' ? '◐' : '✕').join('');

  /* ================================================================ 4–5. DIAGNOSE and FIX: engineering rules per lab and test
     cause(d, R, t, ctx) explains the failure; rules are tried in order, each with gentle-to-strong change sets. */
  const scale = (k, fs, round) => (d) => fs.map(f => ({ [k]: round ? Math.ceil(d[k] * f) : d[k] * f }));
  const upgrade = (k, seq) => (d) => seq.slice(seq.indexOf(d[k]) + 1).map(v => ({ [k]: v }));
  const choose = (k, seq) => (d) => seq.filter(v => v !== d[k]).map(v => ({ [k]: v }));
  const only = (cond, fn) => (d, R, t, ctx) => cond(d, R, t, ctx) ? fn(d, R, t, ctx) : [];
  const motor = (d) => d.type === 'motor', ice = (d) => d.type !== 'motor';
  const hotOf = (ctx, base) => Math.max(base, ctx.env.hot || 0);
  const FIXES = {
    battery: {
      desert: { cause: (d, R, t, ctx) => `Charging at ${fmt(Math.min(d.chargeC, R.chem.cC), 1)}C pushes about ${fmt(Math.min(d.chargeC, R.chem.cC) * R.cellAh, 1)} A through every cell. In ${hotOf(ctx, 45)} °C air, ${R.cool.name.toLowerCase()} cannot carry that heat away, and cells age fast above 60 °C.`,
        rules: [{ label: 'Better cooling', tries: upgrade('cooling', ['air', 'liquid', 'immersion']) },
          { label: 'Slower fast-charge', tries: (d) => [0.8, 0.65, 0.5, 0.35].map(f => ({ chargeC: Math.max(0.3, d.chargeC * f) })) }] },
      climb: { cause: (d, R, t, ctx) => `Full power (${fmt(R.peakKw, 0)} kW) draws about ${fmt(R.peakKw * 1000 / R.vnom / d.p, 0)} A per cell for two minutes in ${hotOf(ctx, 35)} °C air; the cell resistance turns that into heat faster than ${R.cool.name.toLowerCase()} removes it.`,
        rules: [{ label: 'Better cooling', tries: upgrade('cooling', ['air', 'liquid', 'immersion']) },
          { label: 'Lower-resistance cells', tries: choose('chem', ['lfp', 'na', 'lto']) },
          { label: 'Different cell size', tries: choose('format', ['c21700', 'c4680', 'prism', 'pouch', 'c18650']) }] },
      cold: { cause: (d, R) => `At −20 °C ${R.chem.name} keeps about ${fmt(R.chem.cold * 100, 0)}% of its energy and its resistance rises ${R.chem.coldR}×, so the pack cannot deliver the power the vehicle asks for.`,
        rules: [{ label: 'More cells in parallel', tries: scale('p', [1.2, 1.4, 1.7], true) },
          { label: 'Cold-tolerant chemistry', tries: choose('chem', ['na', 'lto']) }], stuck: 'A pack heater (not modelled yet) is the usual answer.' },
      sand: { cause: (d, R, t, ctx) => `Sand clogs the air filters, so ${R.cool.name.toLowerCase()} loses about a third of its cooling while the pack still gives ${fmt(R.contKw, 1)} kW for half an hour in ${hotOf(ctx, 45)} °C air.`,
        rules: [{ label: 'Sealed liquid cooling', tries: upgrade('cooling', ['air', 'liquid', 'immersion']) },
          { label: 'Lower-resistance cells', tries: choose('chem', ['lfp', 'na', 'lto']) },
          { label: 'More cells in parallel', tries: scale('p', [1.2, 1.4], true) }] },
      flood: { cause: (d, R) => `Its ${R.ip.name} enclosure keeps out ${R.ip.water >= 5 ? 'jets of water but not a flooded street' : 'only splashes'}; water inside shorts cells and corrodes the BMS.`,
        rules: [{ label: 'Sealed enclosure (IP67)', tries: (d) => [{ seal: 'ip67' }, { seal: 'ip67', cooling: 'liquid' }] }] },
      crash: { cause: (d, R) => `30 g on a ${fmt(R.packKg, 0)} kg pack is a ${fmt(R.packKg * 30 * 9.81 / 1000, 0)} kN load; the ${R.encl.name.toLowerCase()} enclosure holds about ${fmt(R.enclKg * R.encl.s * (d.ctp ? 1.3 : 1), 0)} kN.`,
        rules: [{ label: 'Structural cell-to-pack', tries: (d) => d.ctp ? [] : [{ ctp: true }] },
          { label: 'Stronger enclosure', tries: choose('enclosure', ['steel', 'aluminium', 'composite']) }] },
      runaway: { cause: (d, R) => `If one ${R.chem.name} cell burns, its neighbours heat up past about ${R.chem.onset} °C, where they ignite too, and the fire walks through the pack.`,
        rules: [{ label: 'Fire barriers between cells', tries: (d) => d.barrier ? [] : [{ barrier: true }] },
          { label: 'Safer chemistry', tries: choose('chem', ['lfp', 'na', 'lto']) },
          { label: 'Smaller cells', tries: choose('format', ['c18650', 'c21700']) }] },
    },
    vehicle: {
      pothole: { cause: (d, R) => `A 3 g hit at full load bends the ${d.rail}×${d.wall} mm ${R.matl.name.toLowerCase()} rails to ${fmt(R.bend(3), 0)} MPa; the metal yields at ${R.matl.sy} MPa.`,
        rules: [{ label: 'Thicker rail walls', tries: scale('wall', [1.25, 1.5, 2]) }, { label: 'Bigger rails', tries: scale('rail', [1.15, 1.3, 1.5]) },
          { label: 'Stronger material', tries: choose('mat', ['hss', 'ti', 'cf']) }] },
      fatigue: { cause: (d, R) => `Every bump bends the rails to about ${fmt(R.bend(1.5), 0)} MPa; ${R.matl.name.toLowerCase()} only survives millions of cycles below ${fmt(R.matl.sy * R.matl.fat, 0)} MPa, so cracks start at the welds.`,
        rules: [{ label: 'Thicker rail walls', tries: scale('wall', [1.25, 1.5, 2]) }, { label: 'Bigger rails', tries: scale('rail', [1.15, 1.3, 1.5]) },
          { label: 'Fatigue-resistant material', tries: choose('mat', ['hss', 'cf', 'ti']) }] },
      crash: { cause: (d) => `Stopping from 50 km/h in ${d.crush} mm of crumple zone averages ${fmt((50 / 3.6) ** 2 / (2 * d.crush / 1000) / 9.81, 0)} g on the occupants.`,
        rules: [{ label: 'Longer crumple zone', tries: (d) => [100, 200, 300].map(x => ({ crush: d.crush + x })) }], stuck: 'Two-wheelers have no crumple zone: riders rely on gear and airbag vests.' },
      ghat: { cause: (d, R, t) => `Climbing 8% at ${d.body === 'scooter' ? 40 : 60} km/h fully loaded needs ${t && t.need ? fmt(t.need, 1) + ' kW, more than' : 'more than'} the ${R.ev ? `${fmt(d.motorKw * 0.55, 1)} kW the motor can give continuously` : `${fmt(d.engKw * 0.8, 0)} kW the engine can hold`}.`,
        rules: [
          // size the motor for the hill itself (continuous = 55% of peak, used to at most 80% on the hill), then also with a slightly bigger battery to hold the range
          { label: 'Motor sized for the climb', tries: only(d => d.pt === 'ev', (d, R, t) => { if (!t || !t.need) return scale('motorKw', [1.2, 1.4, 1.7])(d); const kw = Math.ceil(t.need / 0.55 / 0.8); return kw <= d.motorKw ? [] : [{ motorKw: kw }, { motorKw: kw, kwh: +(d.kwh * 1.1).toFixed(1) }, { motorKw: kw, kwh: +(d.kwh * 1.2).toFixed(1) }]; }) },
          { label: 'Engine sized for the climb', tries: only(d => d.pt !== 'ev', (d, R, t) => { if (!t || !t.need) return scale('engKw', [1.2, 1.4, 1.7])(d); const kw = Math.ceil(t.need / 0.8 / 0.8); return kw <= d.engKw ? [] : [{ engKw: kw }, { engKw: kw, tank: Math.round(d.tank * 1.15) }]; }) }] },
      heat: { cause: (d, R, t, ctx) => { const x = hotOf(ctx, 46) - 46, k = R.ev ? (R.body.bike ? 0.95 - 0.004 * x : 0.8 - 0.01 * x) : 0.9 - 0.005 * x; return `In ${hotOf(ctx, 46)} °C heat the air-conditioning and ${R.ev ? 'battery cooling take' : 'engine cooling take'} about ${fmt((1 - k) * 100, 0)}% of the energy, so range falls to ${t.headline.replace(/^Range /, '')}.`; },
        rules: [{ label: 'Bigger battery', tries: only(d => d.pt === 'ev', scale('kwh', [1.15, 1.3, 1.5])) }, { label: 'Bigger tank', tries: only(d => d.pt !== 'ev', scale('tank', [1.2, 1.4])) },
          { label: 'Lower drag', tries: scale('aero', [0.92, 0.85]) }] },
      wind: { cause: (d, R, t) => `Air drag grows with the square of the airspeed: riding at ${R.body.vr} km/h into a ${fmt((t.wind || 13) * 3.6, 0)} km/h wind feels like ${fmt(R.body.vr + (t.wind || 13) * 3.6, 0)} km/h, so each kilometre costs several times more energy.`,
        rules: [{ label: 'Bigger battery', tries: only(d => d.pt === 'ev', scale('kwh', [1.2, 1.4, 1.7])) }, { label: 'Bigger tank', tries: only(d => d.pt !== 'ev', scale('tank', [1.2, 1.4])) },
          { label: 'Lower drag', tries: scale('aero', [0.9, 0.8]) }], stuck: 'Riders can swap batteries mid-shift on windy days.' },
      altitude: { cause: (d, R, t) => `Thin air at altitude takes power from a combustion engine: it makes less than it would at sea level.`,
        rules: [{ label: 'Bigger engine', tries: only(d => d.pt !== 'ev', scale('engKw', [1.2, 1.4])) }, { label: 'Motor sized for the climb', tries: only(d => d.pt === 'ev', scale('motorKw', [1.2, 1.4])) }] },
      corner: { cause: (d, R) => `The body's track is narrow for its centre of gravity (stability factor ${fmt(R.ssf, 2)}), so it tips before the tyres slide.`, rules: [], stuck: 'Set by the body shape: choose a lower, wider body (a battery in the floor helps).' },
    },
    engine: {
      redline: { cause: (d, R) => motor(d) ? `Ten minutes at full power leaves ${fmt(R.peakKw * (1 - R.eff) / R.eff, 0)} kW of losses in the motor; ${R.cool.name.toLowerCase()} cannot remove it and the windings cook.`
        : `At ${d.redline} rpm each piston swings ${fmt(R.inertiaKN, 1)} kN on its rod; the rods are sized for the ${fmt(R.gasKN, 0)} kN gas load, so the margin is thin.`,
        rules: [{ label: 'Better motor cooling', tries: only(motor, upgrade('mcool', ['air', 'water', 'oil'])) }, { label: 'Longer stator stack', tries: only(motor, scale('stack', [1.15, 1.3])) },
          { label: 'Lower redline', tries: only(ice, scale('redline', [0.92, 0.85, 0.75])) }] },
      desert: { cause: (d, R, t, ctx) => motor(d) ? `An hour at ${fmt(R.contKw, 0)} kW in ${hotOf(ctx, 48)} °C air leaves little room for the winding to shed heat.` : `Waste heat at high load is more than a radiator sized for ${fmt(R.L, 1)} litres can reject in desert air.`,
        rules: [{ label: 'Better motor cooling', tries: only(motor, upgrade('mcool', ['air', 'water', 'oil'])) }, { label: 'Longer stator stack', tries: only(motor, scale('stack', [1.15, 1.3])) },
          { label: 'Less boost', tries: only(d => ice(d) && d.aspiration !== 'na', scale('boost', [0.85, 0.7])) }] },
      cold: { cause: (d) => motor(d) ? 'Ferrite magnets lose coercivity in deep cold, so a hard start can demagnetise them.' : `Diesel at ${d.cr}:1 does not get hot enough on compression to self-ignite at −30 °C.`,
        rules: [{ label: 'Rare-earth magnets', tries: only(d => motor(d) && d.magnet === 'ferrite', () => [{ magnet: 'n42' }, { magnet: 'n48sh' }]) },
          { label: 'Higher compression', tries: only(d => ice(d) && d.fuel === 'diesel', (d) => [16.5, 17.5, 18.5].filter(x => x > d.cr).map(cr => ({ cr }))) }], stuck: 'E85 needs a cold-start system.' },
      durability: { cause: (d, R) => `Piston speed ${fmt(R.cm, 1)} m/s and ${fmt(R.bmep, 1)} bar mean pressure wear the bearings and rings fast.`,
        rules: [{ label: 'Lower redline', tries: only(ice, scale('redline', [0.9, 0.8])) }, { label: 'Less boost', tries: only(d => ice(d) && d.aspiration !== 'na', scale('boost', [0.85, 0.7])) }] },
    },
    drone: {
      heat: { cause: (d, R, t, ctx) => { const hot = hotOf(ctx, 50), thin = (1 - F.Drone.rhoAt(hot) / 1.225) * 100; return `At ${hot} °C the air is ${fmt(thin, 0)}% thinner, so every prop spins faster for the same lift. ${t.motorTemp >= 100 ? `The motors run at ${fmt(t.motorTemp, 0)} °C, too close to their ${d.motorW} W rating. ` : ''}${t.temp >= R.cell.tmax - 5 ? `The pack reaches ${fmt(t.temp, 0)} °C, against a ${R.cell.tmax} °C cell limit, because hover current heats its resistance.` : ''}`.trim(); },
        rules: [{ label: 'Bigger motors', tries: only((d, R, t) => t.motorTemp >= 100, scale('motorW', [1.25, 1.5, 2])) },
          // bigger motors weigh more and can cost flight time: also try them with a bigger battery to win it back
          { label: 'Bigger motors and battery', tries: only((d, R, t) => t.motorTemp >= 100, (d) => [1.25, 1.5].flatMap(fm => [1.1, 1.2, 1.35].map(fb => ({ motorW: Math.round(d.motorW * fm), mah: Math.round(d.mah * fb / 100) * 100 })))) },
          { label: 'Bigger battery (less current per cell)', tries: only((d, R, t) => t.temp >= R.cell.tmax - 5, scale('mah', [1.25, 1.5, 2])) },
          { label: 'Bigger props on a bigger frame', tries: (d) => [1.1, 1.2].map(f => ({ propD: d.propD * f, frame: d.frame * f })) },
          { label: 'Bigger motors', tries: scale('motorW', [1.25, 1.5]) }] },
      wind: { cause: (d, R, t) => `${R.duct ? `A disc tilts only about 30° and its ducted fans swallow and stop the oncoming air (ram drag), so its top airspeed is just ${fmt(R.vmax, 0)} km/h` : `Its top airspeed is ${fmt(R.vmax, 0)} km/h`}; into a ${fmt((t.wind || 13) * 3.6, 0)} km/h wind it barely moves over the ground, and the trip home eats the battery.`,
        rules: [{ label: 'Bigger motors', tries: scale('motorW', [1.25, 1.5, 2]) }, { label: 'Bigger motors and battery', tries: (d) => [1.25, 1.5].map(f => ({ motorW: Math.round(d.motorW * f), mah: Math.round(d.mah * 1.2 / 100) * 100 })) }],
        stuck: (d) => d && d.config === 'saucer' ? 'A disc VTOL is a slow craft: its ducts add drag in forward flight, and more power only makes it heavier. Fly it on calm days, or pick an octocopter or a VTOL quad-plane for Shamal routes.' : 'Wait out the storm, or fly shorter routes on windy days.' },
      altitude: { cause: (d, R, t) => `Thin air at altitude gives each prop less thrust for the same power.`,
        rules: [{ label: 'Bigger props on a bigger frame', tries: (d) => [1.1, 1.2].map(f => ({ propD: d.propD * f, frame: d.frame * f })) }, { label: 'Bigger motors', tries: scale('motorW', [1.25, 1.5]) }] },
      gust: { cause: (d, R, t) => `A ${fmt(t.gustMs || 15, 0)} m/s gust pushes sideways with ${fmt(t.gust, 0)} N and tilts it ${fmt(t.tilt, 0)}°; there is ${t.status === 'fail' ? 'not enough' : 'only a little'} spare thrust to lean into it and hold position.`,
        rules: [{ label: 'Bigger motors', tries: scale('motorW', [1.25, 1.5]) }, { label: 'Bigger props on a bigger frame', tries: (d) => [1.1, 1.2].map(f => ({ propD: d.propD * f, frame: d.frame * f })) }] },
      motorfail: { cause: (d, R, t) => d.config === 'quad' ? 'A quad has no spare motor: losing one leaves no way to balance roll, pitch and yaw at once.' : d.config === 'vtol' ? 'With 4 lift rotors, a motor failure during take-off or landing cannot be survived.' : t.status === 'fail' ? 'After one motor stops (and the opposite one slows to keep balance), the rest cannot hold the weight.' : 'After one motor stops (and the opposite one slows to keep balance), the rest barely hold the weight: little reserve to fly home.',
        rules: [{ label: 'More rotors', tries: (d, R, t, ctx) => ctx.req.fixed.config ? [] : d.config === 'quad' ? [{ config: 'hexa' }, { config: 'octo' }] : d.config === 'hexa' ? [{ config: 'octo' }] : [] },
          { label: 'Bigger motors', tries: only(d => d.config === 'hexa' || d.config === 'octo' || d.config === 'saucer', scale('motorW', [1.25, 1.5])) }],
        stuck: 'You asked for this layout. A hexacopter or octocopter can survive a motor failure, or fit a parachute.' },
      arm: { cause: (d, R) => `A 3 g load bends each ${d.armD} mm × ${d.armWall} mm ${R.arm.name} arm to ${fmt(R.armStress(3) / 1e6, 0)} MPa; it holds about ${fmt(R.armStrength / 1e6, 0)} MPa${R.buckles ? ' before its thin wall buckles' : ''}.`,
        rules: [{ label: 'Thicker arm walls', tries: scale('armWall', [1.3, 1.6, 2]) }, { label: 'Wider arm tubes', tries: scale('armD', [1.2, 1.4]) }, { label: 'Carbon arms', tries: (d) => d.armMat === 'carbon' ? [] : [{ armMat: 'carbon' }] }] },
      sag: { cause: () => 'With 15% charge left the cells rest at a lower voltage, and their resistance pulls it down further under load, so the motors lose top-end thrust.',
        rules: [{ label: 'Bigger battery', tries: scale('mah', [1.2, 1.4]) }, { label: 'More cells in series', tries: (d) => [{ cells: d.cells + 1 }, { cells: d.cells + 2 }] }] },
    },
  };
  function diagnose(lab, a, ctx) {
    return a.tests.filter(t => t.status !== 'ok').sort((x, y) => RANK[y.status] - RANK[x.status]).map(t => {
      const spec = (FIXES[lab] || {})[t.id];
      let cause = ''; try { cause = spec ? spec.cause(a.d, a.R, t, ctx) : ''; } catch (e) { cause = ''; }
      return { id: t.id, name: t.name, status: t.status, headline: t.headline, cause: cause || t.detail };
    });
  }
  function whyRejected(a, cur, test) {
    if (a.misses.length) { const c = a.misses[0], v = a.R[c.key], u = (KEY[c.key] || [c.key, ''])[1]; return `${keyName(c.key)} would be ${u === 'USD' ? '$' + fmt(v, 0) : fmt(v, Math.abs(v) < 100 ? 1 : 0) + (u ? ' ' + u : '')}, outside the ${consText(c)} target`; }
    if (a.checkFails.length) return `it would fail the “${a.checkFails[0].name.toLowerCase()}” check`;
    const worse = a.tests.find(t => RANK[t.status] > RANK[(cur.tests.find(x => x.id === t.id) || {}).status || 'ok']);
    if (worse) return `it would break the ${lc1(worse.name)} test`;
    return `it fixes ${lc1(test.name)} but costs too much ${keyName(cur.objective)}`;
  }
  function fixLoop(lab, start, ctx) {
    let cur = start; const log = [], seen = new Set(), dir = L(lab).objectives[ctx.req.objective] || 1;
    for (let round = 0; round < 8; round++) {
      let improved = false;
      const bad = cur.tests.filter(t => t.status !== 'ok').sort((x, y) => RANK[y.status] - RANK[x.status]);
      for (const t of bad) {
        const spec = (FIXES[lab] || {})[t.id]; if (!spec) continue;
        for (const rule of spec.rules) {
          let rejected = null;
          for (const ch of rule.tries(cur.d, cur.R, t, ctx) || []) {
            const d2 = applyChange(lab, cur.d, ch); if (!d2) continue;
            let a; try { a = assess(lab, d2, ctx.env, ctx.cons); } catch (e) { continue; }
            const t2 = a.tests.find(x => x.id === t.id);
            const objLoss = dir * (cur.R[ctx.req.objective] - a.R[ctx.req.objective]) / Math.abs(cur.R[ctx.req.objective] || 1);
            const ok = a.pen < cur.pen && (t.status === 'fail' || objLoss <= 0.1);   // a warning alone is not worth a big loss
            if (ok) {
              log.push({ kind: 'kept', test: t.name, rule: rule.label, change: changeText(lab, cur.d, d2), before: t.headline, after: t2.headline, status: t2.status, from: t.status });
              cur = a; improved = true; break;
            }
            if (!rejected && RANK[t2.status] < RANK[t.status]) rejected = { change: changeText(lab, cur.d, d2), why: whyRejected(a, Object.assign({ objective: ctx.req.objective }, cur), t) };
          }
          if (improved) break;
          const key = t.id + '|' + rule.label;
          if (rejected && !seen.has(key)) { seen.add(key); log.push({ kind: 'rejected', test: t.name, rule: rule.label, change: rejected.change, why: rejected.why }); }
        }
        if (improved) break;   // re-test everything, then look again from the most serious problem
      }
      if (!improved) break;
    }
    for (const t of cur.tests.filter(t => t.status !== 'ok')) {
      const spec = (FIXES[lab] || {})[t.id];
      log.push({ kind: 'stuck', test: t.name, status: t.status, headline: t.headline, why: (spec && (typeof spec.stuck === 'function' ? spec.stuck(cur.d) : spec.stuck)) || (t.status === 'warn' ? 'Left as a warning: every fix cost too much or broke a target.' : 'No change I tried fixed it without breaking a target.') });
    }
    return { final: cur, log };
  }

  /* ================================================================ 2. EXPLORE: multi-start search + hill-climb */
  function startsFor(req) {
    const out = [];
    for (const [k, p] of Object.entries(L(req.lab).presets)) {
      if (req.lab === 'engine' && p.d.type !== req.fixed.type) continue;
      if (req.lab === 'drone' && !req.fixed.config && p.d.config === 'vtol' && !req.allowVtol) continue;
      if (req.lab === 'drone' && p.d.config === 'saucer' && req.fixed.config !== 'saucer') continue;   // the disc only when asked for
      out.push({ key: k, name: p.name, d: Object.assign({}, p.d, req.fixed) });
    }
    return out;
  }
  function climb(lab, d0, objective, cons, steps, rand, keepKeys, pool) {
    const dir = L(lab).objectives[objective] || 1;
    const free = L(lab).params.filter(p => !p.fixed && !keepKeys.includes(p.k) && p.type !== 'bool');
    let cur = { d: d0, x: F.evaluate(lab, d0)[objective] }, tried = 0;
    for (let k = 0; k < steps; k++) {
      const d = Object.assign({}, cur.d);
      for (let j = rand() < 0.5 ? 1 : 2; j > 0; j--) {
        const p = free[Math.floor(rand() * free.length)];
        if (p.type === 'select') d[p.k] = p.options[Math.floor(rand() * p.options.length)][0];
        else d[p.k] = +clamp(Math.round(d[p.k] * (0.8 + 0.4 * rand()) / p.step) * p.step, p.min, p.max).toFixed(3);
      }
      let R; try { R = F.evaluate(lab, d); } catch (e) { continue; }
      tried++;
      if (R.verdict !== 'fail' && cons.every(c => meets(R, c))) { pool.push({ d, x: R[objective], y: R.cost, ok: true }); if (dir * (R[objective] - cur.x) > 0) cur = { d, x: R[objective] }; }
    }
    return tried;
  }
  function pickTop(lab, pool, objective, n) {
    const dir = L(lab).objectives[objective] || 1, sorted = [...pool].sort((a, b) => dir * (b.x - a.x) || (a.y || 0) - (b.y || 0)), out = [], fam = new Set(), sig = new Set();
    for (const p of sorted) { const f = family(lab, p.d), s = JSON.stringify(p.d); if (fam.has(f) || sig.has(s)) continue; fam.add(f); sig.add(s); out.push(p); if (out.length === n) return out; }
    const named = new Set(out.map(p => describe(lab, p.d)));   // fill up with designs that at least read differently
    for (const p of sorted) { const s = JSON.stringify(p.d), nm = describe(lab, p.d); if (sig.has(s) || named.has(nm)) continue; sig.add(s); named.add(nm); out.push(p); if (out.length === n) break; }
    return out;
  }

  /* ================================================================ the agent: a generator of timeline events
     Each step yields { step, state: 'run' } before it works, optional { state: 'progress', ... } and { state: 'done', status, summary, lines, data }.
     opts: { lab, current, seed, n (designs per starting point) } */
  function* run(goal, opts = {}) {
    const req = parseGoal(goal, opts), lab = req.lab, Lb = L(lab), obj = req.objective, dir = Lb.objectives[obj] || 1;
    const env = missionEnv(req.env), cons = req.constraints, seed = opts.seed != null ? opts.seed : 7, nPer = opts.n || 1500;
    const ctx = { req, env, cons };
    const realCons = cons.filter(c => c.key !== 'concept');

    /* 1. PLAN */
    yield { step: 'plan', state: 'run' };
    const what = lab === 'battery' ? `${optName(lab, 'target', req.fixed.target).toLowerCase()} battery pack` : lab === 'vehicle' ? `${req.fixed.pt === 'ev' ? 'electric' : 'combustion'} ${optName(lab, 'body', req.fixed.body).toLowerCase().replace(/^electric /, '')}`
      : lab === 'engine' ? (req.fixed.type === 'motor' ? 'electric motor' : 'combustion engine') : `${req.fixed.config ? CFG_NAMES[req.fixed.config] : 'drone'}${req.fixed.payload ? ` carrying ${nice(req.fixed.payload)} kg` : ''}`;
    const planLines = [`Design: ${aan(what)}${req.fixed.span ? ` with a ${req.fixed.span} m wing` : ''}.`,
      realCons.length ? `Targets: ${realCons.map(consText).join('; ')}.` : 'Targets: none given, so every design check must pass.',
      `Best means: ${dir > 0 ? 'highest' : 'lowest'} ${keyName(obj)}.`,
      req.env.hot ? `Climate: ${F.envText(env)}${req.env.where ? ` (${req.env.where})` : ''}; heat stress tests run at ${req.env.hot} °C${env.sand || env.wind ? ', plus the sand and wind tests' : ''}.` : 'Climate: the standard stress-test conditions.',
      ...req.assumptions.map(a => 'Assumption: ' + a), ...req.notes.map(n => 'Note: ' + n),
      `Then: search about ${fmt(nPer * (startsFor(req).length + 1), 0)} designs, stress-test the best 5, fix what breaks and verify the winner.`];
    yield { step: 'plan', state: 'done', status: 'ok', summary: `${aan(what).replace(/^a/, 'A')}: ${realCons.length ? realCons.map(consText).join(', ') : 'no hard targets'}; best = ${dir > 0 ? 'highest' : 'lowest'} ${keyName(obj)}.`, lines: planLines, data: req };

    /* 2. EXPLORE */
    yield { step: 'explore', state: 'run' };
    const starts = startsFor(req), keepKeys = Object.keys(req.fixed).concat(req.keep); let pool = [], tried = 0;   // the mission's fixed choices (fuel, layout, body...) are never searched over
    for (let i = 0; i < starts.length; i++) {
      const ex = F.explore(lab, starts[i].d, nPer, obj, 'cost', { constraints: cons, seed: seed + 101 * i, keep: keepKeys });
      tried += ex.points.length; for (const p of ex.points) if (p.ok) pool.push(p);
      yield { step: 'explore', state: 'progress', summary: `Starting point ${i + 1} of ${starts.length} (${starts[i].name}): ${fmt(tried, 0)} designs tried, ${fmt(pool.length, 0)} meet every target.` };
    }
    let s = (seed * 2654435761) >>> 0 || 1; const rand = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    const seeds = pickTop(lab, pool, obj, 3);
    for (const p of seeds) tried += climb(lab, p.d, obj, cons, Math.round(nPer / 2), rand, keepKeys, pool);
    let relaxed = false;
    if (!pool.length) {   // nothing meets the targets: find the closest designs that pass the checks, and say how far off they are
      relaxed = true;
      const hard = cons.filter(c => c.key === 'concept');
      for (let i = 0; i < starts.length; i++) {
        const ex = F.explore(lab, starts[i].d, nPer, obj, 'cost', { constraints: hard, seed: seed + 7 + 101 * i, keep: keepKeys }); tried += ex.points.length;
        for (const p of ex.points) if (p.ok) { const R = F.evaluate(lab, p.d); p.x = -realCons.reduce((a, c) => a + (meets(R, c) ? 0 : Math.abs(R[c.key] - c.value) / Math.abs(c.value || 1)), 0) * dir; pool.push(p); }
      }
    }
    const passing = relaxed ? 0 : pool.length;
    const top = pickTop(lab, pool, obj, 5);   // relaxed: x holds minus the target shortfall, so "best" is "closest"
    if (!top.length) {
      const text = `I tried ${fmt(tried, 0)} ${what} designs and none passes the basic design checks. Try a different mission.`;
      yield { step: 'explore', state: 'done', status: 'fail', summary: text, lines: [], data: { tried, passing } };
      for (const st of STEPS.slice(2)) yield { step: st.id, state: 'done', status: 'skip', summary: 'Skipped: nothing to test.', lines: [] };
      return { req, ok: false, text };
    }
    const exploreLines = top.map((p, i) => { const R = F.evaluate(lab, p.d); return `#${i + 1} ${describe(lab, p.d)}: ${keyName(obj)} ${valText(obj, R[obj])}${relaxed ? `; misses ${realCons.filter(c => !meets(R, c)).map(c => `${keyName(c.key)} (${valText(c.key, R[c.key])})`).join(', ')}` : ''}`; });
    yield { step: 'explore', state: 'done', status: relaxed ? 'warn' : 'ok',
      summary: relaxed ? `Tried ${fmt(tried, 0)} designs: none meets every target. Kept the 5 that come closest, to see what it would take.` : `Tried ${fmt(tried, 0)} designs; ${fmt(passing, 0)} meet every target and design check. Picked the best 5, one per family.`,
      lines: exploreLines, data: { tried, passing, relaxed } };

    /* 3. STRESS-TEST the top 5 */
    yield { step: 'stress', state: 'run' };
    const cands = [];
    for (let i = 0; i < top.length; i++) {
      const a = assess(lab, top[i].d, env, cons);
      cands.push({ i: i + 1, name: describe(lab, a.d), before: a });
      yield { step: 'stress', state: 'progress', cand: i + 1, d: a.d, tests: a.tests, summary: `#${i + 1} ${describe(lab, a.d)}: ${a.tests.filter(t => t.status === 'fail').length} of ${a.tests.length} tests fail.` };
    }
    const nFail = cands.filter(c => worst(c.before.tests) === 'fail').length;
    yield { step: 'stress', state: 'done', status: nFail === cands.length ? 'fail' : nFail ? 'warn' : 'ok',
      summary: `${nFail ? `${nFail} of ${cands.length} break in at least one test` : `All ${cands.length} survive every test`}${req.env.hot ? ` in ${F.envText(env)}` : ''}.`,
      lines: cands.map(c => `#${c.i} ${dots(c.before.tests)}  ${c.name}: ${c.before.tests.filter(t => t.status !== 'ok').map(t => `${lc1(t.name)} ${t.status === 'fail' ? 'FAILS' : 'warns'} (${t.headline})`).join('; ') || 'passes all'}`),
      data: { tests: Lb.tests.map(t => t.name), cands: cands.map(c => ({ i: c.i, name: c.name, d: c.before.d, tests: c.before.tests.map(t => ({ id: t.id, name: t.name, status: t.status, headline: t.headline })) })) } };

    /* 4. DIAGNOSE */
    yield { step: 'diagnose', state: 'run' };
    const count = {}; let nProb = 0;
    for (const c of cands) { c.diag = diagnose(lab, c.before, ctx); for (const p of c.diag) { count[p.name] = (count[p.name] || 0) + 1; nProb++; } }
    const common = Object.entries(count).sort((a, b) => b[1] - a[1]);
    yield { step: 'diagnose', state: 'done', status: nProb ? 'warn' : 'ok',
      summary: nProb ? `${nProb} problem${nProb > 1 ? 's' : ''} in ${cands.filter(c => c.diag.length).length} design${cands.filter(c => c.diag.length).length > 1 ? 's' : ''}. Most common: ${common.slice(0, 2).map(([n, k]) => `${lc1(n)} (${k} of ${cands.length})`).join(', ')}.` : 'Nothing to diagnose: every design survives.',
      lines: cands.flatMap(c => c.diag.map(p => `#${c.i} ${p.name} ${p.status === 'fail' ? 'fails' : 'warns'}: ${p.headline}. Why: ${p.cause}`)), data: cands.map(c => ({ i: c.i, problems: c.diag })) };

    /* 5. FIX */
    yield { step: 'fix', state: 'run' };
    for (const c of cands) {
      const r = fixLoop(lab, c.before, ctx); c.after = r.final; c.log = r.log;
      if (r.log.some(e => e.kind === 'kept')) yield { step: 'fix', state: 'progress', cand: c.i, d: c.after.d, tests: c.after.tests, summary: `#${c.i}: ${r.log.filter(e => e.kind === 'kept').map(e => e.rule.toLowerCase()).join(', ')}.` };
    }
    const kept = cands.reduce((a, c) => a + c.log.filter(e => e.kind === 'kept').length, 0), rej = cands.reduce((a, c) => a + c.log.filter(e => e.kind === 'rejected').length, 0);
    yield { step: 'fix', state: 'done', status: kept ? 'ok' : nProb ? 'warn' : 'ok',
      summary: nProb ? `Kept ${kept} fix${kept === 1 ? '' : 'es'}${rej ? `; rejected ${rej} that broke a target or another test` : ''}.` : 'No fixes needed.',
      lines: cands.flatMap(c => c.log.filter(e => e.kind !== 'stuck').map(e => e.kind === 'kept' ? `#${c.i} ✓ ${e.rule} for ${lc1(e.test)}: ${e.change}. ${e.before} → ${e.after}.` : `#${c.i} ✕ Tried ${e.rule.toLowerCase()} (${e.change}) for ${lc1(e.test)}, rolled back: ${e.why}.`)),
      data: cands.map(c => ({ i: c.i, log: c.log })) };

    /* 6. RETEST */
    yield { step: 'retest', state: 'run' };
    for (const c of cands) { c.after = assess(lab, c.after.d, env, cons); c.name = describe(lab, c.after.d); }
    const clean = cands.filter(c => worst(c.after.tests) !== 'fail' && !c.after.misses.length && !c.after.checkFails.length);
    yield { step: 'retest', state: 'done', status: clean.length ? 'ok' : 'fail',
      summary: `${relaxed ? cands.filter(c => worst(c.after.tests) !== 'fail').length : clean.length} of ${cands.length} now pass every stress test${relaxed ? '' : ' and target'} (before: ${cands.filter(c => worst(c.before.tests) !== 'fail' && (relaxed || (!c.before.misses.length && !c.before.checkFails.length))).length}).`,
      lines: cands.map(c => `#${c.i} ${dots(c.before.tests)} → ${dots(c.after.tests)}  ${c.name}${c.after.misses.length ? ` (misses ${c.after.misses.map(m => keyName(m.key)).join(', ')})` : ''}`),
      data: cands.map(c => ({ i: c.i, name: c.name, d: c.after.d, tests: c.after.tests.map(t => ({ id: t.id, name: t.name, status: t.status, headline: t.headline })), before: c.before.tests.map(t => t.status) })) };

    /* 7. VERIFY the winner: fresh calculation, targets vs model uncertainty, extra heat */
    yield { step: 'verify', state: 'run' };
    const shortfall = (R) => realCons.reduce((a, c) => a + (meets(R, c) ? 0 : Math.abs(R[c.key] - c.value) / Math.abs(c.value || 1)), 0);
    const ranked = [...cands].sort((a, b) => a.after.pen - b.after.pen || (relaxed ? shortfall(a.after.R) - shortfall(b.after.R) : dir * (b.after.R[obj] - a.after.R[obj])));
    const win = ranked[0], dW = Object.assign({}, win.after.d), fresh = assess(lab, dW, env, cons);
    const same = JSON.stringify(fresh.tests.map(t => t.headline)) === JSON.stringify(win.after.tests.map(t => t.headline)) && fresh.R[obj] === win.after.R[obj];
    const vLines = [], tight = [];
    for (const c of realCons) {
      const v = fresh.R[c.key], okNow = meets(fresh.R, c);
      const lo = v * (1 - UNCERTAINTY), hi = v * (1 + UNCERTAINTY), safe = c.op[0] === '>' ? lo >= c.value : hi <= c.value;
      if (okNow && !safe) tight.push(c);
      vLines.push(`${okNow ? (safe ? '✓' : '◐') : '✕'} ${keyName(c.key)} ${valText(c.key, v)} vs target ${opText(c.op)} ${valText(c.key, c.value)}${okNow && !safe ? `: tight; if the model is 15% off it would be ${valText(c.key, c.op[0] === '>' ? lo : hi)}` : ''}`);
    }
    const ckBad = fresh.R.checks.filter(c => c.status !== 'ok');
    vLines.push(ckBad.length ? `◐ Design checks: ${ckBad.map(c => `${c.name.toLowerCase()} ${c.status === 'fail' ? 'fails' : 'warns'}`).join(', ')}.` : `✓ All ${fresh.R.checks.length} design checks pass.`);
    vLines.push(`${worst(fresh.tests) === 'ok' ? '✓' : worst(fresh.tests) === 'warn' ? '◐' : '✕'} Stress tests: ${fresh.tests.filter(t => t.status === 'ok').length} of ${fresh.tests.length} pass${fresh.tests.some(t => t.status !== 'ok') ? `; ${fresh.tests.filter(t => t.status !== 'ok').map(t => `${lc1(t.name)} ${t.status === 'fail' ? 'fails' : 'warns'}`).join(', ')}` : ''}.`);
    const hotter = (env.hot || HEAT_CHECK.base) + HEAT_CHECK.margin, hotTests = F.runTests(lab, dW, fresh.R, Object.assign({}, env, { hot: hotter }));
    const hotBroke = hotTests.filter((t, i) => RANK[t.status] > RANK[fresh.tests[i].status]);
    vLines.push(hotBroke.length ? `◐ With ${HEAT_CHECK.margin} °C more heat (${hotter} °C): ${hotBroke.map(t => `${lc1(t.name)} → ${lc1(t.headline)}`).join('; ')}. Little heat margin.` : `✓ With ${HEAT_CHECK.margin} °C more heat (${hotter} °C) nothing new fails.`);
    vLines.push(`${same ? '✓' : '✕'} Recomputed from scratch: ${same ? 'identical results' : 'results differ, which is a bug'}.`);
    vLines.push('Fidelity: concept estimate (simplified physics, ±15%). Not verified by a high-fidelity solver or a real test yet.');
    const vStatus = worst(fresh.tests) === 'fail' || fresh.misses.length || fresh.checkFails.length || !same ? 'fail' : (tight.length || hotBroke.length || worst(fresh.tests) === 'warn' || ckBad.length) ? 'warn' : 'ok';
    yield { step: 'verify', state: 'done', status: vStatus, summary: vStatus === 'ok' ? `The winner holds up: targets met with margin, every test passes, and ${HEAT_CHECK.margin} °C more heat breaks nothing.` : vStatus === 'warn' ? 'The winner works, with caveats listed below.' : 'The best design still fails something; see the report.', lines: vLines, data: { tight, hotBroke: hotBroke.map(t => t.name) } };

    /* 8. REPORT */
    yield { step: 'report', state: 'run' };
    const RW = F.evaluate(lab, dW), ms = (Lb.metricsFor ? Lb.metricsFor(dW) : []).filter(m => RW[m[0]] != null && isFinite(RW[m[0]])).slice(0, 6);   // skip results that do not apply (0–100 for a 85 km/h scooter)
    const fixesWin = win.log.filter(e => e.kind === 'kept'), stuck = win.log.filter(e => e.kind === 'stuck'), rejWin = win.log.filter(e => e.kind === 'rejected');
    const fails = fresh.tests.filter(t => t.status === 'fail');
    const headline = relaxed ? `No design meets every target. Best attempt: ${describe(lab, dW)}.` : fails.length || fresh.misses.length ? `Best found: ${describe(lab, dW)}, but it still fails ${[...fails.map(t => lc1(t.name)), ...fresh.misses.map(c => consText(c))].join(', ')}.` : `Design: ${describe(lab, dW)}.`;
    const textParts = [headline,
      ms.map(([k, l, u, dp]) => `${l} ${k === 'cost' ? '$' + fmt(fresh.R[k], 0) : fmt(fresh.R[k], dp) + (u && u !== 'USD' ? ' ' + u : '')}`).join(', ') + '.',
      `Stress tests${req.env.hot ? ` in ${F.envText(env)}` : ''}: ${fresh.tests.filter(t => t.status === 'ok').length} of ${fresh.tests.length} pass${fails.length ? `, ${fails.length} fail` : ''}${fresh.tests.some(t => t.status === 'warn') ? `, ${fresh.tests.filter(t => t.status === 'warn').length} warn` : ''}.`,
      ckBad.length ? `Design checks: ${ckBad.map(c => `${lc1(c.name)} ${c.status === 'fail' ? 'fails' : 'warns'} (${c.detail.replace(/\.$/, '')})`).join('; ')}.` : '',
      hotBroke.length ? `With ${HEAT_CHECK.margin} °C more heat: ${hotBroke.map(t => `${lc1(t.name)} becomes ${t.status === 'fail' ? 'a fail' : 'a warning'}`).join(', ')}.` : '',
      fixesWin.length ? `I changed it myself: ${fixesWin.map(e => `${e.rule.toLowerCase()} (${e.change}) because ${lc1(e.test)} was ${lc1(e.before)}`).join('; ')}.` : '',
      rejWin.length ? `Rejected: ${rejWin.slice(0, 2).map(e => `${e.rule.toLowerCase()}, because ${e.why}`).join('; ')}.` : '',
      stuck.length ? `Still open: ${stuck.map(e => `${lc1(e.test)} (${lc1(e.headline)}): ${e.why}`).join(' ')}` : '',
      relaxed ? `Missed targets: ${fresh.misses.map(c => `${keyName(c.key)} ${valText(c.key, fresh.R[c.key])} vs ${opText(c.op)} ${valText(c.key, c.value)}`).join('; ')}. Relax ${fresh.misses.length > 1 ? 'these' : 'this'} or change the mission.` : '',
      tight.length ? `Tight margin on ${tight.map(c => keyName(c.key)).join(', ')}: within the ±15% model uncertainty.` : '',
      'Concept estimate, not verified.'].filter(Boolean);
    const result = {
      ok: !relaxed && !fails.length && !fresh.misses.length && !fresh.checkFails.length, relaxed, lab, req, objective: obj,
      winner: { i: win.i, name: describe(lab, dW), d: dW, metrics: ms.map(([k, l, u, dp]) => ({ k, label: l, unit: u, value: fresh.R[k] == null ? null : +(+fresh.R[k]).toFixed(dp + 1) })),
        tests: fresh.tests.map(t => ({ id: t.id, name: t.name, status: t.status, headline: t.headline })), checks: fresh.R.checks.map(c => ({ name: c.name, status: c.status })), fixes: fixesWin, rejected: rejWin, open: stuck },
      candidates: cands.map(c => ({ i: c.i, name: c.name, before: c.before.tests.map(t => t.status), after: c.after.tests.map(t => t.status), objective: c.after.R[obj], pen: c.after.pen })),
      tried, passing, tight: tight.map(c => c.key), hotBroke: hotBroke.map(t => t.name), hotStatus: hotBroke.map(t => ({ name: t.name, status: t.status, headline: t.headline })), fidelity: 'concept estimate', text: textParts.join(' '),
    };
    const rLines = [...textParts.slice(1), ...(req.notes || []), 'Safety: high-voltage packs, engines and spinning propellers can cause fire, burns, electrocution and deep cuts. Prototype with protection and supervision.', 'Next: the build pack (real parts, BOM, wiring and test plan) and a high-fidelity check.'];
    yield { step: 'report', state: 'done', status: result.ok ? (vStatus === 'ok' ? 'ok' : 'warn') : 'fail', summary: headline, lines: rLines, data: result };
    return result;
  }

  /* run to the end in one go (node tests, the online tool) */
  /* the verify step's extra heat check: mission heat (or the battery lab's 45 °C desert-charge case) plus 5 °C of margin */
  const HEAT_CHECK = { base: 45, margin: 5 };
  function runAll(goal, opts) { const it = run(goal, opts), events = []; let x; while (!(x = it.next()).done) events.push(x.value); return { events, result: x.value }; }
  /* does this sentence ask for a design to a mission? (the console sends these to the agent) */
  function isMission(text) {
    const s = String(text).toLowerCase();
    return /(?:design|build|make|create|develop|engineer|i need|i want|give me|find me)\b.*?(battery|pack|engine|\bmotor\b|\bcar\b|bike|scooter|vehicle|truck|suv|sedan|drone|copter|multirotor|vtol|quad-?plane|air taxi|\bufo\b|saucer)/.test(s)
      && /\d|range|under|budget|cheap|light|power|fast|quick|far|passenger|dubai|desert|summer|heat|durable|efficien/.test(s);
  }

  F.Agent = { STEPS, run, runAll, parseGoal, isMission, describe, assess, FIXES, UNCERTAINTY, missionEnv };
  if (typeof module !== 'undefined' && module.exports) module.exports = F;
})(typeof window !== 'undefined' ? window : globalThis);
