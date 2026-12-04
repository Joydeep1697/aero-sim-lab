// Phase 7 Dubai scenarios: 50 °C heat, sandstorm, Shamal wind, delivery-fleet presets and running costs.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const run = (lab, d, env) => { const R = F.evaluate(lab, d); return { R, tests: F.runTests(lab, d, R, env) }; };
const byId = (a, id) => a.tests.find(t => t.id === id);

test('sand and Shamal tests appear only in a sandy, windy climate', () => {
  for (const lab of ['battery', 'vehicle', 'drone']) {
    const d = Object.values(F.LABS[lab].presets)[0].d;
    const plain = run(lab, d, {}), hot = run(lab, d, { hot: 50 }), dxb = run(lab, d, F.DUBAI);
    assert.ok(!plain.tests.some(t => t.id === 'sand' || t.id === 'shamal'), lab);
    assert.strictEqual(hot.tests.length, plain.tests.length, lab + ': heat alone adds no tests');
    assert.ok(dxb.tests.length > plain.tests.length, lab + ': Dubai adds its tests');
  }
  assert.ok(F.SOURCES.SHAMAL.basis.length > 30 && F.SOURCES.DUST.conf === 'estimate');
});

test('sandstorm: clogged filters heat an air-cooled pack more; a sealed liquid loop is unaffected', () => {
  const air = F.LABS.battery.presets.scooter.d, a = run('battery', air, F.DUBAI), t = byId(a, 'sand');
  const k = Math.pow(F.A.dustFlow, F.A.flowExp), I = a.R.contKw * 1000 / a.R.vnom;
  assert.ok(Math.abs(t.temp - a.R.heatAt(I, 1800, 50, k).t) < 1e-9);
  assert.ok(t.temp > a.R.heatAt(I, 1800, 50).t);
  const liq = run('battery', Object.assign({}, air, { cooling: 'liquid' }), F.DUBAI);
  assert.match(byId(liq, 'sand').headline, /Sealed/);
  // heatAt without the multiplier is unchanged (the long-range EV reference)
  const ev = F.evaluate('battery', F.LABS.battery.presets.model3.d);
  assert.ok(Math.abs(ev.kwh / 80 - 1) < 0.15 && Math.abs(ev.packKg / 468 - 1) < 0.15);
});

test('Shamal headwind: drag grows with (v + w)², so range falls by the extra drag energy', () => {
  const d = F.LABS.vehicle.presets.scooter.d, a = run('vehicle', d, F.DUBAI), t = byId(a, 'shamal');
  const v = a.R.body.vr / 3.6, w = F.DUBAI.wind, extra = 0.5 * 1.225 * a.R.cda * ((v + w) ** 2 - v * v);
  const expect = a.R.range * a.R.whkm / (a.R.whkm + extra / 3.6 / 0.88);
  assert.ok(Math.abs(t.range - expect) / expect < 0.02, `${t.range} vs ${expect}`);
  assert.ok(t.range < a.R.range * 0.6, 'a scooter into a 47 km/h wind loses a lot of range');
  // a drone slower than the wind cannot make headway
  const drone = Object.assign({}, F.LABS.drone.presets.camera.d), dr = run('drone', drone, { wind: 40 });
  assert.strictEqual(byId(dr, 'shamal').status, 'fail');
});

test('drone gust test uses the mission gusts when stronger than 15 m/s', () => {
  const d = F.LABS.drone.presets.dubai.d;
  assert.ok(byId(run('drone', d, F.DUBAI), 'gust').gust > byId(run('drone', d, {}), 'gust').gust);
});

test('Dubai delivery presets pass the Dubai scenario without a failure', () => {
  for (const lab of ['battery', 'vehicle']) {
    const a = run(lab, F.LABS[lab].presets.dubai.d, F.DUBAI);
    assert.notStrictEqual(a.R.verdict, 'fail', lab);
    assert.ok(!a.tests.some(t => t.status === 'fail'), lab + ': ' + a.tests.filter(t => t.status === 'fail').map(t => t.name));
  }
  // the vehicle preset carries the battery preset: same energy, same pack density
  const b = F.evaluate('battery', F.LABS.battery.presets.dubai.d), v = F.LABS.vehicle.presets.dubai.d;
  assert.ok(Math.abs(b.kwh / v.kwh - 1) < 0.05 && Math.abs(b.whkg / v.packWhkg - 1) < 0.05, `${b.kwh} kWh ${b.whkg} Wh/kg`);
});

test('fleet: costs follow the prices and the model; petrol designs are refused', () => {
  const d = F.LABS.vehicle.presets.dubai.d, f = F.fleet(d, { riders: 10, kmDay: 100, days: 300, kwhAed: 0.3, petrolAed: 3 });
  const R = F.evaluate('vehicle', d);
  assert.ok(Math.abs(f.evYear - 10 * 300 * 100 * R.whkm / 1000 / F.A.chargerEff * 0.3) < 1e-6);
  assert.ok(f.iceYear > f.evYear && f.saveYear > 0);
  assert.ok(f.fullsWindy > f.fullsDay);
  assert.strictEqual(F.fleet(Object.assign({}, d, { kwhAed: 0.58 })).ok, true);
  assert.strictEqual(F.fleet(F.LABS.vehicle.presets.bullet.d).ok, false);
  assert.match(F.SOURCES.DUBAI_PRICES.basis, /DEWA/);
});

test('agent: a Dubai mission adds the sand and wind tests and says why', () => {
  const req = F.Agent.parseGoal('Design a battery pack for Dubai delivery scooters: 150 km a day, under $800');
  assert.ok(req.env.sand && req.env.wind === 13);
  assert.ok(req.assumptions.some(a => /Shamal/.test(a)), JSON.stringify(req.assumptions));
  assert.ok(F.Agent.FIXES.battery.sand && F.Agent.FIXES.vehicle.shamal && F.Agent.FIXES.drone.shamal);
  assert.deepStrictEqual(F.Agent.missionEnv({ where: 'Dubai', hot: 50, sand: true, wind: 13, gust: 17 }), { hot: 50, sand: true, wind: 13, gust: 17 });
});

test('page: one-tap Dubai test and the fleet panel exist, with 44 px inputs', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'forge', 'index.html'), 'utf8');
  assert.ok(/id="btnDubai"/.test(html) && /id="fleetBox"/.test(html) && /min-height:44px/.test(html));
});
