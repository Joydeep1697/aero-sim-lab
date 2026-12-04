// Phase 3: the autonomous design agent (web/forge/agent-core.js).
// Sentence -> plan; full loop (plan, explore, stress-test top 5, diagnose, fix, retest, verify, report);
// determinism; honesty (failures stay visible, impossible missions say so); fixes respect the targets.
// Run: node --test "tests/js/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
require('../../web/shared/offline-parser.js');
const F = require('../../web/forge/agent-core.js');
const A = F.Agent;

const DUBAI = 'Design a battery pack for Dubai delivery scooters: 50 °C summers, 150 km a day, under $800.';
const con = (req, key, op) => req.constraints.find(c => c.key === key && (!op || c.op === op));
const meets = (R, c) => c.op === '<=' ? R[c.key] <= c.value : R[c.key] >= c.value;
let dubaiRun = null;
const runDubai = () => dubaiRun || (dubaiRun = A.runAll(DUBAI, { seed: 7 }));

test('plan: the competition sentence becomes a mission', () => {
  const r = A.parseGoal(DUBAI);
  assert.equal(r.lab, 'battery');
  assert.equal(r.fixed.target, 'scooter');
  assert.equal(r.env.hot, 50);
  assert.equal(con(r, 'cost').value, 800);
  assert.equal(con(r, 'range').value, 150);
  assert.deepEqual([con(r, 'vnom', '>=').value, con(r, 'vnom', '<=').value], [40, 80]);   // a scooter controller voltage
  assert.ok(con(r, 'concept'), 'unproven cells are excluded unless asked for');
  assert.equal(r.objective, 'cycles', 'a delivery fleet is best served by the longest-lived pack');
  assert.ok(r.assumptions.some(a => /one full charge/.test(a)), '"a day" is stated as an assumption');
});

test('plan: other labs, currencies and climates', () => {
  const d = A.parseGoal('design a delivery drone that carries 5 kg for 25 minutes in Dubai');
  assert.equal(d.lab, 'drone'); assert.equal(d.fixed.payload, 5); assert.equal(con(d, 'enduranceMin').value, 25); assert.equal(d.env.hot, 50);
  const v = A.parseGoal('design an electric car with 400 km range and 0-100 in 5 s under $45000');
  assert.equal(v.lab, 'vehicle'); assert.equal(v.fixed.pt, 'ev'); assert.equal(v.fixed.body, 'sedan');
  assert.equal(con(v, 't100').value, 5); assert.equal(con(v, 'range').value, 400); assert.equal(con(v, 'cost').value, 45000); assert.equal(v.objective, 'cost');
  const m = A.parseGoal('design a 150 kW electric motor under 40 kg');
  assert.equal(m.lab, 'engine'); assert.equal(m.fixed.type, 'motor'); assert.equal(con(m, 'peakKw').value, 150); assert.equal(con(m, 'mass').value, 40);
  const aed = A.parseGoal('design a scooter battery with 100 km range under 3000 AED for a 45 °C summer');
  assert.ok(Math.abs(con(aed, 'cost').value - 3000 / 3.67) < 1, 'dirhams are converted to dollars'); assert.equal(aed.env.hot, 45);
  const q = A.parseGoal('design a quadcopter with a 3 m wing');
  assert.equal(q.fixed.config, 'quad'); assert.equal(q.fixed.span, 3);
});

test('isMission: one-sentence goals go to the agent, small edits do not', () => {
  assert.ok(A.isMission(DUBAI));
  assert.ok(A.isMission('build a hexacopter that carries 3 kg for 20 minutes'));
  assert.ok(!A.isMission('bore to 90'));
  assert.ok(!A.isMission('stress test'));
  assert.ok(!A.isMission('make it LFP'));
});

test('full loop on the Dubai scooter pack: 8 steps, thousands of designs, targets met, every 50 °C test passes', () => {
  const { events, result } = runDubai();
  const done = events.filter(e => e.state === 'done').map(e => e.step);
  assert.deepEqual(done, A.STEPS.map(s => s.id), 'every step reports, in order');
  for (const s of A.STEPS) assert.ok(events.findIndex(e => e.step === s.id && e.state === 'run') < events.findIndex(e => e.step === s.id && e.state === 'done'), s.id + ' starts before it finishes');
  assert.ok(result.tried >= 5000, `explored ${result.tried} designs`);
  assert.equal(events.find(e => e.step === 'stress' && e.state === 'done').data.cands.length, 5, 'stress-tests the top 5');
  assert.ok(result.ok, result.text);
  const R = F.evaluate('battery', result.winner.d);
  for (const c of result.req.constraints) assert.ok(meets(R, c), `winner meets ${c.key} ${c.op} ${c.value} (got ${R[c.key]})`);
  const tests = F.runTests('battery', result.winner.d, R, { hot: 50 });
  assert.ok(tests.every(t => t.status !== 'fail'), 'no stress test fails at 50 °C');
  assert.match(tests.find(t => t.id === 'desert').headline, /in 50 °C air/, 'the heat test runs at the mission climate, not the default 45 °C');
  assert.equal(result.fidelity, 'concept estimate');
  assert.match(result.text, /Concept estimate, not verified/);
  assert.ok(R.vnom >= 40 && R.vnom <= 80 && result.winner.d.chem !== 'ssb');
});

