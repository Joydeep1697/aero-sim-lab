// Assurance: standards pre-check, DFMEA and model credibility. A screen, never a certificate; failing checks stay visible.
const test = require('node:test'), assert = require('node:assert');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/drone-core.js'); require('../../web/forge/agent-core.js');
const As = require('../../web/shared/assurance-core.js'), BP = require('../../web/parts/buildpack-core.js');
const { buildCtx } = require('../../tools/export_buildpacks.js');
const env = (k) => F.Agent.missionEnv(F.place(k));
const rows = (p, std) => p.rows.filter(x => x.std === std);

test('every standard row cites a source with a URL; statuses come from a fixed list', () => {
  for (const [lab, k] of [['battery', 'scooter'], ['battery', 'model3'], ['vehicle', 'dubai'], ['drone', 'camera'], ['engine', Object.keys(F.LABS.engine.presets)[0]]]) {
    const p = As.precheck(buildCtx(lab, k, env('dubai')));
    assert.ok(p.rows.length > 3, `${lab}/${k}`);
    for (const x of p.rows) { assert.ok(As.STATUS[x.status], x.status); assert.ok(/^https:\/\//.test(As.STANDARDS[x.std].url)); assert.ok(x.how.length > 3, x.item); }
    assert.match(p.disclaimer, /not certification/);
  }
});

test('a scooter pack gets UN 38.3 and the light-EV standards; a car pack gets UN R100 / GB 38031 instead', () => {
  const s = As.precheck(buildCtx('battery', 'scooter', {})), c = As.precheck(buildCtx('battery', 'model3', {}));
  assert.ok(rows(s, 'un383').length && rows(s, 'ais156').length && rows(s, 'lev').length && !rows(s, 'r100').length);
  assert.ok(rows(c, 'un383').length && rows(c, 'r100').length && !rows(c, 'ais156').length);
  // propagation on a car pack is never "likely" from a lumped model alone
  assert.notStrictEqual(rows(c, 'r100')[0].status, 'likely');
});

test('the screen follows the design: an IP54 pack fails immersion in Mumbai, an IP67 one is likely to pass', () => {
  const base = buildCtx('battery', 'scooter', env('mumbai'));
  const ip54 = As.precheck(base), w54 = ip54.rows.find(x => x.std === 'lev' && /water/i.test(x.item));
  assert.strictEqual(w54.status, 'fail');
  const d = Object.assign({}, base.d, { seal: 'ip67' }), R = F.evaluate('battery', d);
  const ip67 = As.precheck(Object.assign({}, base, { d, R, tests: F.runTests('battery', d, R, base.env) }));
  assert.strictEqual(ip67.rows.find(x => x.std === 'lev' && /water/i.test(x.item)).status, 'likely');
});

test('without a BMS and fuse in the parts list, short-circuit and overcharge show as missing', () => {
  const ctx = buildCtx('battery', 'scooter', {}), bare = Object.assign({}, ctx, { pick: { items: [] } });
  const p = As.precheck(bare);
  assert.strictEqual(p.rows.find(x => /T5/.test(x.item)).status, 'missing');
  assert.strictEqual(p.rows.find(x => /T7/.test(x.item)).status, 'missing');
  assert.strictEqual(As.precheck(ctx).rows.find(x => /T5/.test(x.item)).status, 'likely');
});

test('climate decides which MIL-STD-810H methods appear; a quad fails the motor-failure rule', () => {
  const dub = As.precheck(buildCtx('battery', 'scooter', env('dubai'))), lon = As.precheck(buildCtx('battery', 'scooter', env('london')));
  assert.ok(dub.rows.some(x => /510 Sand/.test(x.item)) && !lon.rows.some(x => /510 Sand/.test(x.item)));
  const quad = As.precheck(buildCtx('drone', 'camera', {}));
  assert.strictEqual(quad.rows.find(x => /motor failure/.test(x.item)).status, 'fail');
});

test('DFMEA: one row per stress test, ratings 1–10, a failing safety test is high priority', () => {
  const ctx = buildCtx('battery', 'scooter', env('mumbai')); ctx.fixes = F.Agent.FIXES.battery;
  const f = As.dfmea(ctx);
  assert.strictEqual(f.rows.length, ctx.tests.length);
  for (const x of f.rows) for (const k of ['S', 'O', 'D']) assert.ok(x[k] >= 1 && x[k] <= 10);
  const flood = f.rows.find(x => x.mode === 'Flooded street');
  assert.strictEqual(flood.AP, 'H'); assert.match(flood.action, /^Try:/);
  assert.match(f.note, /not the AIAG & VDA AP table/);
  // a solver-verified check is easier to detect than a concept-only one
  const verified = buildCtx('battery', 'scooter', {}); assert.ok(verified.verified, 'scooter preset has verified results');
  assert.ok(As.dfmea(verified).rows.some(x => x.D === 3));
});

test('credibility: eight NASA-STD-7009A factors, levels 0–4, honest about the gaps', () => {
  const c = As.credibility(Object.assign(buildCtx('battery', 'dubai', env('dubai')), { Forge: F }));
  assert.deepStrictEqual(c.factors.map(x => x.factor), ['Verification', 'Validation', 'Input pedigree', 'Results uncertainty', 'Results robustness', 'Use history', 'M&S management', 'People qualification and review']);
  for (const x of c.factors) assert.ok(x.level >= 0 && x.level <= 4);
  assert.strictEqual(c.factors.find(x => x.factor === 'Use history').level, 0);
  assert.match(c.note, /not an official NASA assessment/);
  assert.match(c.factors.find(x => x.factor === 'Results robustness').evidence, /20% weaker cooling/);
});

test('the build pack carries the pre-check, DFMEA and credibility files and spec-sheet sections', () => {
  const ctx = buildCtx('battery', 'dubai', env('dubai')), files = BP.files(ctx), names = files.map(f => f.name);
  for (const n of ['standards-precheck.csv', 'dfmea.csv', 'credibility.txt']) assert.ok(names.some(x => x.endsWith(n)), n);
  const sheet = files[0].text;
  assert.match(sheet, /Standards pre-check/); assert.match(sheet, /Design FMEA/); assert.match(sheet, /Model credibility/);
  assert.doesNotMatch(sheet, /\bcertified\b/i);
  for (const f of files) assert.doesNotMatch(f.text, /Claude|Groq|OpenAI|Anthropic/);
});

test('first real build: a 13S 21700 e-bike pack with real parts, an assembly guide and honest warnings', () => {
  const ctx = buildCtx('battery', 'first48', F.Agent.missionEnv(F.place('delhi')));
  assert.strictEqual(ctx.pick.real.s, 13); assert.ok(ctx.pick.real.vfull < 60, 'touch-safe class');
  assert.ok(ctx.R.range > 40 && ctx.R.range < 70, 'range ' + ctx.R.range);
  assert.ok(ctx.pick.totalUsd < 450 && ctx.pick.verdict !== 'fail');
  assert.ok(ctx.pick.items.some(i => i.role === 'BMS' && i.id) && ctx.pick.items.some(i => /fuse/i.test(i.role) && i.id));
  assert.strictEqual(ctx.tests.find(t => t.id === 'flood').status, 'warn');   // IP65 is not waterproof: the warning stays
  const BPf = BP.files(ctx), guide = BPf.find(f => f.name.endsWith('assembly-guide.txt'));
  assert.ok(guide, 'assembly guide in the pack');
  for (const re of [/never solder directly onto cells/i, /BMS[^\n]*unplugged/, /UN 38\.3/, /AIS-156/, /sand/, /recycler/]) assert.match(guide.text, re);
  // the guide follows the real cells: a pack built from cylindrical cells gets one, an engine does not
  assert.ok(!BP.files(buildCtx('engine', Object.keys(F.LABS.engine.presets)[0], {})).some(f => f.name.endsWith('assembly-guide.txt')));
  const hv = BP.assemblyGuide(buildCtx('battery', 'model3', {}));
  if (hv) assert.match(hv, /above 60 V DC, a shock hazard/);
});

test('sensors, warning and BIS: the first pack has no missing items; IP67 adds a vent and glands', () => {
  const ctx = buildCtx('battery', 'first48', F.Agent.missionEnv(F.place('delhi'))), p = As.precheck(ctx);
  assert.ok(!p.rows.some(x => x.status === 'missing' || x.status === 'fail'), p.rows.filter(x => x.status === 'missing').map(x => x.item).join('; '));
  assert.strictEqual(ctx.pick.items.find(i => i.role === 'Temperature sensors').qty, 4);
  assert.ok(ctx.pick.items.some(i => i.role === 'Thermal warning'));
  assert.ok(p.rows.some(x => x.std === 'bis' && x.status === 'supplier'));
  assert.ok(/^https:\/\/www\.bis\.gov\.in\//.test(As.STANDARDS.bis.url));
  const Parts = require('../../web/parts/parts-core.js'), ix = Parts.index(require('../../web/parts/parts.json'));
  const d = Object.assign({}, ctx.d, { seal: 'ip67' }), pk = Parts.pick('battery', d, F.evaluate('battery', d), ix);
  assert.ok(pk.items.some(i => i.role === 'Pressure vent') && pk.items.some(i => i.role === 'Cable glands'));
  assert.match(pk.items.find(i => i.role === 'Enclosure').name, /IP67/);
  assert.ok(!ctx.pick.items.some(i => i.role === 'Pressure vent'), 'IP65 needs no vent');
});

test('traceability: every check, test and standard row has an ID, a method and evidence; build pack carries the version', () => {
  const ctx = buildCtx('battery', 'scooter', {}), t = As.trace(ctx), Ver = require('../../web/shared/version.js');
  assert.strictEqual(t.rows.length, ctx.checks.length + ctx.tests.length + ctx.tests.filter(x => ['desert', 'climb'].includes(x.id)).length + As.precheck(ctx).rows.length);
  for (const x of t.rows) { assert.match(x.id, /^REQ-\d{3}$/); assert.ok(Object.values(As.METHOD).includes(x.method)); assert.ok(x.evidence, x.requirement); }
  assert.ok(t.rows.some(x => /high-fidelity solver/.test(x.method)), 'solver-checked tests are marked');
  assert.ok(new Set(t.rows.map(x => x.id)).size === t.rows.length);
  const files = BP.files(ctx);
  assert.ok(files.some(f => f.name.endsWith('traceability.csv')));
  assert.strictEqual(JSON.parse(files.find(f => f.name.endsWith('design.json')).text).vedaVersion, Ver.VERSION);
  assert.match(files[0].text, new RegExp('VEDA Design ' + Ver.VERSION.replace(/\./g, '\.')));
  assert.match(files[0].text, /Uncertainty bands/);
  assert.strictEqual(As.credibility(ctx).factors.find(f => f.factor === 'Results uncertainty').level, 2);
});
