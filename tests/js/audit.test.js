// Checks from the "remove anything hardcoded" audit: one climate table, checks that can fail, no invented fallbacks.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const Parts = require('../../web/parts/parts-core.js');
const W = path.join(__dirname, '..', '..', 'web');

test('climate: one shared table; a typed temperature beats the place', () => {
  assert.deepStrictEqual(F.climateOf('stress test in Dubai'), { where: 'Dubai', hot: 50 });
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