test('deterministic: the same sentence gives the same design', () => {
  const a = runDubai().result, b = A.runAll(DUBAI, { seed: 7 }).result;
  assert.deepEqual(a.winner.d, b.winner.d);
  assert.equal(a.text, b.text);
});

test('diagnose and fix: failures are explained, fixes never break a target, rejected fixes say why', () => {
  const { events, result } = A.runAll('design a delivery drone that carries 5 kg for 25 minutes in Dubai', { n: 700, seed: 7 });
  const stress = events.find(e => e.step === 'stress' && e.state === 'done');
  assert.ok(stress.data.cands.some(c => c.tests.some(t => t.status === 'fail')), 'the first designs break in the Dubai heat (honest starting point)');
  const diag = events.find(e => e.step === 'diagnose' && e.state === 'done');
  assert.ok(diag.lines.length > 0 && diag.lines.every(l => /Why: \S/.test(l)), 'every problem gets a cause in words');
  const fix = events.find(e => e.step === 'fix' && e.state === 'done').data;
  const kept = fix.flatMap(c => c.log.filter(e => e.kind === 'kept')), rejected = fix.flatMap(c => c.log.filter(e => e.kind === 'rejected'));
  assert.ok(kept.length > 0, 'at least one fix was kept');
  assert.ok(rejected.every(e => e.why && e.change), 'rolled-back fixes say what was tried and why it was refused');
  for (const c of result.candidates) assert.ok(c.after.filter(s => s === 'fail').length <= c.before.filter(s => s === 'fail').length, `#${c.i} got no worse`);
  const R = F.evaluate('drone', result.winner.d);
  for (const c of result.req.constraints) assert.ok(meets(R, c), `winner still meets ${c.key} ${c.op} ${c.value} (got ${R[c.key]})`);
  // anything left open is reported, never hidden
  const open = result.winner.tests.filter(t => t.status !== 'ok').map(t => t.name);
  for (const n of open) assert.ok(result.text.includes(n.charAt(0).toLowerCase() + n.slice(1)) || result.text.includes(n), `open issue "${n}" is in the report`);
});

test('honest when the mission is impossible: best attempt and the missed targets', () => {
  const { result } = A.runAll('design a quadcopter that carries 20 kg for 60 minutes under $500', { n: 300, seed: 7 });
  assert.equal(result.ok, false);
  assert.equal(result.relaxed, true);
  assert.match(result.text, /No design meets every target/);
  assert.match(result.text, /Missed targets: .*cost/);
});

test('a layout the user asked for is kept, and its limit is said plainly', () => {
  const { result } = A.runAll('design a quadcopter that carries 1 kg for 20 minutes', { n: 400, seed: 7 });
  assert.equal(result.winner.d.config, 'quad', 'the agent does not swap the quad the user asked for');
  const mf = result.winner.tests.find(t => t.id === 'motorfail');
  assert.equal(mf.status, 'fail', 'a quad cannot survive a motor failure: shown, not hidden');
  assert.match(result.text, /hexacopter or octocopter/);
});

test('without a fixed layout the agent may add rotors to survive a motor failure', () => {
  const quad = Object.assign({}, F.LABS.drone.presets.camera.d);
  const ctx = { req: { fixed: {}, objective: 'cost' }, env: {}, cons: [] };
  const R = F.evaluate('drone', quad), t = F.runTests('drone', quad, R).find(x => x.id === 'motorfail');
  const tries = A.FIXES.drone.motorfail.rules[0].tries(quad, R, t, ctx);
  assert.deepEqual(tries.map(x => x.config), ['hexa', 'octo']);
  assert.deepEqual(A.FIXES.drone.motorfail.rules[0].tries(quad, R, t, { req: { fixed: { config: 'quad' } } }), []);
});

test('stress tests accept the mission climate without changing their defaults', () => {
  const d = F.LABS.battery.presets.scooter.d, R = F.evaluate('battery', d);
  const std = F.runTests('battery', d, R), hot = F.runTests('battery', d, R, { hot: 50 });
  assert.match(std.find(t => t.id === 'desert').headline, /in 45 °C air/);
  assert.ok(hot.find(t => t.id === 'desert').temp > std.find(t => t.id === 'desert').temp);
  const dd = F.LABS.drone.presets.dubai.d, DR = F.evaluate('drone', dd);
  assert.equal(F.runTests('drone', dd, DR).find(t => t.id === 'heat').temp, F.runTests('drone', dd, DR, { hot: 40 }).find(t => t.id === 'heat').temp, 'drone heat never drops below its 50 °C case');
});
