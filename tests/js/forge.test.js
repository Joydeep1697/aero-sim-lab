// Forge physics: real-world reference designs (±15 %, per CLAUDE.md) and every preset of every lab.
// Run: node --test tests/js
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../web/forge/forge-core.js');

const within = (got, want, tol = 0.15) => Math.abs(got - want) / want <= tol;
const ref = (name, got, want) => assert.ok(within(got, want), `${name}: model ${got.toFixed(1)} vs reference ${want} (more than ±15 % off)`);
const evalPreset = (lab, key) => F.evaluate(lab, F.LABS[lab].presets[key].d);

test('reference: long-range EV pack ≈ 80 kWh / 468 kg', () => {
  const R = evalPreset('battery', 'model3');
  ref('pack energy kWh', R.kwh, 80); ref('pack mass kg', R.packKg, 468);
});
test('reference: 2.0 turbo petrol ≈ 166 kW / 349 Nm', () => {
  const R = evalPreset('engine', 'turbo');
  ref('peak power kW', R.peakKw, 166); ref('peak torque Nm', R.peakTq, 349);
});
test('reference: 2.2 turbo diesel ≈ 371 Nm', () => { ref('peak torque Nm', evalPreset('engine', 'diesel').peakTq, 371); });
test('reference: EV drive motor ≈ 226 kW / 400 Nm / 49 kg', () => {
  const R = evalPreset('engine', 'ev');
  ref('peak power kW', R.peakKw, 226); ref('peak torque Nm', R.peakTq, 400); ref('mass kg', R.mass, 49);
});
test('reference: EV sedan 0–100 ≈ 3.6 s, ≈ 140 Wh/km', () => {
  const R = evalPreset('vehicle', 'evsedan');
  ref('0–100 s', R.t100, 3.6); ref('consumption Wh/km', R.whkm, 140);
});

const ALL = { hot: 50, cold: -30, alt: 3000, sand: true, wind: 13, gust: 17, rain: true, salt: true, humid: true };
for (const [lab, L] of Object.entries(F.LABS)) {
  test(`every ${lab} preset evaluates and runs every stress test`, () => {
    for (const [key, p] of Object.entries(L.presets)) {
      const R = F.evaluate(lab, p.d);
      assert.ok(['ok', 'warn', 'fail'].includes(R.verdict), `${key}: verdict ${R.verdict}`);
      for (const [k] of L.metricsFor(p.d)) {
        if (R[k] == null) continue;   // e.g. 0–100 for a vehicle that cannot reach 100 km/h
        assert.ok(Number.isFinite(R[k]), `${key}.${k} = ${R[k]}`);
      }
      const T = F.runTests(lab, p.d, R);
      assert.equal(T.length, L.tests.filter(t => !t.when).length);
      assert.equal(F.runTests(lab, p.d, R, ALL).length, L.tests.length, 'a climate with everything runs every test');
      for (const t of T) assert.ok(['ok', 'warn', 'fail'].includes(t.status), `${key}/${t.id}: status ${t.status}`);
    }
  });
}

test('a vehicle that cannot reach 100 km/h reports null, not 0', () => {
  const R = evalPreset('vehicle', 'scooter');
  assert.ok(R.vmax < 100); assert.equal(R.t100, null);
});

test('optimize returns a passing design that meets its constraints (deterministic seed)', () => {
  const cons = [{ key: 'cost', op: '<=', value: 800 }];
  const o = F.optimize('battery', F.LABS.battery.presets.scooter.d, 'range', cons, 2000, 7);
  assert.ok(o.best, 'found a design');
  const R = F.evaluate('battery', o.best.d);
  assert.ok(R.cost <= 800, `cost ${R.cost}`);
  assert.notEqual(R.verdict, 'fail');
  const again = F.optimize('battery', F.LABS.battery.presets.scooter.d, 'range', cons, 2000, 7);
  assert.equal(again.best.x, o.best.x, 'same seed, same answer');
});
