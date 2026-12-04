// Climate library: any place, not only Dubai. Heat, cold, altitude, sand, wind and monsoon tests switch on by place.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const run = (lab, d, env) => { const R = F.evaluate(lab, d); return { R, tests: F.runTests(lab, d, R, env) }; };
const byId = (a, id) => a.tests.find(t => t.id === id);
const env = (k) => F.Agent.missionEnv(F.place(k));

test('the library covers many regions, each place sourced as typical climate data', () => {
  const ps = Object.values(F.PLACES);
  assert.ok(ps.length >= 20);
  for (const p of ps) assert.ok(p.where && Number.isFinite(p.hot) && Number.isFinite(p.cold) && Number.isFinite(p.alt), p.where);
  assert.ok(ps.some(p => p.rain) && ps.some(p => p.alt >= 3000) && ps.some(p => p.cold <= -25) && ps.some(p => p.sand) && ps.some(p => p.wind));
  assert.strictEqual(F.climateOf('scooters for Bombay').where, 'Mumbai');
  assert.strictEqual(F.climateOf('a pack for Ladakh').where, 'Leh');
  assert.ok(F.SOURCES.CLIMATES.basis.length > 40);
});

test('scenario tests appear only where the place has them', () => {
  for (const lab of ['battery', 'vehicle', 'drone']) {
    const d = Object.values(F.LABS[lab].presets)[0].d, ids = (e) => run(lab, d, e).tests.map(t => t.id);
    assert.ok(!ids({}).some(i => ['sand', 'wind', 'flood', 'altitude'].includes(i)), lab);
    assert.deepStrictEqual(ids({ hot: 50 }), ids({}), lab + ': heat alone adds no tests');
  }
  const b = F.LABS.battery.presets.scooter.d;
  assert.ok(byId(run('battery', b, env('mumbai')), 'flood') && !byId(run('battery', b, env('mumbai')), 'sand'));
  assert.ok(byId(run('battery', b, env('dubai')), 'sand') && !byId(run('battery', b, env('dubai')), 'flood'));
  assert.ok(byId(run('drone', F.LABS.drone.presets.camera.d, env('leh')), 'altitude'));
  assert.ok(byId(run('vehicle', F.LABS.vehicle.presets.hatch.d, env('la paz')), 'altitude'));
});

test('flooded street follows the IEC 60529 water digit of the seal', () => {
  const b = Object.assign({}, F.LABS.battery.presets.scooter.d), m = env('mumbai');
  assert.strictEqual(byId(run('battery', b, m), 'flood').status, 'fail');              // air-cooled: IP54 by default
  assert.strictEqual(byId(run('battery', Object.assign({}, b, { seal: 'ip65' }), m), 'flood').status, 'warn');
  assert.strictEqual(byId(run('battery', Object.assign({}, b, { seal: 'ip67' }), m), 'flood').status, 'ok');
  assert.strictEqual(F.evaluate('battery', Object.assign({}, b, { cooling: 'liquid' })).seal, 'ip67');
  assert.ok(F.evaluate('battery', Object.assign({}, b, { seal: 'ip67' })).cost > F.evaluate('battery', b).cost, 'sealing costs money');
});

test('cold start uses the place cold when it is colder than −20 °C', () => {
  const b = F.LABS.battery.presets.scooter.d;
  const std = byId(run('battery', b, {}), 'cold'), mos = byId(run('battery', b, env('moscow')), 'cold');
  assert.strictEqual(std.temp, -20); assert.strictEqual(mos.temp, -30);
  assert.ok(parseFloat(mos.headline) < parseFloat(std.headline), 'less capacity at −30 °C');
  assert.strictEqual(byId(run('battery', b, env('dubai')), 'cold').temp, -20, 'a warm place keeps the standard cold test');
});

test('altitude: thin air cuts an engine, not a motor; drones lose thrust margin', () => {
  const hatch = F.LABS.vehicle.presets.hatch.d, ev = F.LABS.vehicle.presets.scooter.d;
  assert.match(byId(run('vehicle', hatch, env('la paz')), 'altitude').headline, /engine makes \d+% power/);
  assert.match(byId(run('vehicle', ev, env('la paz')), 'altitude').headline, /no power loss/);
  const d = F.LABS.drone.presets.dubai.d, sea = F.evaluate('drone', d);
  const high = byId(run('drone', d, { alt: 3600, hot: 25 }), 'altitude');
  assert.ok(/thrust\/weight/.test(high.headline) && parseFloat(high.headline.split('thrust/weight ')[1]) < sea.perf(1.225, sea.vnom, sea.W).Tmax / sea.W);
});

