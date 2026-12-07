// Monte Carlo uncertainty bands: seeded, honest, and narrower after a measured calibration.
const test = require('node:test'), assert = require('node:assert');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const U = require('../../web/shared/uncertainty-core.js');
const env = (k) => F.Agent.missionEnv(F.place(k));
const P = (lab, k) => F.LABS[lab].presets[k].d;

test('multipliers of 1 leave every model unchanged (reference designs untouched)', () => {
  for (const [lab, k, key] of [['battery', 'model3', 'kwh'], ['battery', 'model3', 'packKg'], ['vehicle', Object.keys(F.LABS.vehicle.presets)[0], 'range'], ['drone', 'camera', 'hoverMin']]) {
    const d = P(lab, k), one = { cap: 1, res: 1, cool: 1, use: 1, cost: 1, power: 1 };
    assert.strictEqual(F.evaluate(lab, Object.assign({}, d, { unc: one }))[key], F.evaluate(lab, d)[key], `${lab}/${k} ${key}`);
  }
});

test('same seed, same answer; the 90% band brackets the plain estimate', () => {
  const a = U.monteCarlo(F, 'battery', P('battery', 'first48'), env('delhi'), { n: 300, seed: 3 });
  const b = U.monteCarlo(F, 'battery', P('battery', 'first48'), env('delhi'), { n: 300, seed: 3 });
  assert.deepStrictEqual(a, b);
  for (const m of a.metrics) assert.ok(m.p5 <= m.nominal * 1.001 && m.nominal <= m.p95 * 1.001 && m.p5 < m.p95, m.key);
  const range = a.metrics.find(m => m.key === 'range');
  assert.ok(range.p95 / range.p5 > 1.15 && range.p95 / range.p5 < 1.8, 'range band is about ±10–20%');
});

test('a test near its limit shows as "could go either way", a clear failure as a design problem', () => {
  const dub = U.monteCarlo(F, 'battery', P('battery', 'dubai'), env('dubai'));
  const cold = dub.tests.find(t => t.id === 'cold');
  assert.ok(cold.pOk > 0.05 && cold.pOk < 0.95, 'cold start is marginal: ' + cold.pOk);
  assert.match(U.text(dub), /could go either way: cold start passes in \d+% of runs/i);
  const quad = U.monteCarlo(F, 'drone', P('drone', 'camera'), {});
  assert.ok(quad.tests.find(t => t.id === 'motorfail').pOk === 0);
  assert.match(U.text(quad), /design problem, not model doubt/);
});

test('measuring the prototype narrows the heat band', () => {
  const d = P('battery', 'first48'), e = env('delhi');
  const plain = U.monteCarlo(F, 'battery', d, e), cal = U.monteCarlo(F, 'battery', Object.assign({}, d, { cal: { kHeat: 1, kCool: 1, chem: d.chem, format: d.format, cooling: d.cooling } }), e);
  assert.ok(cal.calibrated && !plain.calibrated);
  const w = (mc) => { const t = mc.tests.find(x => x.id === 'climb').temp; return t.p95 - t.p5; };
  assert.ok(w(cal) < w(plain) * 0.6, `calibrated ${w(cal)} vs plain ${w(plain)}`);
});

test('engine lab: bands for both a combustion engine and an electric motor', () => {
  const ice = U.monteCarlo(F, 'engine', P('engine', 'turbo'), env('dubai'), { n: 300, seed: 5 });
  assert.ok(ice.ok && ice.kind === 'engine');
  assert.deepStrictEqual(ice.inputs.map(i => i.key), ['bmep', 'eff', 'cool']);
  const kw = ice.metrics.find(m => m.key === 'peakKw');
  assert.ok(kw.p5 < kw.nominal && kw.nominal < kw.p95, 'band brackets the plain estimate');
  assert.ok(kw.p95 / kw.p5 > 1.15 && kw.p95 / kw.p5 < 1.5, 'power band about ±8–12%: ' + kw.p95 / kw.p5);
  assert.match(ice.source, /BMEP ±8%/);
  const mot = U.monteCarlo(F, 'engine', P('engine', 'ev'), env('dubai'), { n: 300, seed: 5 });
  assert.ok(mot.ok && mot.kind === 'motor');
  assert.deepStrictEqual(mot.inputs.map(i => i.key), ['shear', 'cool']);
  assert.ok(mot.metrics.some(m => m.key === 'contKw') && !mot.metrics.some(m => m.key === 'bsfc'));
  const desert = mot.tests.find(t => t.id === 'desert');
  assert.ok(desert.temp && desert.temp.p5 < desert.temp.nominal && desert.temp.nominal < desert.temp.p95, 'winding temperature gets a band');
  assert.match(U.text(mot), /Peak power \d+ kW \(90% band \d+–\d+\)/);
});

test('engine reference designs are unchanged when every multiplier is 1', () => {
  const one = { bmep: 1, eff: 1, cool: 1, shear: 1 };
  for (const k of ['turbo', 'diesel', 'ev']) for (const key of ['peakKw', 'peakTq', 'mass']) {
    const d = P('engine', k);
    assert.strictEqual(F.evaluate('engine', Object.assign({}, d, { unc: one }))[key], F.evaluate('engine', d)[key], `${k} ${key}`);
  }
});

test('a lab without an uncertainty model says so instead of inventing a band', () => {
  const r = U.monteCarlo(F, 'aircraft', {}, {});
  assert.strictEqual(r.ok, false); assert.match(U.text(r), /single concept estimates/);
});
