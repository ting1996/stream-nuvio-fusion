# Stream Nuvio Fusion

Unified Render deploy service merging:

1. **[`ting1996/vietstream-nuvio-addon`](https://github.com/ting1996/vietstream-nuvio-addon)** — VietStream Stremio/Nuvio addon (KKphim, OPhim, NguonC, Phim4K, VnStream, optional Xem20) + hosted VietStream Nuvio plugin.
2. **[`ting1996/stream-nuvio-plugin`](https://github.com/ting1996/stream-nuvio-plugin)** — ShowBox share-bridge Cloudflare-bypass relay (`/index/share_link`) + ShowBox / FebBox 4K Nuvio plugin.

Running both in a single Node.js web service eliminates maintaining two separate Render services (and avoids duplicate free-tier spin-ups / cold starts).

## Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ting1996/stream-nuvio-fusion)

Or in the Render Dashboard: **New → Blueprint → connect `ting1996/stream-nuvio-fusion`**.

[`render.yaml`](render.yaml) configures a single `node` web service (`stream-nuvio-fusion`) in `singapore` with health check `/health`.

> On Render's free plan, the service spins down after ~15 minutes of inactivity; the first request after idle takes ~30–60s to wake up.

## Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /` | Unified status & URLs landing page (also forwards `/?id=...&type=...` to the ShowBox relay) |
| `GET /health` | Health check JSON (`{ ok: true, service, providers, endpoints }`) |
| `GET /manifest.json` | VietStream Stremio/Nuvio addon manifest |
| `GET /stream/:type/:id.json` | Streams by IMDb ID (`tt...`) or provider slug (`kk_`, `nc_`, `p4k_`, `op_`, `vn_`, `x20_`) |
| `GET /catalog/:type/:id.json` | Catalog browsing (supports `genre`, `search`, `skip`) |
| `GET /meta/:type/:id.json` | Metadata and episode lists |
| `GET /nuvio-plugin/manifest.json` | Unified Nuvio plugin repository manifest (**VietStream** + **ShowBox / FebBox**) |
| `GET /nuvio-plugin/providers/*.js` | Hosted QuickJS scraper files (`vietstream.js`, `showbox.js`) |
| `GET /index/share_link?id=<id>&type=<type>` | ShowBox share-bridge relay (direct-to-origin Cloudflare bypass) |
| `GET /cookies` | ShowBox central FebBox cookie pool (`RELAY_TOKEN` or `ACCESS_KEY` fallback; fail-closed `503` if neither is set) |
| `GET /health/cookies` | ShowBox cookie JWT expiry & live FebCloud check (`RELAY_TOKEN` or `ACCESS_KEY` fallback; `?refresh=1`, `?strict=1`, `?notify=1`) |

## Nuvio Setup

### 1. VietStream Addon (Stremio protocol)

Open **Nuvio → Settings → Addons → Add Addon** (or Stremio *Add addon*) and paste:

```
https://<your-service>.onrender.com/manifest.json
```

### 2. Unified Nuvio Plugins (VietStream + ShowBox / FebBox)

> Requires the **full** build from [NuvioMobile Releases](https://github.com/NuvioMedia/NuvioMobile/releases) (or NuvioTV). The Google Play build disables plugins.

Open **Nuvio → Settings → Plugins → + / Add repository** and paste:

```
https://<your-service>.onrender.com/nuvio-plugin/manifest.json
```

(GitHub raw fallback: `https://raw.githubusercontent.com/ting1996/stream-nuvio-fusion/main/nuvio-plugin/manifest.json`.)

### 3. Configure ShowBox / FebBox Relay & Cookie

In **Nuvio → Settings → Plugins → Stream Nuvio Fusion → ShowBox / FebBox (4K international) → ⚙️ Settings**:

- **FebBox / FebCloud Cookie (`ui`)**: paste your `ui` cookie from `https://www.febcloud.com` / `https://www.febbox.com`.
- **Share Bridge Relay URL**:
  ```
  https://<your-service>.onrender.com/index/share_link
  ```
  (Setting just `https://<your-service>.onrender.com` also works.)

See [`nuvio-plugin/README.md`](nuvio-plugin/README.md) for full plugin details.

## Access Key Protection (Optional)

Set `ACCESS_KEY` on Render (for example, generated via `openssl rand -hex 16`) to protect every endpoint except the public `/health` check required by Render and Docker.

Clients can authenticate in any of these ways:

- **URL path prefix (recommended for Nuvio/Stremio):**
  - Addon manifest: `https://<your-service>.onrender.com/<ACCESS_KEY>/manifest.json`
  - Unified Nuvio plugin manifest: `https://<your-service>.onrender.com/<ACCESS_KEY>/nuvio-plugin/manifest.json`
  - ShowBox Share Bridge Relay URL: `https://<your-service>.onrender.com/<ACCESS_KEY>/index/share_link`
- **Query parameter:** `?key=<ACCESS_KEY>` or `?api_key=<ACCESS_KEY>`
- **HTTP header:** `X-API-Key: <ACCESS_KEY>` or `Authorization: Bearer <ACCESS_KEY>`

When `ACCESS_KEY` is unset or empty, the service remains publicly accessible.

> Both `GET /health` and bare `GET /` return a minimal `{ ok: true, service: 'stream-nuvio-fusion', authRequired: true }` response without authentication, so Render services configured with either `/` or `/health` as their Health Check Path deploy smoothly. Root relay queries (`/?id=...&type=...`) still require the key. `GET /cookies` and `GET /health/cookies` enforce their own fail-closed `RELAY_TOKEN` authentication so ShowBox's `origin + '/cookies'` request works seamlessly even when `ACCESS_KEY` is enabled.

## ShowBox Central Cookie Manager & Health Checker

Instead of updating FebBox `ui` cookies separately on every TV/phone, store them once in Render:

1. In **Render Dashboard → Environment**, configure:
   - `ACCESS_KEY` — protects the whole service, **including** `/cookies` and `/health/cookies` automatically. *(Optionally set a separate `RELAY_TOKEN` if you share your VietStream URL with others and want cookie access restricted to a different secret; if neither is set, `/cookies` and `/health/cookies` return `503`.)*
   - `FEBBOX_COOKIES` — one or more `ui` cookies separated by commas or newlines (also accepts `FEBBOX_COOKIE`, `FEBBOX_COOKIE_2`..`_4`).
   - `ALERT_WARN_DAYS` *(optional, default `30`)* — days before JWT expiration to flag `expiringSoon`.
   - `ALERT_WEBHOOK_URL` *(optional)* — Discord/Slack/generic webhook URL for `?notify=1` alerts.
2. In Nuvio → **ShowBox / FebBox → ⚙️ Settings**, set:
   - **Share Bridge Relay URL**: `https://<your-service>.onrender.com/<ACCESS_KEY>/index/share_link`
   - **Relay Auth Token**: your `ACCESS_KEY` (or separate `RELAY_TOKEN` if set; cached 5 min on-device, merges with and falls back to local cookie slots #1–#4).
3. Monitor cookie validity (never returns raw cookie strings or tokens):
   ```bash
   curl -H "Authorization: Bearer YOUR_RELAY_TOKEN" \
     "https://<your-service>.onrender.com/health/cookies?strict=1&notify=1"
   ```
   - `?refresh=1` bypasses the 5-minute health cache.
   - `?strict=1` returns HTTP `503` when any cookie is invalid, revoked, or expiring soon.
   - `?notify=1` posts a sanitized alert summary to `ALERT_WEBHOOK_URL` when unhealthy.

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `7001` | HTTP listen port (injected automatically by Render) |
| `ACCESS_KEY` | — | Optional secret key protecting all endpoints except `/health` (`/<key>/...`, `?key=`, `X-API-Key`, or `Bearer`) |
| `PROVIDERS` | *(all)* | Comma-separated VietStream providers (e.g. `kkphim,nguonc,phim4k`) |
| `KKPHIM_API_URL` | `https://phimapi.com` | KKphim API |
| `NGUONC_API_URL` | `https://phim.nguonc.com/api` | NguonC API |
| `PHIM4K_API_URL` | `https://vsmov.com/api` | Phim4K / VSMOV API |
| `PHIM4K_WORKER_URL` | — | Optional Cloudflare Worker (`cloudflare-worker/phim4k-proxy.mjs`) to strip fake PNG headers on Phim4K segments |
| `XEM20_SITE_URL` | `https://xem20.net` | Xem20 API base URL |
| `XEM20_LOGIN` / `XEM20_PASSWORD` | — | Optional Xem20 credentials for auto-login (set as secrets on Render). Needs **both** *or* `XEM20_BEARER_TOKEN`; otherwise the provider hides itself |
| `XEM20_BEARER_TOKEN` | — | Optional static Xem20 Bearer token. If set, used directly without calling `/login` (avoids the 10-logins/hour rate limit). Replace when expired |
| `XEM20_RELAY_URL` / `XEM20_RELAY_TOKEN` | `<PHIM4K_WORKER_URL>/xem20` / — | Optional Xem20 relay if datacenter IP hits HTTP 520 (`none` to disable) |
| `OPHIM_API_URL` | `https://www.ophim.live` | OPhim API |
| `VNSTREAM_API_URL` | *(cobephim API)* | VnStream API |
| `VNSTREAM_SITE_URL` | `https://cobephim.help` | VnStream site URL |
| `RELAY_TOKEN` | `ACCESS_KEY` | Optional separate secret protecting `/cookies` and `/health/cookies` (falls back to `ACCESS_KEY`; fail-closed `503` if neither is set) |
| `FEBBOX_COOKIES` | — | Comma/newline-separated FebBox `ui` cookies for central rotation (also reads `FEBBOX_COOKIE`, `_2`..`_4`) |
| `ALERT_WARN_DAYS` | `30` | Days before JWT expiry to flag `expiringSoon` in `/health/cookies` |
| `ALERT_WEBHOOK_URL` | — | Optional Discord/Slack/generic webhook URL for `/health/cookies?notify=1` alerts |
| `SHOWBOX_ORIGIN_IP` | `40.160.33.57` | ShowBox origin IP for Cloudflare bypass |
| `SHOWBOX_ORIGIN_HOST` | `www.showbox.media` | `Host` header sent to ShowBox origin |
| `SHOWBOX_RELAY_TIMEOUT` | `15000` | Upstream timeout for `/index/share_link` (ms) |
| `CINEMETA_URL` | `https://v3-cinemeta.strem.io` | Cinemeta metadata lookup |
| `TIMEOUT` / `TIMEOUT_STREAM` | `8000` / `9000` | Provider HTTP timeouts (ms) |
| `DEBUG` | — | Set `1` for verbose catalog logs |

See [`.env.example`](.env.example) for a template and [`XEM20-API-NOTES.md`](XEM20-API-NOTES.md) for Xem20 details.

## Local Development & Testing

Requires Node.js ≥ 18.

```bash
npm ci
npm test          # runs both addon and Nuvio plugin offline test suites
npm start         # starts unified server on http://localhost:7001
```

Optional standalone relay (if you ever want the ShowBox relay without Express):

```bash
npm run start:relay   # listens on :8788
```

## Docker

```bash
docker build -t stream-nuvio-fusion .
docker run -d -p 7001:7001 --name stream-nuvio-fusion stream-nuvio-fusion
```

Also includes [`fly.toml`](fly.toml) and [`railway.json`](railway.json).

## Optional: Cloudflare Worker for Phim4K

`cloudflare-worker/phim4k-proxy.mjs` strips fake PNG headers from Phim4K MPEG-TS segments at the edge (and can also relay Xem20 at `/xem20`). Deploy via Wrangler (`cd cloudflare-worker && npx wrangler deploy`) or the Cloudflare Dashboard, then set `PHIM4K_WORKER_URL` on Render.

## Troubleshooting: Xem20 HTTP 520 on Render

If Render logs show:

```text
[xem20] catalog "phim-bo" HTTP 520
[xem20] catalog "phim-le" HTTP 520
[xem20] search HTTP 520
```

`xem20.net` is dropping connections from Render's datacenter IP via Cloudflare `HTTP 520` (even when `XEM20_LOGIN`/`XEM20_PASSWORD` or `XEM20_BEARER_TOKEN` are valid). Mitigations:

1. **Cloudflare Worker relay (recommended first try):** deploy the latest [`cloudflare-worker/phim4k-proxy.mjs`](cloudflare-worker/phim4k-proxy.mjs) (which forwards `authorization`, `x-xem14-*`, and upstream `Date` on `/xem20/*`) and set `PHIM4K_WORKER_URL` on Render (auto-enables `<PHIM4K_WORKER_URL>/xem20`) or set `XEM20_RELAY_URL` explicitly (plus optional `XEM20_RELAY_TOKEN` matching the Worker's `RELAY_TOKEN`). You can confirm the relay is active in authenticated `/health` (`"xem20Relay": true`) and on `/`.
2. **Residential IP relay:** if `xem20.net` also blocks Cloudflare Worker egress, run a relay on a home machine / Vietnamese IP exposed via a free `cloudflared` tunnel and point `XEM20_RELAY_URL` to it.
3. **Bypass Render via the Nuvio Plugin:** install `/nuvio-plugin/manifest.json` in Nuvio and configure `xem20User`/`xem20Pass` in plugin settings so Xem20 API requests originate from your device's network directly.
