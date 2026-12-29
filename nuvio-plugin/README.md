# Stream Nuvio Fusion — Nuvio Plugins

Unified **Nuvio** plugin repository (QuickJS runtime) combining both scrapers from
[`ting1996/stream-nuvio-fusion`](https://github.com/ting1996/stream-nuvio-fusion):

| Scraper ID | Name | Language | Provider File |
|---|---|---|---|
| `vietstream` | **VietStream** (KKphim · NguonC · Phim4K · VnStream · OPhim · Xem20) | `vi` | [`providers/vietstream.js`](providers/vietstream.js) |
| `showbox` | **ShowBox / FebBox** (4K international) | `en` | [`providers/showbox.js`](providers/showbox.js) |

## Manifest Install URL

**Recommended — hosted directly on your Render deployment (avoids `raw.githubusercontent.com` throttling/blocks):**

```
https://<your-service>.onrender.com/nuvio-plugin/manifest.json
```

If `ACCESS_KEY` is configured on Render, include it as a path prefix:

```
https://<your-service>.onrender.com/<ACCESS_KEY>/nuvio-plugin/manifest.json
```

**Fallback — GitHub raw:**

```
https://raw.githubusercontent.com/ting1996/stream-nuvio-fusion/main/nuvio-plugin/manifest.json
```

## Installation in Nuvio

> **Important:** You must use the **full** build from
> [NuvioMobile GitHub Releases](https://github.com/NuvioMedia/NuvioMobile/releases)
> (or NuvioTV). The **Google Play** build (`playstore` flavor) disables plugins entirely.

1. Open **Nuvio → Settings → Plugins → + / Add repository** and paste the manifest URL above.
2. Enable **VietStream** and/or **ShowBox / FebBox (4K international)**.

## ShowBox / FebBox Settings (v1.5.0)

Open **Settings → Plugins → Stream Nuvio Fusion → ShowBox / FebBox (4K international) → ⚙️ Settings**:

- **FebBox / FebCloud Cookie #1** *(or comma/newline list)*: paste one `ui` cookie value from `https://www.febcloud.com` (or `https://www.febbox.com`), or multiple separated by commas/newlines (raw value or `ui=...` prefix accepted and deduplicated).
- **FebBox / FebCloud Cookie #2–#4** *(optional)*: separate slots for additional accounts to spread quota and fail over automatically.
- **Cookie Rotation Mode**: `Round-robin` *(default)*, `Random`, or `Failover only`.
- **Share Bridge Relay URL** *(optional, recommended)*: point this at your deployed Render service:
  ```
  https://<your-service>.onrender.com/index/share_link
  ```
  (If `ACCESS_KEY` is configured on Render, use `https://<your-service>.onrender.com/<ACCESS_KEY>/index/share_link` or append `?key=<ACCESS_KEY>`. Origin-only `https://<your-service>.onrender.com` also works when `ACCESS_KEY` is not set — the plugin appends `/index/share_link` automatically.)
- **Relay Auth Token** *(optional)*: set to your Render `ACCESS_KEY` (or separate `RELAY_TOKEN` if configured) to fetch centrally managed cookies from `https://<your-service>.onrender.com/cookies` (cached 5 min on-device; merges with and falls back to local slots).
- **TMDB API Key** *(optional)*: only needed if Nuvio does not inject `TMDB_API_KEY`.
- **Debug Mode**: shows a diagnostic stream item when 0 streams are found.

Streams display file size, codecs, HDR, and audio info and are sorted by quality/details (v1.4.0).

## VietStream Settings

- **Disable individual sources**: pass `{ "disable": ["ophim", "vnstream"] }` in plugin settings.
- **Xem20 account**: configure `{ "xem20User": "email@example.com", "xem20Pass": "password" }` (not hard-coded). Without credentials, Xem20 is skipped cleanly. See [`../XEM20-API-NOTES.md`](../XEM20-API-NOTES.md) for API details.

## Offline Tests (Node.js ≥ 18)

```bash
node --test nuvio-plugin/test/*.test.js
```

Live probes (require network):

```bash
node nuvio-plugin/test/test.js
node nuvio-plugin/test/showbox-live.cjs inception
```
