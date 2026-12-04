// VEDA Design shared layer: lab plugin interface, project store, cross-lab links, offline parser, relay client.
// Run: node --test tests/js
const test = require('node:test');
const assert = require('node:assert/strict');
const Labs = require('../../web/shared/lab-api.js');
const Project = require('../../web/shared/project-store.js');
const Offline = require('../../web/shared/offline-parser.js');
const Relay = require('../../web/shared/relay-client.js');
require('../../web/labs/battery.js'); require('../../web/labs/engine.js'); require('../../web/labs/vehicle.js');

/* in-memory storage, plus one that throws (private mode / full disk) */
const memStore = () => { const m = new Map(); return { getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), m }; };
const badStore = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('full'); } };

/* ---------------- plugin interface ---------------- */
test('battery, engine and vehicle plugins meet the lab interface', () => {
  const ids = Labs.list().map(p => p.id).sort();
  assert.deepEqual(ids, ['battery', 'engine', 'vehicle']);
  for (const p of Labs.list()) assert.deepEqual(Labs.check(p), [], p.id);
});
test('check() reports what a plugin is missing, register() refuses it', () => {
  const p = Object.assign({}, Labs.get('battery'), { id: 'broken', draw: undefined, tools: 'no' });
  const bad = Labs.check(p);
  assert.ok(bad.some(s => s.startsWith('draw')) && bad.some(s => s.startsWith('tools')), bad.join('; '));
  assert.throws(() => Labs.register(p), /plugin interface/);
});
test('applyParams clamps ranges, checks options, ignores unknown keys', () => {
  const b = Labs.get('battery'), d = b.presets.scooter.d;
  const r = Labs.applyParams(b, d, { s: 100000, chem: 'lfp', cooling: 'plasma', nope: 3 });
  const sMax = b.params.find(x => x.k === 's').max;
  assert.equal(r.d.s, sMax); assert.equal(r.d.chem, 'lfp');
  assert.deepEqual(r.ignored.sort(), ['cooling', 'nope']);
  assert.equal(d.chem, b.presets.scooter.d.chem, 'original design untouched');
});
test('a setting for one kind of machine switches to that kind', () => {
  const e = Labs.get('engine'), r = Labs.applyParams(e, e.presets.ev.d, { bore: 90 });
  assert.equal(r.d.type, 'ice'); assert.equal(r.d.bore, 90);
  const v = Labs.get('vehicle'), r2 = Labs.applyParams(v, v.presets.hatch.d, { kwh: 60 });
  assert.equal(r2.d.pt, 'ev');
  const r3 = Labs.applyParams(e, e.presets.ev.d, { od: 200 });
  assert.equal(r3.d.type, 'motor', 'already the right kind: unchanged');
});
test('evaluate labels every result as a concept estimate', () => {
  for (const p of Labs.list()) assert.equal(Labs.evaluate(p, Object.values(p.presets)[0].d).fidelity, 'concept estimate');
});
test('lab tools: pack sized for range, torque read at rpm', () => {
  const b = Labs.get('battery'), r = b.pForRange(b.presets.scooter.d, 150);
  assert.ok(r && r.R.range >= 150);
  const smaller = b.calc(Object.assign({}, b.presets.scooter.d, { p: r.p - 1 }));
  assert.ok(smaller.range < 150, 'it is the smallest p that works');
  const e = Labs.get('engine'), R = Labs.evaluate(e, e.presets.turbo.d);
  const v = e.atRpm(R, 3000);
  assert.ok(v.tq > 300 && v.tq < 360, `torque at 3000 rpm ${v.tq}`);
  assert.equal(e.atRpm(R, 99999), null, 'beyond redline');
});

