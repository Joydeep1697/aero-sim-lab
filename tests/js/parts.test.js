// VEDA Design Phase 4: parts library, real-parts matching and the build pack.
// Run: node --test tests/js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js');
const Parts = require('../../web/parts/parts-core.js');
const BP = require('../../web/parts/buildpack-core.js');
const LIB = require('../../web/parts/parts.json');
const ix = Parts.index(LIB);
const near = (x, ref, tol = 0.15) => Math.abs(x / ref - 1) <= tol;
const LABS = ['battery', 'engine', 'vehicle', 'drone'];
const presets = () => LABS.flatMap(lab => Object.entries(F.LABS[lab].presets).map(([k, p]) => ({ lab, k, d: p.d, name: p.name })));

/* ---------------- the library itself ---------------- */
test('every part has a unique id, a category, a source and a confidence level', () => {
  const ids = new Set();
  for (const p of LIB.parts) {
    assert.ok(p.id && !ids.has(p.id), 'duplicate or missing id ' + p.id); ids.add(p.id);
    assert.ok(p.cat && p.mfr && p.pn && p.name, p.id);
    assert.ok(['datasheet', 'typical', 'estimate'].includes(p.conf), p.id + ' conf');
    assert.ok(typeof p.source === 'string' && p.source.length > 10, p.id + ' source');
    const price = p.usd ?? p.usdPerM ?? p.usdPair ?? p.usdBase;
    assert.ok(price > 0, p.id + ' price');
  }
  assert.ok(LIB.fx.inrPerUsd > 50 && LIB.fx.inrPerUsd < 150);
});
test('cells carry the datasheet values the pack maths needs', () => {
  for (const c of ix.by.cell) {
    for (const k of ['v', 'vmax', 'vmin', 'ah', 'g', 'contA', 'peakA', 'usd']) assert.ok(c[k] > 0, `${c.id}.${k}`);
    assert.ok(c.vmax > c.v && c.v > c.vmin, c.id + ' voltages');
    assert.ok(c.peakA >= c.contA, c.id + ' currents');
    assert.ok(c.box || (c.dia > 0 && c.len > 0), c.id + ' dimensions');
    const whkg = c.v * c.ah / (c.g / 1000);
    assert.ok(whkg > 80 && whkg < 300, `${c.id}: ${whkg.toFixed(0)} Wh/kg is not a real cell`);
  }
});
test('a well-known cell matches its datasheet (Samsung 50E: 4.9 Ah, 9.8 A, about 69 g)', () => {
  const c = LIB.parts.find(p => p.id === 'samsung-50e');
  assert.equal(c.ah, 4.9); assert.equal(c.contA, 9.8); assert.ok(near(c.g, 69, 0.03)); assert.equal(c.conf, 'datasheet');
});

/* ---------------- real reference designs ---------------- */
test('reference: 48 V e-bike pack 13S4P from 18650 cells (about 0.63 kWh, 2.6 kg of cells)', () => {
  const o = Parts.cellOptions(ix, { chem: 'nmc', format: 'c18650', vnom: 46.8, ah: 13.4, needKw: 0.75 })[0];
  assert.equal(o.s, 13); assert.equal(o.p, 4); assert.equal(o.c.format, 'c18650');
  assert.ok(near(o.kwh, 0.63), o.kwh); assert.ok(near(o.kg, 2.6), o.kg);
  assert.ok(o.perCell <= o.c.contA, 'cells within their continuous rating');
});
test('reference: long-range EV pack, 96S 21700 (≈ 80 kWh; cells about two thirds of a 468 kg pack)', () => {
  const o = Parts.cellOptions(ix, { chem: 'nmc', format: 'c21700', vnom: 350, ah: 230, needKw: 150 })[0];
  assert.equal(o.s, 97); // 350 V / 3.6 V per cell
  assert.ok(near(o.kwh, 80), o.kwh);
  assert.ok(o.kg / 468 > 0.55 && o.kg / 468 < 0.75, o.kg);
  const pk = Parts.pick('battery', F.LABS.battery.presets.model3.d, F.evaluate('battery', F.LABS.battery.presets.model3.d), ix);
  assert.ok(pk.items.some(i => i.role === 'BMS' && /Orion/.test(i.pn)), 'automotive BMS for 96S');
  assert.ok(pk.items.some(i => i.role === 'Main contactors'), 'HV pack gets contactors');
});
test('reference: a Phantom-class camera quad maps to the parts such a drone really uses', () => {
  const d = F.LABS.drone.presets.camera.d, pk = Parts.pick('drone', d, F.evaluate('drone', d), ix);
  const pn = (role) => (pk.items.find(i => i.role === role) || {}).pn;
  assert.match(pn('Propellers'), /9450/);
  assert.match(pn('Flight battery'), /Phantom 4/);
  assert.match(pn('Motors'), /980/);
});
test('reference: a 750 W, 48 V drive picks a Bafang BBS02 mid-drive with its own controller', () => {
  const m = Parts.motorFor(ix, 750, 48);
  assert.equal(m.m.id, 'bafang-bbs02b'); assert.equal(m.fit, 'ok');
});