test('sandstorm: clogged filters heat an air-cooled pack more; a sealed liquid loop is unaffected', () => {
  const air = F.LABS.battery.presets.scooter.d, a = run('battery', air, env('dubai')), t = byId(a, 'sand');
  const k = Math.pow(F.A.dustFlow, F.A.flowExp), I = a.R.contKw * 1000 / a.R.vnom;
  assert.ok(Math.abs(t.temp - a.R.heatAt(I, 1800, 50, k).t) < 1e-9 && t.temp > a.R.heatAt(I, 1800, 50).t);
  assert.match(byId(run('battery', Object.assign({}, air, { cooling: 'liquid' }), env('dubai')), 'sand').headline, /Sealed/);
});

test('headwind: drag grows with (v + w)², so range falls by the extra drag energy', () => {
  const d = F.LABS.vehicle.presets.scooter.d, e = env('dubai'), a = run('vehicle', d, e), t = byId(a, 'wind');
  const v = a.R.body.vr / 3.6, w = e.wind, extra = 0.5 * 1.225 * a.R.cda * ((v + w) ** 2 - v * v);
  const expect = a.R.range * a.R.whkm / (a.R.whkm + extra / 3.6 / 0.88);
  assert.ok(Math.abs(t.range - expect) / expect < 0.02 && /Shamal/.test(t.headline));
  assert.strictEqual(byId(run('drone', F.LABS.drone.presets.camera.d, { wind: 40 }), 'wind').status, 'fail');
  assert.ok(byId(run('drone', F.LABS.drone.presets.dubai.d, e), 'gust').gust > byId(run('drone', F.LABS.drone.presets.dubai.d, {}), 'gust').gust);
});

test('fleet: any region, its currency and prices; petrol designs are refused', () => {
  const d = F.LABS.vehicle.presets.dubai.d, R = F.evaluate('vehicle', d);
  const f = F.fleet(d, Object.assign({}, F.PRICES.delhi, { riders: 10, kmDay: 100, days: 300 }));
  assert.strictEqual(f.inp.cur, 'INR');
  assert.ok(Math.abs(f.evYear - 10 * 300 * 100 * R.whkm / 1000 / F.A.chargerEff * F.PRICES.delhi.kwh) < 1e-6);
  assert.strictEqual(f.windRange, null, 'no wind given, no windy-day range');
  assert.ok(F.fleet(d, {}, env('dubai')).windRange < R.range);
  assert.strictEqual(F.fleet(F.LABS.vehicle.presets.bullet.d).ok, false);
  for (const p of Object.values(F.PRICES)) assert.ok(p.src.length > 30 && p.asOf, p.where);
});

test('agent: any named place brings its tests and says why', () => {
  const m = F.Agent.parseGoal('Design a battery pack for Mumbai delivery scooters, 100 km a day');
  assert.ok(m.env.rain && m.env.where === 'Mumbai');
  const d = F.Agent.parseGoal('Design a battery pack for Dubai delivery scooters: 150 km a day, under $800');
  assert.ok(d.env.sand && d.env.wind === 13 && d.assumptions.some(a => /Shamal/.test(a)));
  assert.ok(F.Agent.FIXES.battery.sand && F.Agent.FIXES.battery.flood && F.Agent.FIXES.vehicle.wind && F.Agent.FIXES.drone.wind && F.Agent.FIXES.drone.altitude);
});

test('page: a climate picker (not a single place), the fleet panel, 44 px controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'forge', 'index.html'), 'utf8');
  assert.ok(/id="climate"/.test(html) && !/btnDubai/.test(html) && /id="fleetBox"/.test(html) && /min-height:44px/.test(html));
  for (const f of ['forge/forge-core.js', 'forge/forge.js', 'forge/agent-core.js', 'forge/drone-core.js'])
    assert.ok(!/Himalayan|Rajasthan|Ghat|DUBAI/.test(fs.readFileSync(path.join(__dirname, '..', '..', 'web', f), 'utf8')), f);
});