/* ---------------- project store ---------------- */
test('project JSON round-trip keeps every lab', () => {
  const p = Project.create('Dubai scooter');
  Project.setDesign(p, 'battery', { s: 14, p: 20 }, null);
  Project.setDesign(p, 'aircraft', { cls: 'jet', wing: { span: 40 } }, 'narrowbody');
  const back = Project.fromJSON(Project.toJSON(p));
  assert.equal(back.name, 'Dubai scooter');
  assert.deepEqual(Project.getDesign(back, 'battery'), { s: 14, p: 20 });
  assert.equal(Project.getPreset(back, 'aircraft'), 'narrowbody');
});
test('fromJSON rejects files that are not VEDA projects, in plain words', () => {
  assert.throws(() => Project.fromJSON('{nope'), /not valid JSON/);
  assert.throws(() => Project.fromJSON('[1,2]'), /not a VEDA project/);
  assert.throws(() => Project.fromJSON('{"labs":{}}'), /no schema/);
  assert.throws(() => Project.fromJSON('{"schema":"veda.project/9"}'), /Unknown project version/);
});
test('storage that throws never breaks a lab', () => {
  const p = Project.load(badStore);
  assert.equal(p.schema, Project.SCHEMA);
  assert.equal(Project.save(p, badStore), false);
  assert.equal(Project.save(p, null), false);
});
test('saving one lab keeps the labs another page saved (read-modify-write)', () => {
  const s = memStore();
  Project.saveLab('battery', { s: 14 }, null, s);
  Project.saveLab('aircraft', { cls: 'jet' }, 'narrowbody', s);   // as if from the studio page
  const p = Project.load(s);
  assert.deepEqual(Object.keys(p.labs).sort(), ['aircraft', 'battery']);
  assert.equal(p.active, 'aircraft');
});
test('corrupt stored project falls back to a fresh one', () => {
  const s = memStore(); s.setItem(Project.KEY, '{broken');
  assert.deepEqual(Project.load(s).labs, {});
});
test('old forge.d.* designs migrate into the project', () => {
  const s = memStore(); s.setItem('forge.d.engine', JSON.stringify({ type: 'motor' })); s.setItem('forge.lab', '"engine"');
  const p = Project.load(s);
  assert.deepEqual(Project.getDesign(p, 'engine'), { type: 'motor' });
  assert.equal(p.active, 'engine');
});

/* ---------------- cross-lab links ---------------- */
test('vehicle <- battery + motor: power limited by the weaker part', () => {
  const B = Labs.evaluate(Labs.get('battery'), Labs.get('battery').presets.scooter.d);
  const eD = Labs.get('engine').presets.ev.d, E = Labs.evaluate(Labs.get('engine'), eD);
  const L = Project.links.powertrainForVehicle(B, E, eD);
  assert.equal(L.ev, true); assert.equal(L.changes.pt, 'ev');
  assert.equal(L.changes.motorKw, Math.round(Math.min(B.peakKw, E.peakKw)));
  assert.equal(L.limitedBy, B.peakKw < E.peakKw ? 'battery' : 'motor');
});
test('vehicle <- combustion engine passes engine power only', () => {
  const B = Labs.evaluate(Labs.get('battery'), Labs.get('battery').presets.model3.d);
  const eD = Labs.get('engine').presets.turbo.d, E = Labs.evaluate(Labs.get('engine'), eD);
  assert.deepEqual(Project.links.powertrainForVehicle(B, E, eD).changes, { pt: 'ice', engKw: Math.round(E.peakKw) });
});
test('drone/aircraft <- battery + motor power unit', () => {
  const B = Labs.evaluate(Labs.get('battery'), Labs.get('battery').presets.scooter.d);
  const mD = Labs.get('engine').presets.hub.d, M = Labs.evaluate(Labs.get('engine'), mD);
  const u = Project.links.electricPowerUnit(B, M, mD);
  assert.equal(u.ok, true); assert.equal(u.usableKw, Math.min(B.peakKw, M.peakKw)); assert.equal(u.motorKg, M.mass);
  const iD = Labs.get('engine').presets.single.d;
  const ice = Project.links.electricPowerUnit(B, Labs.evaluate(Labs.get('engine'), iD), iD);
  assert.equal(ice.ok, false); assert.match(ice.note, /electric motor/);
});

/* ---------------- offline parser ---------------- */
test('offline parser: numbers go to the nearest keyword, names are not values', () => {
  const b = Labs.get('battery'), e = Labs.get('engine');
  assert.deepEqual(Offline.matchParams(b, 'switch to lfp 21700, 20 in series').changes, { format: 'c21700', chem: 'lfp', s: 20 });
  assert.deepEqual(Offline.matchParams(b, '24 cells in parallel').changes, { p: 24 });
  assert.deepEqual(Offline.matchParams(e, 'make it twin turbo with boost 1.8').changes, { aspiration: 'twin', boost: 1.8 });
  assert.deepEqual(Offline.matchParams(e, 'bore to 90').changes, { bore: 90 });
  assert.deepEqual(Offline.matchParams(e, 'hello there').changes, {});
});
test('offline parser: open commands and rule order', () => {
  assert.equal(Offline.openCommand('open the battery lab'), 'battery');
  assert.equal(Offline.openCommand('go to aircraft'), 'aircraft');
  assert.equal(Offline.openCommand('battery to 20'), null);
  const p = Offline.create().add({ id: 'a', run: () => null }).add({ id: 'b', run: (s) => s.includes('x') ? 'B' : null }).add({ id: 'c', run: () => 'C' });
  assert.equal(p.parse('has x'), 'B'); assert.equal(p.parse('nothing'), 'C');
  const q = Offline.create().add({ id: 'boom', run: () => { throw new Error('bad rule'); } }).add({ id: 'ok', run: () => 'ok' });
  const err = console.error; console.error = () => { }; try { assert.equal(q.parse('anything'), 'ok', 'a broken rule does not stop the parser'); } finally { console.error = err; }
});