/* ---------------- matching rules ---------------- */
test('every preset of every lab gets a parts list with consistent totals', () => {
  for (const { lab, k, d } of presets()) {
    const R = F.evaluate(lab, d), pk = Parts.pick(lab, d, R, ix);
    const sum = pk.items.reduce((a, i) => a + i.totalUsd, 0);
    assert.ok(Math.abs(sum - pk.totalUsd) <= 1, `${lab}/${k} total`);
    assert.ok(['ok', 'warn', 'fail'].includes(pk.verdict), `${lab}/${k}`);
    for (const i of pk.items) assert.ok(Number.isFinite(i.totalUsd) && i.totalUsd >= 0 && ['ok', 'warn', 'fail'].includes(i.fit), `${lab}/${k} ${i.role}`);
    for (const c of pk.checks) assert.ok(c.name && c.detail && ['ok', 'warn', 'fail'].includes(c.status), `${lab}/${k} ${c.name}`);
  }
});
test('honest gaps: unbuyable cells, car-sized motors and engines are flagged, never passed', () => {
  const bus = F.LABS.battery.presets.bus.d, pkB = Parts.pick('battery', bus, F.evaluate('battery', bus), ix);
  assert.equal(pkB.verdict, 'fail'); assert.match(pkB.checks[0].detail, /Sodium-ion/);
  const ev = F.LABS.engine.presets.ev.d, pkE = Parts.pick('engine', ev, F.evaluate('engine', ev), ix);
  assert.equal(pkE.verdict, 'fail');
  const ice = F.LABS.engine.presets.turbo.d, pkI = Parts.pick('engine', ice, F.evaluate('engine', ice), ix);
  assert.equal(pkI.items.length, 0); assert.equal(pkI.verdict, 'warn');
});
test('the parallel count is raised until the cells can deliver the peak power', () => {
  const o = Parts.cellOptions(ix, { chem: 'nmc', format: 'c18650', vnom: 50, ah: 3.4, needKw: 6 }).find(x => x.c.id === 'samsung-35e');
  assert.ok(o.p > o.pEnergy, 'p raised for current');
  assert.ok(o.perCell <= o.c.peakA);
});
test('BMS, fuse, wire and connector are sized for the pack current and voltage', () => {
  const b = Parts.bmsFor(ix, 'nmc', 13, 25); assert.ok(b && b.a >= 25 && b.p.sMax >= 13);
  const f = Parts.fuseFor(ix, 54.6, 25); assert.ok(f.a >= 31 && f.p.vMax >= 54.6);
  assert.ok(Parts.wireFor(ix, 60).amps >= 60);
  const c = Parts.connFor(ix, 120, 400); assert.ok(c.amps >= 120 && c.vMax >= 400);
  assert.equal(Parts.bmsFor(ix, 'nmc', 300, 100), null, 'nothing manages 300 cells in series');
});
test('a 72 V scooter pack is not touch-safe and says so; a 48 V one needs no contactors', () => {
  const d = Object.assign({}, F.LABS.vehicle.presets.scooter.d), pk = Parts.pick('vehicle', d, F.evaluate('vehicle', d), ix);
  assert.ok(pk.checks.some(c => c.name === 'Voltage class' && c.status === 'warn'));
  assert.ok(!pk.items.some(i => /contactors/.test(i.role)), 'below 120 V: pre-charge and fuse, no contactors');
});
test('"Use these parts" snaps the design to the real parts, and a second pick has nothing left to change', () => {
  for (const [lab, k] of [['drone', 'camera'], ['drone', 'heavy'], ['battery', 'scooter'], ['vehicle', 'scooter']]) {
    const d0 = F.LABS[lab].presets[k].d, pk = Parts.pick(lab, d0, F.evaluate(lab, d0), ix);
    const d1 = Object.assign({}, d0, Parts.snapChanges(d0, pk.snap));
    const pk2 = Parts.pick(lab, d1, F.evaluate(lab, d1), ix);
    assert.deepEqual(Parts.snapChanges(d1, pk2.snap), {}, `${lab}/${k} not stable: ${JSON.stringify(Parts.snapChanges(d1, pk2.snap))}`);
  }
});
test('a part that does not fit is never snapped into the design', () => {
  const d = F.LABS.drone.presets.taxi.d, pk = Parts.pick('drone', d, F.evaluate('drone', d), ix);
  const ch = Parts.snapChanges(d, pk.snap);
  assert.ok(!('propD' in ch) && !('kv' in ch), JSON.stringify(ch));
});

