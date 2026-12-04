// VEDA relay: a Cloudflare Worker that forwards VEDA's chat requests to Groq, so the
// Groq API key stays a server-side secret and the browser never sees it.
// Deploy with `wrangler deploy`, then `wrangler secret put GROQ_API_KEY`.
//
// Environment:
//   GROQ_API_KEY     (secret)  gsk_... key from console.groq.com
//   MODEL            (var)     Groq model id, default openai/gpt-oss-120b
//   ALLOWED_ORIGINS  (var)     comma-separated origins allowed to call the relay
//   LIMITER          (binding) Workers rate limit, per visitor IP (wrangler.toml [[ratelimits]]); optional
//
// What the browser sees: /health answers only { ok, key }; /chat answers only { choices, usage }.
// The provider's name, model id, request ids and account details never leave the worker.

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-120b';
const MAX_BODY = 200_000;     // bytes
const MAX_TOKENS = 4096;

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
const json = (obj, status, origin, extra) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...(origin ? cors(origin) : {}), ...(extra || {}) } });

/* "try again in 1m2.5s" / "12.3s" / "450ms" from the provider's limit message -> seconds, or null */
export function retrySeconds(msg) {
  const m = String(msg || '').match(/try again in\s*(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)/i);
  return m ? Math.ceil(+(m[1] || 0) * 60 + +m[2] / (m[3] === 'ms' ? 1000 : 1)) : null;
}
/* keep only what VEDA needs from a completion: the message (content, reasoning, tool calls) and token usage */
export function scrub(up) {
  const choices = (up && Array.isArray(up.choices) ? up.choices : []).map(c => {
    const m = c.message || {};
    const msg = { role: 'assistant', content: m.content == null ? '' : m.content };
    if (m.reasoning) msg.reasoning = m.reasoning;
    if (m.tool_calls) msg.tool_calls = m.tool_calls.map(t => ({ id: t.id, type: 'function', function: { name: t.function && t.function.name, arguments: t.function && t.function.arguments } }));
    return { index: c.index || 0, message: msg, finish_reason: c.finish_reason };
  });
  const u = (up && up.usage) || {};
  return { choices, usage: { prompt_tokens: u.prompt_tokens, completion_tokens: u.completion_tokens, total_tokens: u.total_tokens } };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || 'https://joydeep1697.github.io').split(',').map(s => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin) || allowed.includes('*');
    const url = new URL(req.url);
    const KEY = env.GROQ_API_KEY;
    const MODEL = env.MODEL || DEFAULT_MODEL;

    if (req.method === 'OPTIONS') return ok ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 });
    if (req.method === 'GET' && url.pathname === '/health') return json({ ok: true, key: !!KEY }, 200, ok ? origin : null);
    if (req.method !== 'POST' || url.pathname !== '/chat') return json({ error: 'not_found' }, 404, ok ? origin : null);
    if (!ok) return json({ error: 'origin_not_allowed' }, 403);
    if (!KEY) return json({ error: 'missing_key', message: 'The relay has no key set.' }, 500, origin);

    // per-visitor limit: the Origin header can be faked outside a browser, so this is what protects the shared quota
    if (env.LIMITER) {
      const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ error: 'rate_limited', message: 'Too many requests from this connection; try again in 30s.' }, 429, origin, { 'Retry-After': '30' });
    }

    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413, origin);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: 'bad_json' }, 400, origin); }
    if (!Array.isArray(body.messages) || !body.messages.length) return json({ error: 'no_messages' }, 400, origin);

    // Groq's reasoning models return their reasoning in message.reasoning.
    const payload = {
      model: MODEL,
      messages: body.messages,
      temperature: 1.0,
      top_p: 0.95,
      max_tokens: Math.min(+body.max_tokens || 2048, MAX_TOKENS),
      stream: false,
    };
    if (Array.isArray(body.tools) && body.tools.length) { payload.tools = body.tools; payload.tool_choice = 'auto'; }

    let r;
    try {
      r = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (e) { return json({ error: 'upstream_unreachable', message: 'The reasoning service could not be reached.' }, 502, origin); }

    const text = await r.text();
    if (r.status === 429) {   // keep the wait time (the page retries after it), drop the provider's wording and account ids
      const s = retrySeconds(text) || 6;
      return json({ error: 'rate_limited', message: `Busy; try again in ${s}s.` }, 429, origin, { 'Retry-After': String(s) });
    }
    if (!r.ok) return json({ error: 'upstream_' + r.status, message: 'The reasoning service returned an error.' }, 502, origin);
    let up;
    try { up = JSON.parse(text); } catch { return json({ error: 'upstream_bad_json' }, 502, origin); }
    return json(scrub(up), 200, origin);
  },
};
