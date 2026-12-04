// Checks from the "remove anything hardcoded" audit: one climate table, checks that can fail, no invented fallbacks.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const Parts = require('../../web/parts/parts-core.js');
const W = path.join(__dirname, '..', '..', 'web');

test('climate: one shared table; a typed temperature beats the place', () => {
  const dxb = F.climateOf('stress test in Dubai'); assert.ok(dxb.where === 'Dubai' && dxb.hot === 50 && dxb.sand && dxb.wind === 13);
  assert.strictEqual(F.climateOf('Kuwait delivery bikes').hot, 52);
  assert.strictEqual(F.climateOf('in Dubai at 47 °C').hot, 47);
  assert.deepStrictEqual(F.climateOf('a city scooter'), {});
  for (const f of ['forge/forge.js', 'forge/agent-core.js'])
    assert.ok(!/dubai\|abu dhabi/.test(fs.readFileSync(path.join(W, f), 'utf8')), f + ' keeps its own copy of the place list');
});

test('agent: a named place uses the table and says where the heat value came from', () => {
  const req = F.Agent.parseGoal('Design a battery pack for Kuwait delivery scooters, 100 km a day');
  assert.strictEqual(req.env.hot, 52);
  assert.ok(req.assumptions.some(a => /52 °C/.test(a) && /Kuwait/.test(a)), JSON.stringify(req.assumptions));
});

test('motor power-density check can fail (it used to always pass)', () => {
  const pd = (x) => F.LABS.engine.calc(Object.assign({}, F.LABS.engine.presets.ev.d, x)).checks.find(c => c.name === 'Power density');
  assert.strictEqual(pd({}).status, 'ok');                 // production EV motor, about 4.6 kW/kg
  assert.strictEqual(pd({ maxRpm: 40000 }).status, 'warn'); // past 8 kW/kg: aerospace territory
});

test('parts library must state its own exchange rate', () => {
  const lib = JSON.parse(fs.readFileSync(path.join(W, 'parts', 'parts.json'), 'utf8'));
  assert.strictEqual(Parts.index(lib).fx, lib.fx.inrPerUsd);
  assert.throws(() => Parts.index(Object.assign({}, lib, { fx: undefined })), /exchange rate/);
});

test('one cache stamp: the parts library reuses the forge.js stamp', () => {
  assert.ok(!/parts\.json\?v=\d/.test(fs.readFileSync(path.join(W, 'forge', 'forge.js'), 'utf8')));
});

test('every model table says where its numbers come from, with a confidence', () => {
  require('../../web/forge/drone-core.js');
  const tables = ['CHEM', 'FORMAT', 'COOL', 'FUEL', 'MOTOR', 'MAG', 'BODY', 'MAT'];
  for (const t of tables) assert.ok(F[t], t + ' is exported');
  for (const t of [...tables, 'ENCL', 'TARGET', 'BLOCK', 'COOLM', 'CLIMATES', 'CELLS', 'ARM', 'POLAR']) {
    const s = F.SOURCES[t];
    assert.ok(s && s.basis.length > 30 && ['datasheet', 'typical', 'estimate'].includes(s.conf), t);
  }
});

test('assumptions are named numbers the model really uses', () => {
  const b = F.basis('battery');
  assert.ok(b.assumptions.length >= 8 && b.sources.length >= 4);
  const cp = b.assumptions.find(a => /heat capacity/.test(a.label));
  assert.strictEqual(cp.value, F.CELL_CP);
  // change nothing else: the long-range EV reference stays within ±15% (80 kWh / 468 kg)
  const R = F.evaluate('battery', F.LABS.battery.presets.model3.d);
  assert.ok(Math.abs(R.kwh / 80 - 1) < 0.15 && Math.abs(R.packKg / 468 - 1) < 0.15);
  assert.match(F.basisText('vehicle'), /mid-wheelbase/);
});

test('aircraft studio: no static thrust and no booster is a failure, never a pass', () => {
  const A = require('../../web/studio/core.js');
  const d = A.clone(A.PRESETS.hypersonic); d.eng = Object.assign({}, d.eng, { type: 'scramjet', boost: true });
  const R = A.analyse(d), launch = R.checks.find(c => /Launch/.test(c.label));
  assert.strictEqual(R.selfTO, false);
  assert.ok(launch && launch.state !== 'ok', 'a 75 t drop mass is more than a B-52 can carry');
  d.eng.boost = false;
  assert.ok(A.analyse(d).checks.some(c => c.state === 'fail' && /standing still/.test(c.label)));
  const src = fs.readFileSync(path.join(W, 'studio', 'inside.js'), 'utf8');
  assert.ok(/state: d\.eng\.boost \? 'ok' : 'fail'/.test(src));
});

test('agent heat margin comes from one constant, also in its sentences', () => {
  const src = fs.readFileSync(path.join(W, 'forge', 'agent-core.js'), 'utf8');
  assert.ok(!/\b5 °C more heat/.test(src) && !/\(env\.hot \|\| 45\)/.test(src));
  assert.ok(/`The winner holds up[^`]*\$\{HEAT_CHECK\.margin\}/.test(src), 'the summary is a template string, so the margin is filled in');
});
