// Drone Lab physics: BEMT port vs aerolab/rotor.py, prop calibration, two real reference drones (±15 %, per CLAUDE.md),
// stress tests, the battery + motor link, the plugin interface and offline routing.
// Run: node --test "tests/js/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../web/forge/drone-core.js');
const Labs = require('../../web/shared/lab-api.js');
const Offline = require('../../web/shared/offline-parser.js');
require('../../web/labs/battery.js'); require('../../web/labs/engine.js');
const drone = require('../../web/labs/drone.js');
const D = F.Drone, IN = 0.0254;

const within = (got, want, tol = 0.15) => Math.abs(got - want) / want <= tol;
const ref = (name, got, want, tol) => assert.ok(within(got, want, tol), `${name}: model ${got.toFixed(2)} vs reference ${want} (more than ±${(tol || 0.15) * 100} % off)`);
const preset = (k, extra) => Object.assign({}, F.LABS.drone.presets[k].d, extra || {});
const ev = (d) => F.evaluate('drone', d);

test('BEMT port matches aerolab/rotor.py (9.4x5 prop at 7344 rpm: 3.38 N, 27.7 W, FM 0.678)', () => {
  const s = D.bemtSolve(D.propRotor(9.4 * IN, 5 * IN), 7344);
  ref('thrust N', s.thrust, 3.38, 0.02); ref('power W', s.power, 27.7, 0.02); ref('figure of merit', s.FM, 0.678, 0.02);
});
test('BEMT port matches aerolab/rotor.py (21x7 prop at 3848 rpm: 15.5 N, 114.6 W)', () => {
  const s = D.bemtSolve(D.propRotor(21 * IN, 7 * IN), 3848);
  ref('thrust N', s.thrust, 15.5, 0.02); ref('power W', s.power, 114.6, 0.02);
});
test('prop calibration: 10x4.7 static CT ≈ 0.11, CP ≈ 0.044 (measured, UIUC propeller database)', () => {
  const c = D.hoverCoeffs(10, 4.7, 2), k = Math.PI ** 3 / 4;            // rotor CT/CP -> per-rev (n, D) coefficients
  ref('CT', c.CT * k, 0.11); ref('CP', c.CP * Math.PI ** 4 / 4, 0.044);
});
test('reference: Phantom 4 class camera quad ≈ 1.38 kg, 28 min', () => {
  const R = ev(preset('camera'));
  ref('take-off mass kg', R.mass, 1.38); ref('hover time min', R.enduranceMin, 28);
});
test('reference: Matrice 600 Pro class hexa ≈ 9.5 kg, 32 min empty, 16 min with 6 kg', () => {
  const R = ev(preset('heavy')), R6 = ev(preset('heavy', { payload: 6 }));
  ref('take-off mass kg', R.mass, 9.5); ref('hover time min', R.enduranceMin, 32); ref('hover time with 6 kg', R6.enduranceMin, 16);
});

