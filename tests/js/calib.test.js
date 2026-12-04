// Phase 6 sim-to-real: CSV import, replaying a test through the battery model, fitting correction factors.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
global.Forge = require('../../web/forge/forge-core.js');
const F = global.Forge, C = require('../../web/shared/calib-core.js'), V = require('../../web/shared/verify-core.js');
const scooter = () => { const d = Object.assign({}, F.LABS.battery.presets.scooter.d); return { d, R: F.evaluate('battery', d) }; };

test('CSV: column names, units, separators and decimal commas', () => {
  const a = C.parseCsv('Time (min);Cell temp °C;Pack current A;Voltage V\n0;25,1;10;50,2\n1;25,4;10;50,1\n2;25,9;20;49,8\n');
  assert.deepStrictEqual(a.t, [0, 60, 120]); assert.deepStrictEqual(a.T, [25.1, 25.4, 25.9]); assert.deepStrictEqual(a.I, [10, 10, 20]);
  const b = C.parseCsv('# comment\ntime_s,cell_temp_C,cell_current_A,ambient_C\n10,30,-2,30\n20,31,-2,30\n30,31.5,-2,31\n');
  assert.deepStrictEqual(b.t, [0, 10, 20]); assert.ok(b.perCell); assert.deepStrictEqual(b.I, [2, 2, 2]); assert.deepStrictEqual(b.amb, [30, 30, 31]);
  assert.throws(() => C.parseCsv('a,b\n1,2\n3,4\n'), /time column/);
  assert.throws(() => C.parseCsv('time_s,cell_temp_C\n0,25\n0,26\n'), /does not increase/);
});

test('no calibration: the replayed model equals the lab model for a constant current', () => {
  const { d, R } = scooter(), I = 100, t = [], T0 = 30;
  for (let s = 0; s <= 1800; s += 30) t.push(s);
  const data = { t, T: t.map(() => T0), I: t.map(() => I), amb: t.map(() => T0) };
  const sim = C.simulate(R, d, data);
  assert.ok(Math.abs(sim[sim.length - 1] - R.heatAt(I, 1800, T0).t) < 0.05);
});

test('fit recovers known factors from a test the model itself produced', () => {
  const { d, R } = scooter(), t = [], I = [];
  for (let s = 0; s <= 3600; s += 10) { t.push(s); I.push(s < 600 ? 20 : s < 1800 ? 40 : s < 2400 ? 10 : 30); }
  const data = { t, I, T: t.map(() => 35), amb: t.map(() => 35) };
  data.T = C.simulate(R, d, data, { kHeat: 1.3, kCool: 0.8 });
  const r = C.fit(R, d, data);
  assert.ok(Math.abs(r.kHeat - 1.3) < 0.02 && Math.abs(r.kCool - 0.8) < 0.02, JSON.stringify([r.kHeat, r.kCool]));
  assert.ok(r.rmsAfter < 0.01 && !r.weak);
});

test('reference: the PyBaMM ride (not made by this model) is predicted within 1 °C and the fit improves it', () => {
  const { d, R } = scooter();
  const data = C.parseCsv(fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'verified', 'examples', 'scooter-ride-pybamm.csv'), 'utf8'));
  const r = C.fit(R, d, data);
  assert.ok(Math.abs(r.measuredPeak - r.predictedPeak) < 1, `${r.predictedPeak} vs ${r.measuredPeak}`);
  assert.ok(r.rmsAfter < r.rmsBefore);
  assert.ok(r.resistance && Math.abs(r.resistance.ohm / r.resistance.model - 1) < 0.15, JSON.stringify(r.resistance));
});

test('a test shorter than the time constant is flagged; a test without current is refused', () => {
  const { d, R } = scooter(), t = [0, 30, 60, 90, 120];
  const r = C.fit(R, d, { t, T: [30, 30.5, 31, 31.4, 31.8], I: t.map(() => 100) });
  assert.ok(r.weak && /time constant/.test(C.describe(r)));
  assert.strictEqual(C.fit(R, d, { t, T: [30, 30, 30, 30, 30], I: null }).ok, false);
});

test('calibration applies only to the cells and cooling it was measured on, and keeps the verification key', () => {
  const { d } = scooter(), cal = { chem: 'nmc', format: 'c18650', cooling: 'air', kHeat: 1.5, kCool: 0.8 };
  const plain = F.evaluate('battery', d), withCal = F.evaluate('battery', Object.assign({}, d, { cal }));
  assert.ok(withCal.chargeTemp > plain.chargeTemp && withCal.cal);
  assert.strictEqual(F.evaluate('battery', Object.assign({}, d, { cal, cooling: 'liquid' })).cal, null);
  assert.strictEqual(V.key('battery', d), V.key('battery', Object.assign({}, d, { cal })));
});