test('no tabs: VEDA picks the lab from the message', () => {
  const labs = ['battery', 'engine', 'vehicle'].map(id => Labs.get(id));
  const pick = (q, cur) => Offline.pickLab(q, cur, labs);
  assert.equal(pick('bore to 90', 'battery'), 'engine', 'engine vocabulary');
  assert.equal(pick('24 cells in parallel', 'vehicle'), 'battery');
  assert.equal(pick('wheelbase 2.9', 'engine'), 'vehicle');
  assert.equal(pick('motor power 150', 'vehicle'), 'vehicle', 'the current lab understands it, so stay');
  assert.equal(pick('show me the engine', 'battery'), 'engine');
  assert.equal(pick('stress test', 'vehicle'), 'vehicle', 'nothing named: stay');
  assert.equal(pick('make it lfp', 'engine'), 'battery');
});
test('no tabs: aircraft and ground messages are told apart', () => {
  const air = (q) => Offline.LAB_ALIASES.aircraft.test(q) && !Offline.GROUND.test(q);
  const ground = (q) => Offline.GROUND.test(q) && !Offline.LAB_ALIASES.aircraft.test(q);
  for (const q of ['make the wing span 40 m', 'design a long-range widebody', 'fit a scramjet', 'make the fuselage longer']) assert.ok(air(q), q);
  for (const q of ['4 engines', 'bypass ratio 12', 'stress test in monsoon']) assert.ok(!ground(q), `${q} stays with the aircraft`);
  for (const q of ['design a scooter battery with 150 km range', 'bore to 90', 'make it a diesel', 'wheelbase 2.9']) assert.ok(ground(q) && !air(q), q);
});

/* ---------------- relay client (fake server, no network) ---------------- */
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
test('relay: health and a full tool-calling round', async () => {
  const seen = [];
  let calls = 0;
  const fakeFetch = async (url, init) => {
    if (url.endsWith('/health')) return reply(200, { ok: true, key: true });
    const body = JSON.parse(init.body); seen.push(body);
    calls++;
    if (calls === 1) return reply(200, { choices: [{ message: { content: '', reasoning: 'Set s.', tool_calls: [{ id: 't1', type: 'function', function: { name: 'set_params', arguments: '{"params":{"s":14}}' } }] } }] });
    return reply(200, { choices: [{ message: { content: '**Done.** Pack is now 14s.' } }] });
  };
  let applied = null; const thoughts = [];
  const r = Relay.create({ url: 'https://relay.test', fetch: fakeFetch });
  assert.equal(await r.health(), true);
  const text = await r.ask('make it 14 in series', {
    system: 'You are VEDA.', state: () => ({ lab: 'battery' }), onThinking: (t) => thoughts.push(t),
    tools: [{ name: 'set_params', description: 'x', parameters: { type: 'object' }, run: (a) => { applied = a; return { ok: true }; } }],
  });
  assert.equal(text, 'Done. Pack is now 14s.', 'markdown stripped');
  assert.deepEqual(applied, { params: { s: 14 } });
  assert.deepEqual(thoughts, ['Set s.']);
  assert.equal(seen[0].tools[0].function.name, 'set_params');
  assert.equal(seen[1].messages.at(-1).role, 'tool');
});
test('relay: studio-style tools (inputSchema + async execute) work too', async () => {
  let n = 0;
  const fakeFetch = async () => (++n === 1
    ? reply(200, { choices: [{ message: { tool_calls: [{ id: 'a', function: { name: 'get', arguments: '{}' } }] } }] })
    : reply(200, { choices: [{ message: { content: 'ok' } }] }));
  const r = Relay.create({ url: 'x', fetch: fakeFetch });
  let ran = false;
  assert.equal(await r.ask('q', { system: 's', tools: [{ name: 'get', description: 'd', inputSchema: { type: 'object' }, execute: async () => { ran = true; return 1; } }] }), 'ok');
  assert.ok(ran);
});
test('relay: offline when health fails, errors are thrown for the caller to fall back', async () => {
  const r = Relay.create({ url: 'x', fetch: async () => { throw new Error('no network'); } });
  assert.equal(await r.health(), false);
  const r2 = Relay.create({ url: 'x', fetch: async () => reply(403, { error: 'origin_not_allowed' }) });
  await assert.rejects(r2.ask('q', { system: 's', tools: [] }), /origin_not_allowed/);
});
test('relay URL: ?relay= overrides and is remembered', () => {
  const s = memStore();
  assert.equal(Relay.resolveUrl({ search: '' }, s), Relay.DEFAULT_URL);
  assert.equal(Relay.resolveUrl({ search: '?relay=https://my.relay/' }, s), 'https://my.relay');
  assert.equal(Relay.resolveUrl({ search: '' }, s), 'https://my.relay');
  assert.equal(Relay.resolveUrl({ search: '' }, badStore), Relay.DEFAULT_URL);
});