/* ---------------- build pack ---------------- */
const ctxFor = (lab, k, env = { hot: 50 }) => {
  const d = F.LABS[lab].presets[k].d, R = F.evaluate(lab, d);
  return { lab, labName: F.LABS[lab].name, title: F.LABS[lab].presets[k].name, d, R, pick: Parts.pick(lab, d, R, ix), tests: F.runTests(lab, d, R, env), env, checks: R.checks, metrics: [{ key: 'x', label: 'X', value: 1, text: '1' }], params: [{ label: 'P', text: 'v' }], date: '2026-12-04' };
};
test('the build pack has a spec sheet, BOM, wiring, test plan, CAD and design JSON, all labelled concept estimate', () => {
  for (const [lab, k] of [['battery', 'scooter'], ['drone', 'camera'], ['vehicle', 'scooter'], ['engine', 'hub']]) {
    const files = BP.files(ctxFor(lab, k)), names = files.map(f => f.name).join(' ');
    for (const part of ['spec-sheet.html', 'bom.csv', 'wiring.svg', 'test-plan.txt', 'cad.py', 'design.json']) assert.ok(names.includes(part), `${lab}/${k} missing ${part}`);
    const sheet = files[0].text;
    assert.match(sheet, /CONCEPT ESTIMATE/); assert.match(sheet, /Safety/); assert.match(sheet, /electrocution/);
    const svg = files.find(f => f.name.endsWith('.svg')).text;
    assert.match(svg, /^<svg[\s\S]*<\/svg>$/); assert.equal((svg.match(/<g>/g) || []).length, (svg.match(/<\/g>/g) || []).length);
    const json = JSON.parse(files.find(f => f.name.endsWith('.json')).text);
    assert.equal(json.schema, 'veda-design/1'); assert.equal(json.fidelity, 'concept estimate'); assert.equal(json.verification.status, 'not verified');
    assert.ok(!/Part"/.test(JSON.stringify(json.parts.real)), 'no raw library objects in the JSON');
  }
});
test('BOM rows all have the same number of columns, and the total matches the parts', () => {
  const ctx = ctxFor('battery', 'scooter'), csv = BP.bomCsv(ctx);
  const parse = (line) => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  const rows = csv.replace(/^﻿/, '').trim().split('\r\n').map(parse);
  assert.ok(rows.every(r => r.length === rows[0].length), 'ragged CSV');
  assert.equal(rows.length, ctx.pick.items.length + 2);
  assert.equal(+rows[rows.length - 1][7], ctx.pick.totalUsd);
});
test('the test plan carries the mission climate, the predictions and the Phase 6 log format', () => {
  const plan = BP.testPlan(ctxFor('battery', 'scooter'));
  assert.match(plan, /heat tests at 50 °C/); assert.match(plan, /time_s, temp_C, voltage_V, current_A/);
  assert.match(plan, /Desert fast charge: Peak cell temperature/); assert.match(plan, /SAFETY FIRST/);
});
test('no AI provider names in anything the build pack writes', () => {
  for (const { lab, k } of presets()) for (const f of BP.files(ctxFor(lab, k))) assert.doesNotMatch(f.text, /claude|anthropic|groq|openai|gpt-|llama/i, `${lab}/${k} ${f.name}`);
});
test('zip: valid stored archive with correct CRCs', () => {
  assert.equal(BP.crc32(new TextEncoder().encode('hello')), 0x3610a686);
  const files = [{ name: 'a.txt', text: 'hello' }, { name: 'b/ü.txt', text: 'wörld' }], z = BP.zip(files), dv = new DataView(z.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  const end = z.length - 22; assert.equal(dv.getUint32(end, true), 0x06054b50); assert.equal(dv.getUint16(end + 10, true), 2);
  assert.equal(dv.getUint32(14, true), 0x3610a686);
  assert.equal(new TextDecoder().decode(z.slice(30 + 5, 30 + 5 + 5)), 'hello');
});

/* ---------------- CAD scripts actually run (against a CadQuery stand-in) ---------------- */
const PY = ['python3', 'python'].find(c => { try { return cp.spawnSync(c, ['--version']).status === 0; } catch (e) { return false; } });
test('every CAD script runs and writes a STEP file', { skip: !PY && 'no python found' }, () => {
  const stub = path.join(__dirname, 'fixtures', 'cadquery_stub');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veda-cad-'));
  let n = 0;
  for (const { lab, k } of presets()) {
    const cad = BP.cadScript(ctxFor(lab, k)); if (!cad) continue;
    const file = path.join(dir, `${lab}-${k}.py`); fs.writeFileSync(file, cad);
    const r = cp.spawnSync(PY, ['-I', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); sys.argv = sys.argv[1:]; exec(compile(open(sys.argv[1]).read(), sys.argv[1], "exec"))', stub, file], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, `${lab}/${k}: ${r.stderr}`);
    assert.match(r.stdout, /wrote .*\.step/, `${lab}/${k}`);
    n++;
  }
  const steps = fs.readdirSync(dir).filter(f => f.endsWith('.step'));
  assert.equal(steps.length, n); assert.ok(n >= 15, `${n} CAD scripts`);
});
