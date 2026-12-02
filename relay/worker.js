// VEDA relay: a Cloudflare Worker that forwards VEDA's chat requests to NVIDIA's
// hosted models, so the NVIDIA API key stays a server-side secret and the browser
// never sees it. Deploy with `wrangler deploy`, then `wrangler secret put NVIDIA_API_KEY`.
//
// Environment:
//   PROVIDER         (var)     "nvidia" (default) or "groq"
//   NVIDIA_API_KEY   (secret)  nvapi-... key from build.nvidia.com   (PROVIDER=nvidia)
//   GROQ_API_KEY     (secret)  gsk_... key from console.groq.com     (PROVIDER=groq)
//   MODEL            (var)     model id for the chosen provider
//   ALLOWED_ORIGINS  (var)     comma-separated origins allowed to call the relay

const PROVIDERS = {
  nvidia: { url: 'https://integrate.api.nvidia.com/v1/chat/completions', key: 'NVIDIA_API_KEY', model: 'nvidia/nemotron-3-super-120b-a12b' },
  groq:   { url: 'https://api.groq.com/openai/v1/chat/completions',      key: 'GROQ_API_KEY',   model: 'openai/gpt-oss-120b' },
};
const MAX_BODY = 200_000;     // bytes
const MAX_TOKENS = 4096;

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...(origin ? cors(origin) : {}) } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || 'https://joydeep1697.github.io').split(',').map(s => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin) || allowed.includes('*');
    const url = new URL(req.url);
    const P = PROVIDERS[(env.PROVIDER || 'nvidia').toLowerCase()] || PROVIDERS.nvidia;
    const KEY = env[P.key];
    const MODEL = env.MODEL || P.model;

    if (req.method === 'OPTIONS') return ok ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 });
    if (req.method === 'GET' && url.pathname === '/health')
      return json({ ok: true, provider: env.PROVIDER || 'nvidia', model: MODEL, key: !!KEY }, 200, ok ? origin : null);
    if (req.method !== 'POST' || url.pathname !== '/chat') return json({ error: 'not_found' }, 404, ok ? origin : null);
    if (!ok) return json({ error: 'origin_not_allowed' }, 403);
    if (!KEY) return json({ error: 'missing_key', message: 'Set the ' + P.key + ' secret on the worker.' }, 500, origin);

    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413, origin);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: 'bad_json' }, 400, origin); }
    if (!Array.isArray(body.messages) || !body.messages.length) return json({ error: 'no_messages' }, 400, origin);

    const payload = {
      model: MODEL,
      messages: body.messages,
      temperature: 1.0,
      top_p: 0.95,
      max_tokens: Math.min(+body.max_tokens || 2048, MAX_TOKENS),
      stream: false,
    };
    if (P === PROVIDERS.nvidia) payload.chat_template_kwargs = { enable_thinking: body.thinking !== false };
    else payload.reasoning_format = 'parsed';   // Groq returns reasoning in message.reasoning
    if (Array.isArray(body.tools) && body.tools.length) { payload.tools = body.tools; payload.tool_choice = 'auto'; }

    let r;
    try {
      r = await fetch(P.url, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (e) { return json({ error: 'upstream_unreachable', message: String(e) }, 502, origin); }

    const text = await r.text();
    if (!r.ok) return json({ error: 'upstream_' + r.status, message: text.slice(0, 500) }, r.status === 429 ? 429 : 502, origin);
    return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json', ...cors(origin) } });
  },
};
