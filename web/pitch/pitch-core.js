/* VEDA pitch: every number on the slides comes from here, computed from the models, the verified results or a cited source.
   Pure functions; runs in node (tests/js/pitch.test.js) and the browser (web/pitch/index.html). */
(function (root) {
  'use strict';
  const r = (x, d = 0) => (x == null || !isFinite(x) ? '—' : (+x).toFixed(d));

  /* outside facts, each with its source. Nothing here is computed; everything here is quoted. */
  const FACTS = {
    bikes: { value: 46600, text: 'delivery bikes operate in Dubai (RTA figure, as reported in 2026)', src: 'Khaleej Times', url: 'https://www.khaleejtimes.com/business-technology-review/dubais-last-mile-revolution-scaling-electric-delivery-for-a-growing-city' },
    companies: { value: 2948, text: 'delivery companies, about 18% more than a year before (RTA)', src: 'Khaleej Times', url: 'https://www.khaleejtimes.com/transport/delivery-riders-rest-areas-dubai-rta-summer-midday-work-ban' },
    plan: { text: 'RTA plan to move the delivery sector to electric bikes, aiming at 30% lower emissions (December 2023)', src: 'RTA', url: 'https://www.rta.ae/wps/portal/rta/ae/home/news-and-media/all-news/NewsDetails/unveiling-transition-plan-to-electric-bikes-for-delivery-sector' },
    swap: { text: 'RTA and Terra are building battery-swapping stations for electric delivery bikes (September 2025)', src: 'Dubai Media Office', url: 'https://mediaoffice.ae/en/news/2025/september/16-09/rta-collaborates-with-terra-to-develop-battery-swapping-stations' },
    heatBan: { text: 'Midday outdoor work ban, 12:30–15:00 from 15 June to 15 September; air-conditioned rest areas for riders', src: 'Khaleej Times', url: 'https://www.khaleejtimes.com/transport/delivery-riders-rest-areas-dubai-rta-summer-midday-work-ban' },
    shamal: { text: 'Shamal: north-westerly wind carrying sand and dust, often for 3–5 days; reports of 30–65 km/h with stronger gusts', src: 'Gulf News, NASA Earth Observatory', url: 'https://science.nasa.gov/earth/earth-observatory/sandy-shamal-season-92522/' },
    category: { text: 'Best Business AI Agent: agents that improve workflows and services in government and private organisations', src: 'The National', url: 'https://www.thenationalnews.com/news/uae/2026/10/07/dubai-launches-create-ai-agents-championship-with-prize-money-exceeding-dh25m/' },
  };

  const GOAL = 'Design a battery pack for Dubai delivery scooters: 50 °C summers, 150 km a day, under $800.';

  /* the agent, run for real on the Dubai goal; n designs per starting point (deterministic: seed 7) */
  function agentDemo(F, n = 400) {
    const t0 = Date.now(), { events, result } = F.Agent.runAll(GOAL, { n, seed: 7 });
    const done = events.filter(e => e.state === 'done' && e.summary).map(e => ({ step: e.step, status: e.status || 'ok', summary: e.summary }));
    const explore = done.find(e => e.step === 'explore'), fix = done.find(e => e.step === 'fix'), report = done.find(e => e.step === 'report');
    const tried = explore && (explore.summary.match(/Tried ([\d,]+)/) || [])[1];
    return { goal: GOAL, steps: done, tried: tried || null, fix: fix ? fix.summary : '', winner: report ? report.summary.replace(/^Design:\s*/, '') : '', ms: Date.now() - t0, result };
  }

  /* the Dubai scenario on the two delivery presets */
  function dubaiTests(F) {
    return ['battery', 'vehicle'].map(lab => {
      const p = F.LABS[lab].presets.dubai, R = F.evaluate(lab, p.d), tests = F.runTests(lab, p.d, R, F.place('dubai'));
      return { lab, name: p.name, verdict: R.verdict, tests: tests.map(t => ({ name: t.name, status: t.status, headline: t.headline })),
        pass: tests.filter(t => t.status === 'ok').length, warn: tests.filter(t => t.status === 'warn').length, fail: tests.filter(t => t.status === 'fail').length,
        R: lab === 'battery' ? { kwh: R.kwh, kg: R.packKg, cost: R.cost, v: R.vnom } : { range: R.range, whkm: R.whkm } };
    });
  }

  /* fleet economics with the fleet panel defaults; "all bikes" scales one rider by the cited bike count */
  function fleetCase(F) {
    const f = F.fleet(F.LABS.vehicle.presets.dubai.d, Object.assign({}, F.PRICES.dubai, { riders: 1 }), F.place('dubai'));
    return { perRider: f, allBikes: { bikes: FACTS.bikes.value, saveYear: f.saveYear * FACTS.bikes.value, litresYear: f.litresYear * FACTS.bikes.value } };
  }

  /* the same stress tests anywhere: how many places, and the first real pack (concept numbers from the model) */
  function globalCase(F) {
    const places = Object.values(F.PLACES), p = F.LABS.battery.presets.first48, R = F.evaluate('battery', p.d);
    return { n: places.length, names: places.map(x => x.where), first: { name: p.name, s: p.d.s, p: p.d.p, kwh: R.kwh, v: R.vnom, range: R.range, kg: R.packKg } };
  }

  /* high-fidelity checks: one row per verified case, concept vs solver */
  const CASE = {
    'cell-heat-peak': ['Cell temperature at peak power', 'tEndC', '°C', 'PyBaMM'], 'cell-heat-charge': ['Cell temperature, fast charge', 'tEndC', '°C', 'PyBaMM'],
    'air-cooling-h': ['Air-cooling coefficient', 'hW', 'W/m²K', 'OpenFOAM'], 'arm-3g': ['Drone arm stress at 3 g', 'stressMpa', 'MPa', 'CalculiX'], 'frame-3g': ['Frame stress at 3 g', 'stressMpa', 'MPa', 'CalculiX'],
  };
  function validationRows(files) {
    const rows = [];
    for (const j of files || []) for (const c of j.cases || []) {
      const k = CASE[c.id]; if (!k) continue;
      const con = c.concept && c.concept[k[1]], ver = c.verified && c.verified[k[1]];
      rows.push({ design: j.title + (j.climate && (j.climate.ambientC || j.climate.hot) ? ` at ${j.climate.ambientC || j.climate.hot} °C` : ''), what: k[0], unit: k[2], solver: k[3], status: c.status, concept: con, verified: ver,
        diff: ver == null || con == null ? null : k[2] === '°C' ? `${ver - con >= 0 ? '+' : ''}${r(ver - con, 1)} °C` : `${ver - con >= 0 ? '+' : ''}${r((ver / con - 1) * 100, 0)}%` });
    }
    return rows;
  }
  /* the CFD pipeline against NASA's reference (NACA 0012) at 10° */
  function cfdRow(j) {
    const run = j && (j.runs || []).find(x => x.alpha === 10), ref = j && (j.ref || []).find(x => x.alpha === 10 && x.code === 'CFL3D');
    return run && ref ? { cl: run.cl, ref: ref.cl, diff: (run.cl / ref.cl - 1) * 100, cells: run.cells, reference: j.reference } : null;
  }
  /* sim-to-real: the example test (simulated with PyBaMM, labelled so) through the battery model and the fit */
  function simToReal(F, C, csv) {
    const d = Object.assign({}, F.LABS.battery.presets.scooter.d), R = F.evaluate('battery', d), fit = C.fit(R, d, C.parseCsv(csv));
    return { predicted: fit.predictedPeak, test: fit.measuredPeak, kHeat: fit.kHeat, kCool: fit.kCool, simulated: /SIMULATED/.test(csv) };
  }

  const Pitch = { FACTS, GOAL, agentDemo, dubaiTests, fleetCase, globalCase, validationRows, cfdRow, simToReal, r };
  if (typeof module !== 'undefined' && module.exports) module.exports = Pitch; else root.Pitch = Pitch;
})(typeof window !== 'undefined' ? window : globalThis);
