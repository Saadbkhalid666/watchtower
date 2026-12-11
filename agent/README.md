# WATCHTOWER Standalone CCTV Agent

Lightweight, zero-dependency Node.js ES-module agent designed to run independently on Windows 10 (including older hardware such as an HP Pavilion dv5 with Intel Core 2 Duo, 4 GB RAM, and HDD) and report local CCTV status and heartbeats to WATCHTOWER over outbound HTTP/HTTPS.

## Features

- Outbound-only communication (`POST /api/agent/register`, `POST /api/agent/heartbeat`) — no router port forwarding or exposed camera ports.
- Bearer token authentication (`AGENT_TOKEN` only — never uses Supabase service-role credentials).
- 15-second non-overlapping heartbeat scheduler with exponential backoff + jitter on temporary network loss.
- Local-only health check server (`http://127.0.0.1:8787/health`).
- Honest, lightweight camera adapters for `v720` (`192.168.1.3`) and `v380` (`192.168.1.4`) that verify real connectivity/frames without heavy CPU polling or transcoding.
- Secret-redacting timestamped logger (`INFO`, `WARN`, `ERROR`, `DEBUG`).
- Graceful shutdown on `SIGINT`, `SIGTERM`, and `SIGBREAK`.

## Requirements

- **Node.js 20 LTS** (or any Node.js `>=18.17.0`, 64-bit Windows installer).
- No Docker, no VM, no TypeScript, no external npm packages required.

## Setup

1. Copy the environment template:

   ```powershell
   cd agent
   copy .env.example .env
   ```

2. Edit `agent\.env` and set:
   - `WATCHTOWER_API_URL`: `http://localhost:3000` (local dev) or `https://your-watchtower-domain.vercel.app` (production).
   - `AGENT_TOKEN`: the **exact same** `AGENT_TOKEN` configured in WATCHTOWER's `.env.local` / Vercel environment variables.

3. Install (validates package setup; zero third-party packages are pulled):

   ```powershell
   npm install
   ```

## Running

From inside `agent/`:

```powershell
npm start
```

Or from the repository root (`d:\watchtower`):

```powershell
npm run agent:start
```

Local health endpoint (from the same laptop only):

```powershell
Invoke-RestMethod http://127.0.0.1:8787/health
```

## Windows 10 Background & Auto-Start Deployment (HP Pavilion dv5)

### Option A: PowerShell runner + Task Scheduler (built-in)

`run-agent.ps1` is included in this folder. It starts the agent, logs to `logs\agent.log`, and restarts after an unexpected exit.

```powershell
cd C:\path\to\agent          # or your repo's agent\ folder
copy .env.example .env       # once — then edit tokens / V380 credentials
.\run-agent.ps1              # supervised loop
.\run-agent.ps1 -Once        # single run
.\run-agent.ps1 -Diagnose    # connectivity + camera checks
.\run-agent.ps1 -InstallTask # register "WATCHTOWER CCTV Agent" at startup (+30s delay)
.\run-agent.ps1 -UninstallTask
```

If PowerShell blocks the script:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

Inspect logs:

```powershell
Get-Content .\logs\agent.log -Tail 50 -Wait
```

### Option B: NSSM (Non-Sucking Service Manager, recommended Windows Service)

1. Download `nssm.exe` (64-bit) to `C:\tools\nssm.exe`.
2. Run in an Administrator PowerShell:

   ```powershell
   C:\tools\nssm.exe install WatchtowerAgent "C:\Program Files\nodejs\node.exe" "C:\watchtower-agent\index.js"
   C:\tools\nssm.exe set WatchtowerAgent AppDirectory "C:\watchtower-agent"
   C:\tools\nssm.exe set WatchtowerAgent AppStdout "C:\watchtower-agent\logs\agent.log"
   C:\tools\nssm.exe set WatchtowerAgent AppStderr "C:\watchtower-agent\logs\agent.err.log"
   C:\tools\nssm.exe set WatchtowerAgent AppRotateFiles 1
   C:\tools\nssm.exe set WatchtowerAgent AppRotateBytes 5242880
   C:\tools\nssm.exe set WatchtowerAgent Start SERVICE_AUTO_START
   C:\tools\nssm.exe start WatchtowerAgent
   ```

3. Manage the service:

   ```powershell
   Get-Service WatchtowerAgent
   Restart-Service WatchtowerAgent
   ```

## Diagnose problems

```powershell
npm run diagnose        # inside agent/   (or: npm run agent:diagnose from the repo root)
```
It checks, in order: config → reach WATCHTOWER → token/registration/database → each camera (ping, ARP MAC identity, V380 TCP 8800). Meaning of the dashboard messages:

