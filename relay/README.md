# VEDA relay (NVIDIA reasoning)

A Cloudflare Worker that lets VEDA, the studio's assistant, think with an NVIDIA Nemotron
reasoning model from build.nvidia.com. Browsers can't call NVIDIA's API directly
(it sends no CORS headers), and the key must never ship inside a public page, so the
studio talks to this relay and the relay holds the key as a secret.

```
studio (GitHub Pages) ──POST /chat──▶ veda-relay (Cloudflare) ──▶ integrate.api.nvidia.com
```

## Deploy

1. Get a free key at https://build.nvidia.com (`nvapi-…`) or https://console.groq.com (`gsk_…`, set `PROVIDER = "groq"` in wrangler.toml).
2. `npm i -g wrangler && wrangler login`
3. `cd relay && wrangler deploy`
4. `wrangler secret put NVIDIA_API_KEY` (or `GROQ_API_KEY`) and paste the key.
5. Open the studio once with `?relay=https://veda-relay.<you>.workers.dev`
   (remembered in the browser), or set `RELAY_DEFAULT` in `web/studio/app.js`.

`GET /health` reports whether the key is set. Change the model with the `MODEL` variable
in `wrangler.toml`; any build.nvidia.com chat model that supports tool calling works.
Only origins in `ALLOWED_ORIGINS` may call the relay. If NVIDIA is down or rate-limits,
VEDA falls back to its offline command mode.
