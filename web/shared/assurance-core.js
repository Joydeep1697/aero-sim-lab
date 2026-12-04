/* VEDA assurance: the documents industry uses to judge a design and the model behind it.
     precheck(ctx)    pre-compliance screen against real standards (UN 38.3, AIS-156, UL 2271 / EN 50604-1, UN R100 / GB 38031,
                      IEC 60529, MIL-STD-810H, IEC 60034, drone rules). Never says "certified": only an accredited lab test certifies.
     dfmea(ctx)       design FMEA rows (AIAG & VDA column layout) built from the stress tests and design checks.
     credibility(ctx) self-assessment on the eight factors of NASA-STD-7009A's credibility assessment scale.
   ctx = { lab, d, R, tests, env, pick, verified (web/verified/<key>.json or null), fixes (optional agent FIXES for the lab) }.
   Pure functions; runs in node and the browser. */
(function (root) {
  'use strict';
  const req = (p) => (typeof require !== 'undefined' ? require(p) : null);
  const Unc = (root.VEDA && root.VEDA.Uncertainty) || req('./uncertainty-core.js');
  const Ver = (root.VEDA && root.VEDA.Version) || req('./version.js');
  const r = (x, d = 0) => (x == null || !isFinite(x) ? '—' : (+x).toFixed(d));

  const STATUS = {
    likely: 'Likely to pass (concept)', risk: 'At risk', fail: 'Will fail', missing: 'Missing from the design',
    lab: 'Needs a lab test', supplier: 'Ask the part maker for its test report',
  };
  const DISCLAIMER = 'Pre-compliance screen from concept estimates. It is not certification: only an accredited test lab certifies a product. Check every clause against the official standard text.';

  /* each standard: where its summary comes from (official text where it is public, else a named secondary source) */
  const STANDARDS = {
    un383: { name: 'UN 38.3', title: 'UN Manual of Tests and Criteria, section 38.3: lithium cells and batteries in transport', why: 'Required before any lithium battery is shipped by air, sea, rail or road.',
      src: 'TÜV SÜD summary of UN 38.3 tests T1–T8; PHMSA test-summary guidance', url: 'https://www.tuvsud.com/en-us/industries/mobility-and-automotive/automotive-and-oem/automotive-testing-solutions/battery-testing/un-dot-38-3' },
    ais156: { name: 'AIS-156 Amendment 3', title: 'India: traction battery safety for L-category (two- and three-wheel) electric vehicles', why: 'Needed for type approval of electric two- and three-wheelers in India (ARAI, ICAT).',
      src: 'Amendment 3 to AIS-156 (MoRTH, September 2022); EVreporter practitioner summary for the pack-design items', url: 'https://www.acma.in/uploads/ciculer-attachement/Amendment%203%20to%20AIS%20156.pdf' },
    lev: { name: 'UL 2271 / EN 50604-1', title: 'Light electric vehicle battery safety (North America / Europe)', why: 'Asked for by retailers, fleets and insurers for e-bike and e-scooter packs.',
      src: 'Secondary summary of UL 2271 pack tests (batterydesign.net); EN 50604-1 scope from the BSI draft', url: 'https://www.batterydesign.net/legislation-rules-and-regulations/ul-2271/' },
    r100: { name: 'UN R100 Part II / GB 38031', title: 'Road electric vehicle traction battery safety (UNECE / China)', why: 'Type approval of electric cars, buses and trucks.',
      src: 'In Compliance Magazine on UN R100 testing; batterydesign.net on GB 38031-2025 "no fire, no explosion"', url: 'https://incompliancemag.com/testing-to-unece-regulation-100-requirements-for-electric-vehicle-batteries/' },
    ip: { name: 'IEC 60529', title: 'Degrees of protection by enclosures (IP code)', why: 'The usual way to state dust and water protection.', src: 'IEC 60529 IP code', url: 'https://en.wikipedia.org/wiki/IP_code' },
    mil810: { name: 'MIL-STD-810H', title: 'Environmental engineering test methods (tailored); widely used by industry for climate testing', why: 'A recognised way to prove a product survives its climate. Methods must be tailored to the use.',
      src: 'MIL-STD-810 method list', url: 'https://en.wikipedia.org/wiki/MIL-STD-810' },
    iec60034: { name: 'IEC 60034-1 / IEC 60085', title: 'Rotating electrical machines: rating and insulation thermal class (F 155 °C, H 180 °C)', why: 'Motor ratings and winding temperature limits.', src: 'IEC 60034-1, IEC 60085 thermal classes', url: 'https://en.wikipedia.org/wiki/Insulation_class' },
    drone: { name: 'Drone rules and ASTM F3322', title: 'Aviation rules (India Drone Rules 2021, UAE GCAA, EASA, SORA risk assessment) and parachutes for small drones (ASTM F3322)', why: 'Registration, type certification and flight over people.',
      src: 'National aviation authority rules; ASTM F3322 parachute standard', url: 'https://www.astm.org/f3322-22.html' },
    bis: { name: 'IS 16046 (BIS)', title: 'India: safety of portable sealed lithium cells and batteries (IS 16046 Part 2, like IEC 62133-2) and compulsory BIS registration', why: 'Lithium cells and portable batteries sold in India need a BIS registration number (R-number) under the Compulsory Registration Scheme.',
      src: 'BIS Compulsory Registration Scheme (Scheme II) product list; consultancy summaries for the scope (secondary)', url: 'https://www.bis.gov.in/product-certification/products-under-compulsory-certification/scheme-ii-registration-scheme' },
    nasa7009: { name: 'NASA-STD-7009A', title: 'Standard for models and simulations: credibility assessment scale (8 factors)', why: 'How to say how far a simulation result can be trusted.',
      src: 'NASA-STD-7009A (2016) and NASA-HDBK-7009', url: 'https://ntrs.nasa.gov/api/citations/20160011121/downloads/20160011121.pdf' },
  };

  /* pack clauses are screened where the pack is designed: the Battery Lab (and the drone's own pack); the Vehicle Lab points there */
  const LEV = ['ebike', 'scooter', 'bike'];
  const isLev = (ctx) => ctx.lab === 'battery' && LEV.includes(ctx.d.target);
  const isRoad = (ctx) => ctx.lab === 'battery' && !LEV.includes(ctx.d.target);
  const hasPack = (ctx) => ctx.lab === 'battery' || ctx.lab === 'drone';
  const lc = (x) => /^[A-Z]{2}/.test(x) ? x : x.charAt(0).toLowerCase() + x.slice(1);

  /* the pre-compliance screen: [{ std, item, status, how }] */
  function precheck(ctx) {
    const T = (id) => (ctx.tests || []).find(t => t.id === id), st = (id) => { const t = T(id); return !t ? null : t.status === 'ok' ? 'likely' : t.status === 'warn' ? 'risk' : 'fail'; };
    const role = (re) => ((ctx.pick && ctx.pick.items) || []).find(i => i.id && re.test(i.role || ''));
    const env = ctx.env || {}, out = [], add = (std, item, status, how) => out.push({ std, item, status, how });
    const bms = role(/^BMS/i), fuse = role(/fuse/i), ip = ctx.R && ctx.R.ip;
    const fromTest = (id, label) => { const s = st(id), t = T(id); return s ? [s, `VEDA ${label || lc(t.name)} test: ${t.headline}.`] : ['lab', 'Not modelled by VEDA.']; };

    if (hasPack(ctx)) {
      add('un383', 'T1 Altitude: 11.6 kPa for at least 6 h', 'lab', 'Tests the pack seals and vents; VEDA does not model them.');
      add('un383', 'T2 Thermal cycling: −40 °C to +72 °C', 'lab', 'VEDA checks operating heat, not storage cycling.');
      add('un383', 'T3 Vibration and T4 Shock', 'lab', `Cell holders and welds decide it.${ctx.lab === 'battery' && T('crash') ? ` Indicator: VEDA's 30 g crash test, ${T('crash').headline.toLowerCase()}.` : ''}`);
      add('un383', 'T5 External short circuit at about 55 °C', fuse && bms ? 'likely' : 'missing', fuse && bms ? `Main fuse (${fuse.pn}) and BMS over-current cut-off in the parts list.` : 'Add a DC-rated main fuse and a BMS with short-circuit protection.');
      add('un383', 'T6 Impact/crush and T8 Forced discharge (cell tests)', 'supplier', 'These are cell tests: ask the cell maker for its UN 38.3 test summary.');
      add('un383', 'T7 Overcharge: twice the charge current for 24 h', bms ? 'likely' : 'missing', bms ? `BMS over-voltage cut-off (${bms.pn}); confirm it trips in the bench test.` : 'Add a BMS with per-cell over-voltage cut-off.');
      add('un383', 'Test summary document for shipping', 'lab', 'Shippers must hand over a UN 38.3 test summary; it comes from the lab report.');
    }
    if (ctx.lab === 'vehicle' && ctx.d.pt !== 'ice') add('un383', 'Traction battery: UN 38.3, and AIS-156 / UL 2271 / UN R100 by vehicle class', 'lab', 'Screened in the Battery Lab build pack for the pack this vehicle uses.');
    if (isLev(ctx)) {
      const [s, h] = fromTest('runaway', 'single-cell thermal runaway');
      add('ais156', 'Thermal propagation (clause 6.11, Annex 8J): no external fire or explosion after one cell runs away', ctx.lab === 'battery' ? s : 'lab', ctx.lab === 'battery' ? h : 'Check the pack in the Battery Lab.');
      add('ais156', 'Pack-level fuse', fuse ? 'likely' : 'missing', fuse ? `${fuse.pn}.` : 'Add a pack fuse.');
      const ntc = role(/temperature sensors/i), warn = role(/thermal warning/i);
      add('ais156', 'Temperature sensors inside the pack (practitioner reading: at least four; check the official text)', ntc && ntc.qty >= 4 ? 'likely' : 'missing', ntc && ntc.qty >= 4 ? `${ntc.qty} sensors in the parts list (${ntc.spec}).` : 'Add at least four NTC sensors, including the hottest cell found by the heat test.');
      add('ais156', 'Audio-visual warning of a thermal event (practitioner reading)', warn ? 'likely' : 'missing', warn ? `${warn.name} in the parts list, on the BMS alarm output. Confirm it triggers in the bench test.` : 'Add a buzzer and lamp driven by the BMS over-temperature alarm.');
      add('lev', 'Overcharge and short circuit', fuse && bms ? 'likely' : 'missing', fuse && bms ? 'BMS cut-offs and main fuse present.' : 'Needs a BMS and a fuse.');
      add('lev', 'Crush and drop', ctx.lab === 'battery' ? (st('crash') || 'lab') : 'lab', ctx.lab === 'battery' && T('crash') ? `Indicator only: ${T('crash').headline}. Drop is a lab test.` : 'Lab test.');
      add('lev', 'Immersion / water', ip ? (ip.water >= 7 ? 'likely' : ip.water >= 5 ? 'risk' : 'fail') : 'lab', ip ? `Enclosure ${ip.name} (IEC 60529).` : 'Set the enclosure seal in the Battery Lab.');
      add('lev', 'Fire propagation between cells', ctx.lab === 'battery' ? (st('runaway') || 'lab') : 'lab', ctx.lab === 'battery' && T('runaway') ? T('runaway').headline + '.' : 'Lab test.');
    }
    if (ctx.lab === 'battery') {
      add('bis', 'Cells registered with BIS under IS 16046 Part 2 (R-number on the cell or its paperwork)', 'supplier', 'Registration is granted to the cell maker: ask the seller for the R-number and check it on the BIS site.');
      add('bis', 'Whether this pack needs its own BIS registration', 'lab', isLev(ctx) ? 'IS 16046 covers portable lithium batteries; whether a light-EV pack falls under it or only under AIS-156 depends on the current BIS order: check with BIS or a test lab before selling.' : 'Traction packs for cars and buses follow AIS-156 / UN R100 type approval; confirm with BIS whether the registration scheme also applies.');
    }
    if (isRoad(ctx)) {
      const [s, h] = ctx.lab === 'battery' ? fromTest('runaway', 'single-cell thermal runaway') : ['lab', 'Check the pack in the Battery Lab.'];
      add('r100', 'Thermal propagation: GB 38031-2025 asks for no fire or explosion; UN R100 for a warning and escape time', s === 'likely' ? 'risk' : s, `${h} A propagation test on real cells decides it; VEDA's model is a lumped screen.`);
      add('r100', 'Mechanical shock and crush', ctx.lab === 'battery' ? (st('crash') || 'lab') : st('crash') || 'lab', ctx.lab === 'battery' && T('crash') ? T('crash').headline + '.' : 'Lab test.');
      add('r100', 'Over-charge, over-discharge, over-temperature and external short protection', bms ? 'likely' : 'missing', bms ? `${bms.pn}: confirm each cut-off on the bench.` : 'Needs a BMS with these cut-offs.');
      add('r100', 'Fire resistance (pack in a fuel fire) and water immersion', 'lab', 'Lab tests.');
    }
    if (ip && (ctx.lab === 'battery')) {
      add('ip', `Dust: first digit ${ip.dust}`, env.sand ? (ip.dust >= 6 ? 'likely' : 'risk') : 'likely', env.sand ? (ip.dust >= 6 ? 'Dust-tight.' : 'Sandy climate: dust can reach the cells.') : 'No sandstorms in this climate.');
      add('ip', `Water: second digit ${ip.water}`, env.rain ? (ip.water >= 7 ? 'likely' : ip.water >= 5 ? 'risk' : 'fail') : 'likely', env.rain ? (st('flood') ? T('flood').headline + '.' : '') : 'No flooding in this climate; splash protection is enough.');
    }
    // MIL-STD-810H methods for the picked climate (VEDA's tests are concept screens related to them, not the methods)
    const m810 = (method, name, test, when) => { if (!when) return; const [s, h] = test ? fromTest(test) : ['lab', 'Not modelled by VEDA.']; add('mil810', `Method ${method} ${name}`, s, h); };
    const heatTest = ctx.lab === 'battery' ? 'desert' : ctx.lab === 'drone' ? 'heat' : ctx.lab === 'vehicle' ? 'heat' : 'desert';
    m810(501, 'High temperature', heatTest, true);
    m810(502, 'Low temperature', ctx.lab === 'drone' || ctx.lab === 'vehicle' ? null : 'cold', true);
    m810(500, 'Low pressure (altitude)', T('altitude') ? 'altitude' : null, env.alt >= 1000 || hasPack(ctx));
    m810(510, 'Sand and dust', T('sand') ? 'sand' : null, env.sand);
    m810(506, 'Rain', T('flood') ? 'flood' : null, env.rain);
    m810(507, 'Humidity', null, env.humid);
    m810(509, 'Salt fog (corrosion)', null, env.salt);
    m810(514, 'Vibration', null, true);
    m810(516, 'Shock', T('pothole') ? 'pothole' : T('crash') ? 'crash' : null, true);
    if (ctx.lab === 'engine' && ctx.d.type === 'motor') {
      const w = T('desert') || T('redline');
      add('iec60034', 'Winding temperature within its insulation class (F 155 °C or H 180 °C)', w ? st(w.id) : 'lab', w ? `VEDA ${w.name.toLowerCase()} test: ${w.headline}.` : 'Lab test.');
      add('iec60034', 'Rated continuous power on a dynamometer', 'lab', `VEDA predicts ${r(ctx.R.contKw, 1)} kW continuous.`);
    }
    if (ctx.lab === 'drone') {
      add('drone', 'Survives one motor failure (flight over people)', st('motorfail') || 'lab', T('motorfail') ? T('motorfail').headline + '.' : '');
      add('drone', 'Holds position in gusts', st('gust') || 'lab', T('gust') ? T('gust').headline + '.' : '');
      add('drone', 'Parachute for flight over people (ASTM F3322)', 'missing', 'Not in VEDA\'s parts list: add a tested parachute system if it will fly over people.');
      add('drone', 'Registration and type certificate (e.g. India Drone Rules 2021, UAE GCAA)', 'lab', 'Paperwork and tests with the national aviation authority.');
    }
    return { rows: out, standards: [...new Set(out.map(x => x.std))].map(k => Object.assign({ id: k }, STANDARDS[k])), disclaimer: DISCLAIMER,
      count: out.reduce((a, x) => (a[x.status] = (a[x.status] || 0) + 1, a), {}) };
  }

  /* ---------------------------------------------------------------- DFMEA */
  const SEV = { runaway: 10, motorfail: 10, crash: 9, pothole: 9, corner: 9, arm: 9, flood: 8, fatigue: 8, gust: 8, redline: 8, heat: 6, desert: 7, climb: 6, sand: 6, sag: 6, durability: 6, altitude: 5, cold: 4, ghat: 4, wind: 4 };
  const EFFECT = {
    runaway: 'Fire spreads through the pack', crash: 'Pack breaks loose or is crushed in a crash', flood: 'Water shorts the cells and BMS', sand: 'Overheats and cuts power in a sandstorm',
    desert: 'Cells overheat while fast charging; faster ageing', climb: 'Power cut on a long climb', cold: 'Too little power or range when cold', pothole: 'Frame bends permanently',
    fatigue: 'Frame cracks at welds over time', ghat: 'Slows down on hills', heat: 'Range falls short in summer', wind: 'Range falls short on windy days', altitude: 'Loses power at altitude',
    corner: 'Vehicle tips over in an emergency swerve', motorfail: 'Drone falls if a motor stops', gust: 'Drone is blown off course or down', arm: 'Drone arm breaks on a hard landing',
    sag: 'Motors lose thrust near the end of the flight', redline: 'Engine or motor damaged at full power', durability: 'Early wear',
  };
  const VERIFY_CASE = { climb: 'cell-heat-peak', desert: 'cell-heat-charge', sand: 'air-cooling-h', pothole: 'frame-3g', arm: 'arm-3g' };
  function dfmea(ctx) {
    const ver = ctx.verified && ctx.verified.cases ? ctx.verified.cases : [];
    const rows = (ctx.tests || []).map(t => {
      const S = SEV[t.id] || 5, O = t.status === 'fail' ? 8 : t.status === 'warn' ? 5 : 2;
      const vc = VERIFY_CASE[t.id] && ver.find(c => c.id === VERIFY_CASE[t.id] && c.verified), D = vc ? 3 : 6;
      const fix = ctx.fixes && ctx.fixes[t.id], action = t.status === 'ok' ? 'None needed now; keep it in the bench test' : fix && fix.rules && fix.rules.length ? 'Try: ' + fix.rules.map(x => x.label.toLowerCase()).join('; ') : 'Redesign, then retest';
      const AP = (S >= 9 && O >= 4) || O >= 8 ? 'H' : S >= 7 || O >= 5 ? 'M' : 'L';
      return { item: ctx.title || ctx.lab, func: t.desc, mode: t.name, effect: EFFECT[t.id] || t.name, S, cause: t.detail || t.headline, prevention: `Sized with the VEDA stress test (${t.headline})`, action,
        O, detection: vc ? 'Verified by a high-fidelity solver; confirm with the bench test' : 'Concept stress test; confirm with the bench test in the test plan', D, AP, rpn: S * O * D, status: t.status };
    });
    return { rows, note: 'Columns follow the AIAG & VDA DFMEA layout. S, O and D are VEDA concept ratings (O from the stress-test result, D from whether a solver verified it); the action priority uses a simplified VEDA rule, not the AIAG & VDA AP table. The design team reviews and owns every rating.' };
  }
  const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function dfmeaCsv(ctx) {
    const f = dfmea(ctx), head = ['Item', 'Function', 'Failure mode', 'Effect', 'S', 'Cause', 'Prevention control', 'O', 'Detection control', 'D', 'Action priority (VEDA rule)', 'Recommended action', 'RPN'];
    return '# ' + f.note + '\n' + head.join(',') + '\n' + f.rows.map(x => [x.item, x.func, x.mode, x.effect, x.S, x.cause, x.prevention, x.O, x.detection, x.D, x.AP, x.action, x.rpn].map(csvCell).join(',')).join('\n') + '\n';
  }
  function precheckCsv(ctx) {
    const p = precheck(ctx);
    return '# ' + p.disclaimer + '\nStandard,Requirement,VEDA screen,How VEDA judged it,Source\n' + p.rows.map(x => [STANDARDS[x.std].name, x.item, STATUS[x.status], x.how, STANDARDS[x.std].url].map(csvCell).join(',')).join('\n') + '\n';
  }

  /* ---------------------------------------------------------------- credibility (NASA-STD-7009A factors) */
  const LEVEL = ['none', 'low', 'medium', 'high', 'very high'];
  function credibility(ctx) {
    const F = ctx.Forge, sources = F && F.basis ? F.basis(ctx.lab).sources : [];
    const confs = sources.map(s => s.conf), ver = ctx.verified && ctx.verified.cases ? ctx.verified.cases.filter(c => c.verified) : [];
    const cal = ctx.R && ctx.R.cal, measured = cal && !cal.simulated;
    let robust = null;
    if (ctx.lab === 'battery' && ctx.R && ctx.R.heatAt) {
      const kw = ctx.R.contKw || ctx.R.peakKw * 0.5, I = kw * 1000 / ctx.R.vnom, amb = (ctx.env && ctx.env.hot) || 35, at = (m) => ctx.R.heatAt(I, 3600, amb, m).t;
      robust = `Sensitivity: after an hour at ${r(kw, 1)} kW in ${amb} °C air the cells reach ${r(at(1), 1)} °C; with 20% weaker cooling ${r(at(0.8), 1)} °C, with 20% stronger ${r(at(1.2), 1)} °C.`;
    }
    const f = [
      ['Verification', 2, 'Model code is pure functions with automated tests in node; reference designs are held within ±15% (e.g. a long-range EV pack ≈ 80 kWh / 468 kg).'],
      ['Validation', measured ? 3 : ver.length ? 2 : 1, measured ? 'Calibrated against a measured test of this cell, format and cooling.' : ver.length ? `${ver.length} result${ver.length > 1 ? 's' : ''} of this exact design checked by high-fidelity solvers (${[...new Set(ver.map(c => ({ pybamm: 'PyBaMM', calculix: 'CalculiX', openfoam: 'OpenFOAM' })[c.solver] || c.solver || 'solver'))].join(', ')}); no physical test yet.` : 'Only the reference designs; this design has no solver check or measurement yet.'],
      ['Input pedigree', confs.includes('estimate') ? 1 : confs.every(c => c === 'datasheet') && confs.length ? 3 : 2, `Model tables: ${confs.filter(c => c === 'datasheet').length} datasheet, ${confs.filter(c => c === 'typical').length} typical, ${confs.filter(c => c === 'estimate').length} estimate. Real parts in hardware mode carry their own datasheet source.`],
      uncertaintyFactor(ctx),
      ['Results robustness', robust ? 2 : 1, robust || 'Sensitivity to the main assumptions is not reported for this lab yet.'],
      ['Use history', 0, 'New tool: no field history yet. The first prototype pack starts it.'],
      ['M&S management', 2, 'Version-controlled on GitHub; every change runs the test suite; results carry cache stamps and the design key they belong to.'],
      ['People qualification and review', 1, 'Built by one aeronautical engineer; no independent review yet.'],
    ].map(([factor, level, evidence]) => ({ factor, level, levelName: LEVEL[level], evidence }));
    return { factors: f, note: 'VEDA\'s self-assessment on the eight factors of the NASA-STD-7009A credibility assessment scale (levels 0–4). It is not an official NASA assessment.', source: STANDARDS.nasa7009 };
  }

  /* the uncertainty factor: a Monte Carlo band where the lab has one (uncertainty-core.js), else the old ±15% rule */
  function uncertaintyFactor(ctx) {
    const mc = ctx.mc || (Unc && ctx.Forge ? Unc.monteCarlo(ctx.Forge, ctx.lab, ctx.d, ctx.env || {}, { n: 200 }) : null);
    if (!mc || !mc.ok) return ['Results uncertainty', 1, 'Concept models are taken as ±15%; the agent flags targets that a 15% error would break. No uncertainty propagation for this lab yet.'];
    const m = mc.metrics[0], unsure = mc.tests.filter(t => t.pOk >= 0.05 && t.pOk < 0.95);
    return ['Results uncertainty', 2, `Monte Carlo over ${mc.n} runs of ${mc.inputs.map(i => i.label).join(', ')}${mc.calibrated ? ' (narrowed by a measured calibration)' : ''}: ${m.label.toLowerCase()} ${r(m.nominal, m.dp)} ${m.unit}, 90% band ${r(m.p5, m.dp)}–${r(m.p95, m.dp)}. ${unsure.length ? `Could go either way: ${unsure.map(t => t.name.toLowerCase()).join(', ')}.` : 'Each stress-test result holds in at least 95% of runs or fails in nearly all.'} The input spreads are engineering estimates.`];
  }

  /* ---------------------------------------------------------------- requirements traceability */
  const METHOD = { analysis: 'Analysis (VEDA concept model)', solver: 'Analysis, checked by a high-fidelity solver', bench: 'Test (bench, see test plan)', lab: 'Test (accredited lab)', supplier: 'Inspection (supplier documents)' };
  function trace(ctx) {
    const rows = [], ver = ctx.verified && ctx.verified.cases ? ctx.verified.cases.filter(c => c.verified) : [];
    const add = (requirement, source, method, status, evidence) => rows.push({ id: 'REQ-' + String(rows.length + 1).padStart(3, '0'), requirement, source, method: METHOD[method], status, evidence });
    const word = { ok: 'pass', warn: 'warning', fail: 'FAIL' };
    if (ctx.goal) add(ctx.goal, 'Mission goal', 'analysis', 'see below', 'Agent report and the checks below');
    for (const c of ctx.checks || []) add(c.name, 'Design check', 'analysis', word[c.status] || c.status, c.detail);
    for (const t of ctx.tests || []) {
      const vc = VERIFY_CASE[t.id] && ver.find(c => c.id === VERIFY_CASE[t.id]);
      add(`${t.name}: ${t.desc}`, 'Stress test', vc ? 'solver' : 'analysis', word[t.status] || t.status, vc ? `${t.headline}; ${vc.title} verified (web/verified/${ctx.verified.key}.json)` : t.headline);
      if (ctx.lab === 'battery' && ['desert', 'climb'].includes(t.id)) add(`${t.name}: measured temperature within 15% of the prediction`, 'Model validation', 'bench', 'open', 'test-plan.txt; import the CSV in Measured data (sim-to-real)');
    }
    for (const x of precheck(ctx).rows) {
      const m = x.status === 'supplier' ? 'supplier' : x.status === 'lab' ? 'lab' : 'analysis';
      add(x.item, STANDARDS[x.std].name, m, x.status === 'lab' || x.status === 'supplier' ? 'open' : STATUS[x.status].toLowerCase(), x.how);
    }
    return { rows, version: Ver ? Ver.VERSION : null, note: 'Each requirement, where it comes from, how it is verified and where the evidence is. "open" means the check has not been done yet.' };
  }
  function traceCsv(ctx) {
    const t = trace(ctx);
    return `# VEDA ${t.version || ''} requirements traceability: ${ctx.title || ctx.lab}. ${t.note}\nID,Requirement,Source,Verification method,Status,Evidence\n` +
      t.rows.map(x => [x.id, x.requirement, x.source, x.method, x.status, x.evidence].map(csvCell).join(',')).join('\n') + '\n';
  }

  function credibilityText(ctx) {
    const c = credibility(ctx);
    return `MODEL CREDIBILITY: ${ctx.title || ctx.lab}
${c.note}
Scale: ${c.source.name}, ${c.source.url}

` +
      c.factors.map(f => `${(f.factor + ':').padEnd(34)}level ${f.level} (${f.levelName})
    ${f.evidence}`).join('\n') +
      `

What raises it: run the solver checks (verify workflow), then measure the first prototype and import the CSV (sim-to-real).
`;
  }

  const Assurance = { STANDARDS, STATUS, DISCLAIMER, precheck, precheckCsv, dfmea, dfmeaCsv, credibility, credibilityText, trace, traceCsv, METHOD, LEVEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = Assurance;
  root.VEDA = root.VEDA || {}; root.VEDA.Assurance = Assurance;
})(typeof window !== 'undefined' ? window : globalThis);
