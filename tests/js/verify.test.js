// Phase 5: the verification cases the solvers run, and how the site matches results to designs.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js');
const V = require('../../web/shared/verify-core.js');
const ROOT = path.join(__dirname, '..', '..');

const at = (lab, k, env) => { const d = F.LABS[lab].presets[k].d; return { d, R: F.evaluate(lab, d), env: env || {} }; };

test('battery cases carry every solver input and match the stress-test numbers', () => {
  const { d, R } = at('battery', 'scooter'), cs = V.cases('battery', d, R, {});
  assert.deepStrictEqual(cs.map(c => c.id), ['cell-heat-peak', 'cell-heat-charge', 'air-cooling-h']);
  const peak = cs[0], test = F.runTests('battery', d, R, {}).find(t => /2 min/.test(t.headline));
  assert.ok(test, 'peak power stress test exists');
  assert.strictEqual(Math.round(peak.concept.tEndC), Math.round(+test.headline.match(/(\d+) °C/)[1]));
  for (const k of ['cellAh', 'cellR', 'hW', 'ambientC', 'cellA', 'seconds', 'paramSet']) assert.ok(peak.inputs[k] != null, k);
});

test('no published parameter set: the case says so instead of borrowing one', () => {
  const { d, R } = at('battery', 'bus');
  for (const c of V.cases('battery', d, R, {})) assert.strictEqual(c.inputs.paramSet, null);
});

test('liquid-cooled and prismatic packs get no air-cooling CFD case', () => {
  for (const k of ['model3', 'blade']) { const { d, R } = at('battery', k); assert.ok(!V.cases('battery', d, R).some(c => c.solver === 'openfoam'), k); }
});

test('frame and arm cases reproduce the concept stress formula', () => {
  const v = at('vehicle', 'evsedan'), fc = V.cases('vehicle', v.d, v.R)[0];
  assert.strictEqual(fc.concept.stressMpa, +v.R.bend(3).toFixed(1));
  const dr = at('drone', 'camera'), ac = V.cases('drone', dr.d, dr.R)[0];
  const { lengthM: L, odMm, wallMm, tipLoadN: P } = ac.inputs, Do = odMm / 1000, Di = Do - 2 * wallMm / 1000, I = Math.PI / 64 * (Do ** 4 - Di ** 4);
  assert.ok(Math.abs(P * L * Do / 2 / I / 1e6 - ac.concept.stressMpa) < 0.05);
  const bike = at('vehicle', 'scooter');
  assert.deepStrictEqual(V.cases('vehicle', bike.d, bike.R), [], 'bike frames are not ladders: no FE model claimed');
});

test('design key: stable, order-free, and changes with the design or the climate', () => {
  const { d } = at('battery', 'scooter');
  const shuffled = Object.fromEntries(Object.entries(d).reverse());
  assert.strictEqual(V.key('battery', d), V.key('battery', shuffled));
  assert.notStrictEqual(V.key('battery', d), V.key('battery', Object.assign({}, d, { p: d.p + 1 })));
  assert.notStrictEqual(V.key('battery', d), V.key('battery', d, { hot: 50 }));
  assert.match(V.key('battery', d), /^battery-[0-9a-f]{8}$/);
});

test('compare: temperatures differ in degrees, other numbers in percent', () => {
  const c = { concept: { tEndC: 41, stressMpa: 100 }, units: { tEndC: '°C', stressMpa: 'MPa' } };
  const x = V.compare(c, { verified: { tEndC: 45.5, stressMpa: 50 } });
  assert.deepStrictEqual(x.map(r => [r.key, r.diff, r.diffPct]), [['tEndC', 4.5, null], ['stressMpa', -50, -50]]);
  assert.ok(V.compare(c, null).every(r => r.verified == null));
});

test('every design file in verify/designs still matches the site code', () => {
  const dir = path.join(ROOT, 'verify', 'designs');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const env = j.climate ? { hot: j.climate.ambientC } : {};
    assert.strictEqual(j.verification.key, V.key(j.lab, j.design, env), f + ': run node tools/export_designs.js');
  }
});
