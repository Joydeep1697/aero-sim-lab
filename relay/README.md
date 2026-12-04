# VEDA relay (Groq reasoning)

A Cloudflare Worker that lets VEDA, the studio's assistant, think with a Groq-hosted
reasoning model (`openai/gpt-oss-120b` by default). The studio is a public static page,
so the Groq key must never ship inside it; the studio talks to this relay and the relay
holds the key as a secret.

```
studio (GitHub Pages) ──POST /chat──▶ veda-relay (Cloudflare) ──▶ api.groq.com
```

## Deploy

1. Get a free key at https://console.groq.com (starts with `gsk_`).
2. `npm i -g wrangler && wrangler login`
3. `cd relay && wrangler deploy`
4. `wrangler secret put GROQ_API_KEY` and paste the key.
5. Set `RELAY_DEFAULT` in `web/studio/app.js` to the worker URL, or open the studio once
   with `?relay=https://veda-relay.<you>.workers.dev` (remembered in that browser).

`GET /health` answers only `{ ok, key }` (is the key set). `/chat` replies carry only the
message and token usage: no provider name, model id, request ids or account details. Busy
errors keep only the wait time.

**Rate limit:** about 20 chat requests a minute per visitor IP (`[[ratelimits]]` in
`wrangler.toml`, free on Workers). The Origin check stops other websites, but anyone can fake
the Origin header outside a browser, so this limit is what protects the shared free quota.
Cloudflare counts per data centre, so the limit is approximate (in a live burst test it started
refusing after about 26 requests). Deploy from the Cloudflare account that owns `veda-relay`
(`wrangler whoami`; `wrangler deployments list` must show it before you deploy).

Change the model with the `MODEL` variable;
any Groq chat model that supports tool calling works. Only origins in `ALLOWED_ORIGINS`
may call the relay. On Groq's free tier, VEDA waits and retries when it hits the
per-minute limit, and falls back to its offline command mode if Groq is unavailable.
