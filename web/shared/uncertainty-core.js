/* VEDA uncertainty bands: Monte Carlo over the model's own uncertain inputs.
   monteCarlo(F, lab, d, env, { n, seed }) runs the model n times with each uncertain input drawn from a log-normal spread
   (its 1-sigma below), and returns, for every key number and stress test, the 5th / 50th / 95th percentile and how often
   each test passes. A measured calibration (d.cal) narrows the heat spreads: that is what testing the prototype buys.
   Pure and seeded (same answer every time); runs in node and the browser. */
(function (root) {
  'use strict';
  /* 1-sigma of each multiplier (log scale ≈ fraction). Engineering estimates: see SOURCE. */
  const SIGMA = {
    battery: { cap: 0.03, res: 0.15, cool: 0.20, use: 0.10, cost: 0.15 },
    vehicle: { use: 0.10 },
    drone: { power: 0.10 },
    engine: { bmep: 0.08, eff: 0.05, cool: 0.15 },          // combustion engine
    motor: { shear: 0.12, cool: 0.20 },                     // electric motor (engine lab, type "motor")
  };
  const CALIBRATED = { res: 0.05, cool: 0.07 };   // after a measured test of the same cell, format and cooling
  const LABEL = { cap: 'cell capacity', res: 'cell resistance (heat)', cool: 'cooling strength', use: 'energy use per km', cost: 'cell and part prices', power: 'rotor power', bmep: 'achievable BMEP (torque)', eff: 'engine efficiency', shear: 'air-gap shear stress (torque)' };
  const SOURCES = {
    engine: 'Spreads are engineering estimates: achievable BMEP ±8% (scatter between production engines of the same fuel and aspiration), peak efficiency ±5% (brake efficiency maps of similar engines), radiator capacity ±15% (core size, fan and fouling). Measure the engine on a dynamometer to narrow them.',
    motor: 'Spreads are engineering estimates: air-gap shear stress ±12% (the range design references give for each cooling method), cooling strength ±20% (heat-transfer coefficients for air, water jacket or oil spray vary widely). Measure torque and winding temperature on a test bench to narrow them.',
  };
  const SOURCE = 'Spreads are engineering estimates: capacity ±3% (datasheet minimum vs typical), cell resistance ±15% (cell-to-cell and ageing), air cooling ±20% (the concept value is checked with OpenFOAM), energy use ±10% (riding style, tyres, wind), prices ±15% (sellers and exchange rate), rotor power ±10% (propeller data scatter). A measured calibration narrows resistance to ±5% and cooling to ±7%.';
  const KEYS = {
    battery: [['kwh', 'Energy', 'kWh', 2], ['range', 'Range', 'km', 0], ['peakKw', 'Peak power', 'kW', 1], ['chargeTemp', 'Cell temperature after a full charge', '°C', 1], ['cost', 'Concept cost', 'USD', 0]],
    vehicle: [['range', 'Range', 'km', 0], ['whkm', 'Energy use', 'Wh/km', 0], ['lper100', 'Fuel use', 'L/100 km', 1]],
    drone: [['hoverMin', 'Hover time', 'min', 1]],
    engine: [['peakKw', 'Peak power', 'kW', 0], ['peakTq', 'Peak torque', 'Nm', 0], ['bsfc', 'Fuel use (BSFC)', 'g/kWh', 0]],
    motor: [['peakKw', 'Peak power', 'kW', 0], ['contKw', 'Continuous power', 'kW', 0], ['peakTq', 'Peak torque', 'Nm', 0]],
  };
  /* tests whose "temp" is the air temperature, not a result: no band for them */
  const AIR_TEMP = { battery: ['cold'], vehicle: ['heat', 'ghat', 'wind', 'altitude', 'pothole', 'fatigue', 'crash', 'corner'] };

  // mulberry32: small seeded random generator; Box-Muller for normal draws
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const normal = (rand) => { let u = 0; while (u === 0) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };
  const pct = (sorted, p) => { if (!sorted.length) return null; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
  const band = (vals) => { const s = vals.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? { p5: pct(s, 0.05), p50: pct(s, 0.5), p95: pct(s, 0.95) } : null; };

  /* the engine lab holds two machines: a combustion engine or an electric motor, each with its own uncertain inputs */
  const kindOf = (lab, d) => (lab === 'engine' && d && d.type === 'motor' ? 'motor' : lab);
  function sigmas(lab, d) {
    const s = Object.assign({}, SIGMA[kindOf(lab, d)] || {});
    const cal = lab === 'battery' && d.cal && d.cal.kHeat > 0;
    if (cal) for (const k of Object.keys(CALIBRATED)) if (s[k] != null) s[k] = CALIBRATED[k];
    return { s, calibrated: !!cal };
  }

  function monteCarlo(F, lab, d, env, opts) {
    const o = Object.assign({ n: 400, seed: 1 }, opts || {}), { s, calibrated } = sigmas(lab, d), names = Object.keys(s);
    if (!names.length) return { ok: false, lab, why: `No uncertainty model for the ${lab} lab yet: its numbers are single concept estimates.` };
    const rand = rng(o.seed), nominalR = F.evaluate(lab, d), nominalT = F.runTests(lab, d, nominalR, env || {});
    const kind = kindOf(lab, d), keys = (KEYS[kind] || []).filter(([k]) => Number.isFinite(nominalR[k]));
    const vals = {}, tv = {}, tst = {};
    keys.forEach(([k]) => { vals[k] = []; });
    nominalT.forEach(t => { tv[t.id] = []; tst[t.id] = { ok: 0, warn: 0, fail: 0 }; });
    for (let i = 0; i < o.n; i++) {
      const unc = {}; for (const k of names) unc[k] = Math.exp(s[k] * normal(rand));
      const dd = Object.assign({}, d, { unc }), R = F.evaluate(lab, dd), T = F.runTests(lab, dd, R, env || {});
      keys.forEach(([k]) => vals[k].push(R[k]));
      for (const t of T) { if (!tst[t.id]) continue; tst[t.id][t.status] = (tst[t.id][t.status] || 0) + 1; if (Number.isFinite(t.temp)) tv[t.id].push(t.temp); }
    }
    return {
      ok: true, lab, kind, n: o.n, seed: o.seed, calibrated, sigma: s, source: SOURCES[kind] || SOURCE,
      inputs: names.map(k => ({ key: k, label: LABEL[k] || k, sigma: s[k] })),
      metrics: keys.map(([k, label, unit, dp]) => Object.assign({ key: k, label, unit, dp, nominal: nominalR[k] }, band(vals[k]))),
      tests: nominalT.map(t => { const c = tst[t.id], b = band(tv[t.id]);
        const air = (AIR_TEMP[lab] || []).includes(t.id);
        return { id: t.id, name: t.name, nominal: t.status, pOk: c.ok / o.n, pWarn: c.warn / o.n, pFail: c.fail / o.n, temp: b && !air ? Object.assign({ nominal: t.temp }, b) : null }; }),
    };
  }

  const fmt = (x, dp) => (x == null || !isFinite(x) ? '—' : (+x).toFixed(dp));
  /* one line per number, e.g. "Range 52 km (90% band 47–56)" */
  function text(mc) {
    if (!mc.ok) return mc.why;
    const m = mc.metrics.map(x => `${x.label} ${fmt(x.nominal, x.dp)} ${x.unit} (90% band ${fmt(x.p5, x.dp)}–${fmt(x.p95, x.dp)})`).join('; ');
    const pc = (x) => Math.round(x * 100) + '%';
    const unsure = mc.tests.filter(t => t.pOk >= 0.05 && t.pOk < 0.95), never = mc.tests.filter(t => t.pOk < 0.05);
    const tt = mc.tests.filter(t => t.temp).map(t => `${t.name.toLowerCase()} ${fmt(t.temp.nominal, 0)} °C (90% band ${fmt(t.temp.p5, 0)}–${fmt(t.temp.p95, 0)} °C)`).join('; ');
    return `Uncertainty over ${mc.n} runs${mc.calibrated ? ' (calibrated to a measured test)' : ''}: ${m}.${tt ? ' Temperatures: ' + tt + '.' : ''} ` +
      (unsure.length ? `Could go either way: ${unsure.map(t => `${t.name.toLowerCase()} passes in ${pc(t.pOk)} of runs`).join('; ')}. ` : '') +
      (never.length ? `Warns or fails in almost every run (a design problem, not model doubt): ${never.map(t => t.name.toLowerCase()).join(', ')}. ` : '') +
      (!unsure.length && !never.length ? 'Every stress test passes in at least 95% of runs. ' : '') +
      'The band is what the model is unsure about, not a guarantee: measure the prototype to narrow it.';
  }

  const Uncertainty = { SIGMA, CALIBRATED, SOURCE, SOURCES, monteCarlo, text, rng };
  if (typeof module !== 'undefined' && module.exports) module.exports = Uncertainty;
  root.VEDA = root.VEDA || {}; root.VEDA.Uncertainty = Uncertainty;
})(typeof window !== 'undefined' ? window : globalThis);