test('every drone preset evaluates and runs every stress test', () => {
  for (const [key, p] of Object.entries(F.LABS.drone.presets)) {
    const R = ev(p.d);
    assert.ok(['ok', 'warn', 'fail'].includes(R.verdict), `${key}: verdict ${R.verdict}`);
    for (const [k] of F.LABS.drone.metricsFor(p.d)) assert.ok(Number.isFinite(R[k]), `${key}.${k} = ${R[k]}`);
    const T = F.runTests('drone', p.d, R);
    assert.equal(T.length, 5);
    for (const t of T) assert.ok(['ok', 'warn', 'fail'].includes(t.status) && t.headline, `${key}/${t.id}`);
  }
});
test('hover physics: more weight costs power as T^1.5; hot Dubai air cuts thrust', () => {
  const a = ev(preset('heavy')), b = ev(preset('heavy', { payload: 3 }));
  const rotorW = (R) => R.hoverW - 5 - 0.5 * R.mass;
  ref('power ratio', rotorW(b) / rotorW(a), (b.mass / a.mass) ** 1.5, 0.01);
  const hot = F.runTests('drone', preset('heavy'), a).find(t => t.id === 'heat');
  assert.match(hot.headline, /thrust\/weight (\d|\.)+/);
  const twHot = +hot.headline.match(/thrust\/weight ([\d.]+)/)[1];
  assert.ok(twHot < a.tw, `hot ${twHot} vs standard ${a.tw}`);
});
test('honest failures: a too-heavy drone cannot lift itself, overlapping props fail, a quad does not survive a motor failure', () => {
  const heavy = ev(preset('camera', { payload: 20 }));
  assert.equal(heavy.checks[0].status, 'fail'); assert.equal(heavy.enduranceMin, 0);
  const overlap = ev(preset('camera', { propD: 14 }));
  assert.equal(overlap.checks.find(c => c.name === 'Prop clearance').status, 'fail');
  const quad = F.runTests('drone', preset('camera'), ev(preset('camera'))).find(t => t.id === 'motorfail');
  assert.equal(quad.status, 'fail');
  const hexa = F.runTests('drone', preset('heavy'), ev(preset('heavy'))).find(t => t.id === 'motorfail');
  assert.notEqual(hexa.status, 'fail', hexa.headline);
});
test('arm bending: thinner wall, lower safety factor; printed nylon arms snap at 3 g on a heavy hexa', () => {
  const thick = ev(preset('heavy')), thin = ev(preset('heavy', { armWall: 0.5 }));
  assert.ok(thin.armSF3 < thick.armSF3);
  const nylon = preset('heavy', { armMat: 'nylon', armD: 12, armWall: 1 });
  assert.equal(F.runTests('drone', nylon, ev(nylon)).find(t => t.id === 'arm').status, 'fail');
});
test('VTOL quad-plane: cruise beats hover (longer flight than a pure hover), and wing span switches to VTOL', () => {
  const R = ev(preset('mapper'));
  assert.ok(R.enduranceMin > R.hoverMin * 1.5, `${R.enduranceMin} vs hover ${R.hoverMin}`);
  assert.ok(R.ld > 8 && R.ld < 20, `L/D ${R.ld}`);
  const r = Labs.applyParams(drone, preset('camera'), { span: 3 });
  assert.equal(r.d.config, 'vtol'); assert.deepEqual(r.changed, ['span', 'config']);
});

test('drone plugin meets the lab interface and its tools work', () => {
  assert.deepEqual(Labs.check(drone), []);
  assert.equal(Labs.get('drone'), drone);
  const r = drone.mahForMinutes(preset('camera'), 20);
  assert.ok(r.found && ev(preset('camera', { mah: r.mah })).enduranceMin >= 20);
  assert.ok(r.mah < 5870, 'needs less than the stock pack for 20 min');
  const far = drone.mahForMinutes(preset('camera'), 300);
  assert.equal(far.found, false, 'battery weight limits flight time');
  const c = drone.curve(preset('heavy'), ev(preset('heavy')));
  assert.ok(c.series[0].pts.length > 5 && c.series[0].pts[0][1] > c.series[0].pts.at(-1)[1], 'flight time falls with payload');
});
test('cross-lab link: Battery Lab pack + Engine Lab motor build the drone', () => {
  const bd = Labs.get('battery').presets.scooter.d, ed = Labs.get('engine').presets.hub.d;
  const B = Labs.evaluate(Labs.get('battery'), bd), E = Labs.evaluate(Labs.get('engine'), ed);
  const { changes, notes } = D.droneFromParts(preset('heavy'), bd, B, ed, E);
  assert.equal(changes.chem, 'liion'); assert.equal(changes.cells, bd.s);
  ref('mAh', changes.mah, B.ah * 1000, 0.01);
  ref('motor W', changes.motorW, E.peakKw * 1000, 0.01);
  assert.equal(changes.kv, Math.round(ed.maxRpm / ed.bus / 5) * 5);
  const ice = D.droneFromParts(preset('heavy'), bd, B, Labs.get('engine').presets.turbo.d, Labs.evaluate(Labs.get('engine'), Labs.get('engine').presets.turbo.d));
  assert.equal(ice.changes.motorW, undefined); assert.match(ice.notes.join(' '), /combustion engine/);
});
test('explorer keeps the mission (type and payload) fixed; optimize is deterministic', () => {
  const base = preset('dubai'), ex = F.explore('drone', base, 300, 'cost', 'enduranceMin', { seed: 3 });
  assert.ok(ex.points.every(p => p.d.config === 'octo' && p.d.payload === 5));
  const cons = [{ key: 'enduranceMin', op: '>=', value: 20 }];
  const a = F.optimize('drone', base, 'cost', cons, 1500, 11), b = F.optimize('drone', base, 'cost', cons, 1500, 11);
  assert.ok(a.best, 'found a design'); assert.equal(a.best.x, b.best.x);
  const R = ev(a.best.d); assert.ok(R.enduranceMin >= 20 && R.verdict !== 'fail');
});
test('offline vocabulary and routing: drone words go to the Drone Lab, not the aircraft studio', () => {
  assert.deepEqual(Offline.matchParams(drone, '18 inch props').changes, { propD: 18 });
  assert.deepEqual(Offline.matchParams(drone, 'pitch 6.5').changes, { propP: 6.5 });
  assert.deepEqual(Offline.matchParams(drone, 'make it a hexacopter').changes, { config: 'hexa' });
  assert.deepEqual(Offline.matchParams(drone, 'use a 6s lipo').changes, { chem: 'lipo', cells: 6 });
  assert.deepEqual(Offline.matchParams(drone, 'carry 3 kg').changes, { payload: 3 });
  assert.equal(Offline.labFor('a VTOL drone with a 3 m wing'), 'drone');
  assert.equal(Offline.labFor('octocopter for crop spraying'), 'drone');
  const labs = ['battery', 'engine', 'vehicle', 'drone'].map(Labs.get).filter(Boolean);
  assert.equal(Offline.pickLab('make it a quad-plane', 'battery', labs), 'drone');
});
test('mission search starts from every preset: a 5 kg, 25 min delivery drone is found and passes every check', () => {
  const cons = [{ key: 'enduranceMin', op: '>=', value: 25 }];
  const r = D.designMission({ payload: 5 }, 'cost', cons, 600, 7);
  assert.ok(r.best, `none found in ${r.tried}`);
  const R = ev(r.best.d);
  assert.equal(r.best.d.payload, 5); assert.ok(R.enduranceMin >= 25); assert.notEqual(R.verdict, 'fail');
  assert.notEqual(r.best.d.config, 'vtol', 'quad-planes only when range is asked for');
  assert.deepEqual(D.designMission({ payload: 5 }, 'cost', cons, 600, 7).best.d, r.best.d, 'deterministic');
});
test('mission search holds a requested wing span fixed (VTOL with a 3 m wing, 100 km)', () => {
  const r = D.designMission({ payload: 1, config: 'vtol', span: 3 }, 'cost', [{ key: 'rangeKm', op: '>=', value: 100 }], 600, 9);
  assert.ok(r.best, 'found'); assert.equal(r.best.d.span, 3); assert.equal(r.best.d.config, 'vtol');
  assert.ok(ev(r.best.d).rangeKm >= 100);
});

