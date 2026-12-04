// Number check for online replies: invented numbers are caught, honest ones pass, and the relay client self-corrects once.
const test = require('node:test'), assert = require('node:assert');
const FC = require('../../web/shared/factcheck-core.js'), Relay = require('../../web/shared/relay-client.js');
const F = require('../../web/forge/forge-core.js'); require('../../web/forge/agent-core.js');

const d = { target: 'ebike', chem: 'na', format: 'c21700', s: 14, p: 7, cooling: 'air', barrier: false, enclosure: 'aluminium', ctp: true, chargeC: 0.7, seal: 'ip67' };
const R = F.evaluate('battery', d), tests = F.runTests('battery', d, R, F.Agent.missionEnv(F.place('delhi')));
const state = { d, R: Object.fromEntries(Object.entries(R).filter(([, v]) => typeof v !== 'function')), tests };
const user = 'Design a 48 V e-bike battery for Delhi: 50 km range, under $400.';

test('an honest live answer passes: rounding, units, standard names and the user\'s own numbers are fine', () => {
  const good = 'A sodium-ion 21700 pack, 14s7p, IP67, stores 1.03 kWh (about 58.7 km at 15 Wh/km), 43.4 V nominal, 4.1 kW peak, 8.6 kg, about $272. ' +
    'It meets the 50 km target. Under UN 38.3 and AIS-156 it still needs a lab test. Hot fast charge: cells reach ' + Math.round(tests.find(t => t.id === 'desert').temp) + ' °C.';
  const r = FC.check(good, [user, state, { whkm: 15 }]);
  assert.deepStrictEqual(r.unknown, []); assert.ok(r.ok && r.checked >= 8);
});

test('invented numbers are caught (the bare-prompt reply from the live test)', () => {
  const bad = 'Cell temperature stayed below 45 °C during an 8 h soak; dust at PM2.5 300 µg/m³ for 6 h; rain of 120 mm per hour; humidity 95 % at 40 °C.';
  const r = FC.check(bad, [user, state]);
  assert.ok(!r.ok);
  for (const n of ['300', '95']) assert.ok(r.unknown.includes(n), n);
  // known limit: an invented number that happens to equal a real one passes (here 120 mm/h equals the pack's 120 Wh/kg)
  assert.ok(!r.unknown.includes('120'));
  assert.match(FC.note(r), /could not be traced/);
  assert.match(FC.repairPrompt(r), /only numbers from tool results/);
});

test('small counts, years and part numbers are not checked', () => {
  const r = FC.check('Three tests, 2 warnings, built in 2026 with Samsung INR21700-50E cells, a P42A option and MIL-STD-810H method 501.', []);
  assert.ok(r.ok, r.unknown.join());
  const unit = FC.check("Cold start gives 1 kW peak power.", []);   // from the live test: a small number with a unit is a measurement
  assert.deepStrictEqual(unit.unknown, ["1"]);
});

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
test('relay: a reply with an invented number gets one self-correction round, then passes', async () => {
  const sent = []; let n = 0;
  const fetch = async (url, init) => { sent.push(JSON.parse(init.body)); n++;
    return reply(200, { choices: [{ message: { content: n === 1 ? 'The pack weighs 12.5 kg.' : 'The pack weighs 8.6 kg.' } }] }); };
  const r = Relay.create({ url: 'x', fetch }); let chk = null;
  const text = await r.ask('how heavy is it?', { system: 's', state: () => state, tools: [], onCheck: (c) => { chk = c; } });
  assert.strictEqual(text, 'The pack weighs 8.6 kg.');
  assert.strictEqual(n, 2); assert.match(sent[1].messages.at(-1).content, /12\.5/);
  assert.ok(chk.ok && chk.repaired);
  assert.ok(!r.history.some(m => /Number check failed/.test(m.content)), 'the repair prompt is not kept in history');
});

test('relay: if the model will not fix it, the answer names the untraced number (never hidden)', async () => {
  const r = Relay.create({ url: 'x', fetch: async () => reply(200, { choices: [{ message: { content: 'It reaches 77 °C.' } }] }) });
  const text = await r.ask('how hot?', { system: 's', state: () => state, tools: [] });
  assert.match(text, /^It reaches 77 °C\.\nUnverified: 77 could not be traced/);
});

test('relay: numbers from tool results count as evidence', async () => {
  let n = 0;
  const fetch = async () => (++n === 1 ? reply(200, { choices: [{ message: { tool_calls: [{ id: 'a', function: { name: 'stress_test', arguments: '{}' } }] } }] })
    : reply(200, { choices: [{ message: { content: 'Hill climb: cells reach 61.3 °C.' } }] }));
  const r = Relay.create({ url: 'x', fetch }); let chk = null;
  const text = await r.ask('stress it', { system: 's', state: () => ({}), tools: [{ name: 'stress_test', description: 'd', parameters: { type: 'object' }, run: () => ({ climb: { temp: 61.27 } }) }], onCheck: (c) => { chk = c; } });
  assert.strictEqual(text, 'Hill climb: cells reach 61.3 °C.'); assert.ok(chk.ok && !chk.repaired);
});