| Dashboard says | Meaning / fix |
|---|---|
| "No agent has ever connected" | Agent never started or never got a 200. Run `npm run diagnose`. |
| "AGENT_TOKEN is not set on the server" | Add `AGENT_TOKEN` to Vercel env vars and redeploy. |
| Activity: "Agent auth failed" | Token differs between agent/.env and Vercel. |
| "has not sent a heartbeat for over 45s" | Agent stopped, laptop asleep, or no internet. |
| "unreachable on LAN" | Camera off, other Wi-Fi/subnet, or its IP changed. |
| "MAC … is not this camera's" | Router gave that IP to another device; update the IP/DHCP reservation. |
| "Camera online — no video stream yet" | Agent online + camera reachable, but no verified browser stream (see below). |

## Camera compatibility (honest status)
- **V380 (TCP 8800):** reachability is verified; the proprietary binary video protocol is **not decoded** here, so no stream is claimed.
- **V720 (rtthread):** closed local ports; it talks to `*.naxclow.com`. Video needs a local DNS redirect plus the `dbuezas/a9-camera-ha-add-on` emulator (unverified on firmware 202412161756). When a bridge produces MJPEG/MP4/HLS, set `V720_STREAM_URL` / `V380_STREAM_URL`; the agent only reports it after reading real stream bytes.

## V380 local video bridge (MJPEG)

Lightweight, dependency-free JavaScript: logs in to the camera on TCP 8800 with credentials that stay in `agent/.env`, verifies real JPEG frames, and serves a token-protected MJPEG stream. No Docker, no transcoding (JPEG frames pass straight through).

**Compatibility:** implemented from the `26medias/V380-wifi-camera-reverse-engineering` protocol notes. That project documents **MJPEG cameras with deviceVersion > 30**; your camera's video format is **not yet known**. If it sends H.264/H.265 the bridge reports "unsupported" with the evidence and claims nothing.

### 1. Install / configure (HP laptop, Windows 10, Node 18+)
```powershell
cd agent
npm run bridge:selftest      # no camera needed: checks bridge logic against a SIMULATED camera
npm run bridge:discover      # prints deviceId for the camera whose MAC is 2c:c3:e6:e2:90:5a (if it answers)
npm run bridge:compat        # sends ONE deliberately invalid login to confirm the V380 protocol on :8800
```
Add to `agent/.env` (keep your existing lines):
```
V380_DEVICE_ID=<id from discover or the V380 app>
# username defaults to the device id (per the reference project). Password: set it, OR if you never set one:
V380_ALLOW_EMPTY_PASSWORD=true
V380_MAC=2C:C3:E6:E2:90:5A
V380_BRIDGE_MODE=ondemand
V380_PUBLISH_LOCAL=true
```
### 2. Test the bridge alone
```powershell
npm run bridge:probe         # logs in, grabs one frame, saves v380-frame.jpg  -> open it and confirm it is your camera
npm run bridge:serve         # then browse to the printed http://127.0.0.1:8091/stream?t=... URL
```
Wrong credentials are rejected once and then **not retried for 10 minutes** (to avoid locking the camera).

### 3. Run with the agent
`npm start` — the bridge starts with the agent. The dashboard shows **Stream: OK** only after real frames were verified **and** a viewer URL is published:
- `V380_PUBLISH_LOCAL=true` → works when you open the dashboard on **this laptop** (browser allows http://127.0.0.1).
- From other devices the dashboard is HTTPS, so the stream must be HTTPS too: run a tunnel on this laptop (e.g. `cloudflared tunnel --url http://127.0.0.1:8091`, outbound only, no router changes) and set `V380_PUBLIC_URL=https://<that-host>`. Set a long random `V380_STREAM_TOKEN` so the URL is stable. Anyone with the URL can watch — treat it like a password.

The camera serves **one session at a time**: in `ondemand` mode the bridge connects only to verify (every `V380_PROBE_INTERVAL_MS`) and while someone watches, so the phone app mostly keeps working; opening the phone app can interrupt a viewer.

## H.264 diagnosis and capture (V380 firmware that sends H.264)
Your camera logged in (deviceVersion 31) but sends **H.264** (frames start `00 00 00 01`), not MJPEG, so the JPEG bridge correctly refuses to claim a stream.
```powershell
npm run bridge:capture                 # ~8 s of real packets -> v380-capture\report.txt, sample.h264, sample.mp4, frames.jsonl
npm run bridge:capture -- --seconds 15 --out my-capture
```
Play `sample.mp4` in a browser/VLC (or `sample.h264` with `ffplay`) and confirm the picture is correct, then send `report.txt` (it contains no credentials). `sample.*` show your real camera picture — don't share them publicly.
