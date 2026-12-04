// The relay worker shows the browser nothing about the provider, and limits each visitor.
const test = require('node:test'), assert = require('node:assert');
const load = () => import('../../relay/worker.js');
const env = (over) => Object.assign({ GROQ_API_KEY: 'k', MODEL: 'openai/gpt-oss-120b', ALLOWED_ORIGINS: 'https://joydeep1697.github.io' }, over);
const O = 'https://joydeep1697.github.io';
const chat = (body, h) => new Request('https://relay.test/chat', { method: 'POST', headers: Object.assign({ Origin: O, 'Content-Type': 'application/json' }, h), body: JSON.stringify(body || { messages: [{ role: 'user', content: 'hi' }] }) });
const upstream = (status, body) => { globalThis.fetch = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }); };
const leaks = (s) => /groq|gpt-oss|openai|org_|x_groq|system_fingerprint/i.test(s);

test('worker: /health says only ok and key', async () => {
  const W = (await load()).default;
  const r = await W.fetch(new Request('https://relay.test/health', { headers: { Origin: O } }), env());
  const t = await r.text();
  assert.deepStrictEqual(JSON.parse(t), { ok: true, key: true }); assert.ok(!leaks(t));
});
test('worker: a chat reply keeps message, reasoning, tool calls and usage, and nothing that names the provider', async () => {
  const W = (await load()).default;
  upstream(200, { id: 'chatcmpl-1', model: 'openai/gpt-oss-120b', system_fingerprint: 'fp', x_groq: { id: 'req_1' },
    choices: [{ index: 0, finish_reason: 'tool_calls', message: { role: 'assistant', content: '', reasoning: 'think', tool_calls: [{ id: 'c', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, queue_time: 0.2 } });
  const r = await W.fetch(chat(), env()), t = await r.text(), j = JSON.parse(t);
  assert.strictEqual(r.status, 200); assert.ok(!leaks(t), t);
  assert.strictEqual(j.choices[0].message.reasoning, 'think');
  assert.strictEqual(j.choices[0].message.tool_calls[0].function.name, 'get_state');
  assert.strictEqual(j.usage.total_tokens, 15);
  assert.strictEqual(r.headers.get('Access-Control-Allow-Origin'), O);
});
test('worker: the provider busy message keeps the wait but drops account ids', async () => {
  const W = (await load()).default;
  upstream(429, { error: { message: 'Rate limit reached for model `openai/gpt-oss-120b` in organization `org_01abc` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 7000. Please try again in 12.5s.' } });
  const r = await W.fetch(chat(), env()), t = await r.text();
  assert.strictEqual(r.status, 429); assert.ok(!leaks(t), t);
  assert.match(JSON.parse(t).message, /try again in 13s/);
  const Relay = require('../../web/shared/relay-client.js');   // the page still reads the wait from it
  assert.ok(Relay);
});
test('worker: each visitor gets the limiter; over the limit means 429 without calling upstream', async () => {
  const W = (await load()).default; let calls = 0, keys = [];
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 }); };
  let n = 0; const LIMITER = { limit: async ({ key }) => { keys.push(key); return { success: ++n <= 2 }; } };
  const res = [];
  for (let i = 0; i < 3; i++) res.push((await W.fetch(chat(null, { 'CF-Connecting-IP': '1.2.3.4' }), env({ LIMITER }))).status);
  assert.deepStrictEqual(res, [200, 200, 429]); assert.strictEqual(calls, 2); assert.deepStrictEqual(keys, ['1.2.3.4', '1.2.3.4', '1.2.3.4']);
});
test('worker: other origins are refused', async () => {
  const W = (await load()).default;
  const r = await W.fetch(chat(null, { Origin: 'https://evil.example' }), env());
  assert.strictEqual(r.status, 403);
});