// Disc VTOL ("UFO-style"): plain ducted-fan physics, labelled limits, only when asked for.
require('../../web/forge/agent-core.js');
test('disc VTOL: ducts add thrust per watt, cost mass, and slow it down in forward flight', () => {
  const ufo = F.LABS.drone.presets.ufo.d, R = F.evaluate('drone', ufo);
  assert.ok(R.duct && R.discD > ufo.frame && R.ductKg > 0 && R.shellKg > 0);
  // the same fans without ducts (as an octocopter) need more hover power for the same weight
  const open = F.evaluate('drone', Object.assign({}, ufo, { config: 'octo' }));
  const perW = (X) => X.W / X.hoverW;
  assert.ok(perW(R) > perW(open) * 1.0, 'ducts lift more per watt even after their own mass');
  assert.ok(R.vmax < open.vmax * 0.6, `ram drag and a smaller tilt make the disc slower: ${R.vmax} vs ${open.vmax} km/h`);
  const side = R.checks.find(c => c.name === 'Disc in sideways air');
  assert.strictEqual(side.status, 'warn'); assert.match(side.detail, /Avrocar/);
  assert.ok(F.SOURCES.DUCT && F.SOURCES.DUCT.conf === 'estimate');
});

test('the agent builds a disc only when the sentence asks for a UFO or saucer', () => {
  const A = F.Agent;
  const ufo = A.runAll('Design a UFO-style flying saucer that carries 2 kg across Dubai in 50 °C summers, with the longest flight time, under $6000.', { n: 200, seed: 7 });
  assert.strictEqual(ufo.result.lab, 'drone'); assert.strictEqual(ufo.result.winner.d.config, 'saucer');
  const plain = A.runAll('Design a delivery drone that carries 3 kg for 20 minutes under $3000.', { n: 200, seed: 7 });
  assert.notStrictEqual(plain.result.winner.d.config, 'saucer');
  assert.notStrictEqual(F.Drone.designMission({ payload: 2 }, 'enduranceMin', [], 200, 3).best.d.config, 'saucer');
});
