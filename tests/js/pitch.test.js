// Phase 7 pitch: every number comes from the models, the verified results or a cited source.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
global.Forge = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const F = global.Forge, C = require('../../web/shared/calib-core.js'), P = require('../../web/pitch/pitch-core.js');
const ROOT = path.join(__dirname, '..', '..'), W = path.join(ROOT, 'web');

test('every outside fact has a source link', () => {
  for (const [k, f] of Object.entries(P.FACTS)) assert.ok(/^https:\/\//.test(f.url) && f.src && f.text.length > 20, k);
});

test('the live agent run on the Dubai goal finds a design that passes', () => {
  const a = P.agentDemo(F, 1500);
  assert.ok(+String(a.tried).replace(/,/g, '') > 5000, a.tried);
  assert.ok(a.steps.find(s => s.step === 'retest').status === 'ok', JSON.stringify(a.steps));
  assert.ok(a.winner && !/No design/.test(a.winner), a.winner);
});

test('verified rows pair the concept number with the solver number', () => {
  const files = fs.readdirSync(path.join(W, 'verified')).filter(f => /^(battery|drone|vehicle)-/.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(W, 'verified', f), 'utf8')));
  const rows = P.validationRows(files);
  assert.ok(rows.filter(r => r.verified != null).length >= 10);
  assert.ok(rows.some(r => r.status === 'unsupported' && r.verified == null), 'unsupported cases are shown, not dropped');
  const cfd = P.cfdRow(JSON.parse(fs.readFileSync(path.join(W, 'verified', 'naca0012-cfd.json'), 'utf8')));
  assert.ok(Math.abs(cfd.diff) < 10);
  const s = P.simToReal(F, C, fs.readFileSync(path.join(W, 'verified', 'examples', 'scooter-ride-pybamm.csv'), 'utf8'));
  assert.ok(s.simulated && Math.abs(s.predicted - s.test) < 1);
});

test('pitch and demo name no AI provider and type no result numbers by hand', () => {
  const files = ['pitch/index.html', 'pitch/pitch.js', 'pitch/pitch-core.js'].map(f => fs.readFileSync(path.join(W, f), 'utf8'));
  const demo = fs.readFileSync(path.join(ROOT, 'tools', 'record_veda_demo.py'), 'utf8');
  for (const s of [...files, demo]) assert.ok(!/\b(claude|anthropic|groq|openai|gpt|llama|gemini)\b/i.test(s));
  assert.ok(!/328,000|within 4 %/.test(demo), 'the old unverified CFD claim is gone');
  assert.ok(/Safety/.test(files[0]), 'the pitch carries the hardware safety text');
});
