# WATCHTOWER — private CCTV monitoring

Next.js 15 (App Router, **JavaScript only**) · Tailwind 3 · Lucide · Supabase (server-side) · Vercel.
Single authorized user, two cameras (V720, V380). Status is always real: a camera is "online" only when the local agent says so. `DEMO_MODE=true` shows clearly labelled sample states (never video).

## Local development
```bash
npm install
npm run hash-password -- "a-long-password"   # prints AUTH_PASSWORD_HASH, SESSION_SECRET, AGENT_TOKEN
cp .env.example .env.local                   # fill values (escape $ in the hash as \$)
npm run dev                                  # http://localhost:3000
npm run build && npm start                   # production check
```
Without Supabase variables, data lives in server memory (a banner says so). Without auth variables the login page shows a setup error — nothing is silently accepted.

## Supabase
1. Create a project, open **SQL Editor**, run `supabase/migrations/0001_init.sql` (tables, indexes, RLS with no public policies, seeds `v720` and `v380`).
2. Copy the project URL and **service-role** key into `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`. They are used only in server code, never exposed to the browser.

## Deploy to Vercel
1. Push the repo, import it in Vercel (framework: Next.js).
2. Add env vars from `.env.example` (paste the bcrypt hash unescaped).
3. Deploy. The site works without your laptop; live video needs the agent running.

## Security model
bcrypt password check · signed JWT in an HTTP-only, `SameSite=Strict`, `Secure` (prod) cookie · middleware **and** server-side layout checks · every API route authenticated · Origin check on state-changing requests (CSRF) · login rate limit (5 failures / 15 min, per instance) · bearer token (`AGENT_TOKEN`, timing-safe) for agent endpoints · camera credentials are never stored · no stream proxy through Vercel.
Password change: the hash lives in an env var, so Settings → Security verifies your current password and generates a new hash for you to set and redeploy.

## Connecting the Windows agent (HP laptop)
The agent runs on the LAN and makes **outbound HTTPS only** — no port forwarding. Contract (also documented in `src/lib/agent/agent-client.js`):

| Call | Purpose |
|---|---|
| `POST /api/agent/register` | `{agentId, name, version?, cameras?}` once at startup |
| `POST /api/agent/heartbeat` | every 10–15 s: `{agentId, cameras:[{id,status,streamUrl?,streamType?,quality?}]}` |

Header: `Authorization: Bearer <AGENT_TOKEN>`. `id` = `v720` / `v380`; `status` = `online|offline|connecting`; `streamType` = `mjpeg|video`; `quality` = `good|fair|poor`. No heartbeat for 45 s ⇒ agent and cameras show offline. The heartbeat response returns each camera's `enabled` flag.

Stream requirements: the `streamUrl` must be **browser-playable** (MJPEG, or MP4/WebM/native HLS), served over **HTTPS** (the dashboard is HTTPS; mixed content is blocked), and protected by the agent/relay (e.g. short-lived signed URLs). RTSP cannot play in a browser — the agent must bridge it. Optionally expose `GET /health` and set the endpoint in Settings → Agent for a direct probe. Transcoding stays on the agent side (keep it light for the dv5: pass-through MJPEG where cameras allow).

## What depends on the future agent
Live video, camera online/offline telemetry, connection quality, and recordings metadata/playback (`recordings` rows + `storage_reference` URLs). Their frontends, API contracts, loading and unavailable states are done. Note: the V720/V380 vendor protocols themselves are not implemented here — that belongs in the agent.

## Structure
`src/app` (routes + `api/`), `components/{ui,layout,auth,cameras,dashboard}`, `lib/{auth,agent,database,validation,utils}`, `hooks`, `supabase/migrations`, `middleware.js`.