// From the live test (Dec 2026): questions changed the design, and full tool lists on every step hit the per-minute token limit.
test('relay: questions are told apart from change requests', () => {
  const Rl = require('../../web/shared/relay-client.js');
  for (const q of ['Why is this pack heavy, and what would you change? Give me the numbers.', 'How heavy is this pack and why?', 'What is the pack mass right now? Do not change anything.', 'Is it safe in Dubai?', 'How sure are you about the range?'])
    assert.strictEqual(Rl.isQuestion(q), true, q);
  for (const q of ['make it LFP', 'Can you reduce the weight?', 'increase cells in parallel to 6', 'design a scooter battery with 150 km range'])
    assert.strictEqual(Rl.isQuestion(q), false, q);
});
test('relay: after the first step each tool goes out with its short description, parameters kept', async () => {
  const Rl = require('../../web/shared/relay-client.js'), sent = [];
  const replies = [{ tool_calls: [{ id: 'a', type: 'function', function: { name: 'get_state', arguments: '{}' } }] }, { content: 'Done.' }];
  const fetch = async (u, init) => { sent.push(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({ choices: [{ message: replies[sent.length - 1] }] }) }; };
  const long = 'Current lab, design and results. ' + 'Very long detail. '.repeat(200);
  const tools = [{ name: 'get_state', description: long, parameters: { type: 'object', properties: { x: { type: 'string' } } }, run: () => ({ ok: 1 }) },
    { name: 'set_params', description: long, short: () => 'Change keys: s, p.', parameters: { type: 'object', properties: {} }, run: () => ({}) }];
  await Rl.create({ url: 'x', fetch }).ask('hi', { system: 's', tools });
  assert.strictEqual(sent.length, 2);
  assert.strictEqual(sent[0].tools[0].function.description, long);
  assert.strictEqual(sent[1].tools[0].function.description, 'Current lab, design and results.');
  assert.strictEqual(sent[1].tools[1].function.description, 'Change keys: s, p.');
  assert.deepStrictEqual(sent[1].tools[0].function.parameters, tools[0].parameters);
  assert.ok(JSON.stringify(sent[1].tools).length < JSON.stringify(sent[0].tools).length / 10);
});
test('relay: markdown in a reply becomes plain text (shown as text and spoken)', () => {
  const Rl = require('../../web/shared/relay-client.js');
  const md = '## Stress test\n**Pack**: 13S4P, *about* 0.91 kWh.\n- Hot fast charge: 48 °C\n* Cold start: 75 %\n\n| Test | Result |\n|---|:---:|\n| Climb | 53 °C |\n\nUse `set_params`, see [notes](https://example.org/a). Cost 2 * 3 = 6.\n1. First step\n---\nEnd';
  const out = Rl.splitMessage({ content: md }).text;
  assert.strictEqual(out, 'Stress test\nPack: 13S4P, about 0.91 kWh.\n• Hot fast charge: 48 °C\n• Cold start: 75 %\n\nTest, Result\nClimb, 53 °C\n\nUse set_params, see notes (https://example.org/a). Cost 2 * 3 = 6.\n1. First step\nEnd');
  assert.doesNotMatch(out, /\*\*|##|`|\|/);
});
