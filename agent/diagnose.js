// Run on the HP laptop:  npm run diagnose   (from agent/)  or  npm run agent:diagnose (repo root)
import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createApiClient } from './api-client.js';
import { createCameraManager } from './cameras/index.js';

const ok = (m) => console.log(`  [ OK ] ${m}`), bad = (m) => console.log(`  [FAIL] ${m}`), info = (m) => console.log(`  [info] ${m}`);
let config;
try { config = loadConfig(); } catch (e) { console.log('1. Configuration'); bad(e.message); process.exit(1); }
const logger = createLogger({ level: 'error', secrets: [config.agentToken] });

console.log('1. Configuration'); ok(`agent/.env ${config.loadedEnvFile ? 'loaded' : 'NOT found (using process env)'}; API ${config.apiUrl}; token set (${config.agentToken.length} chars)`);
if (/localhost|127\.0\.0\.1/.test(config.apiUrl)) info('WATCHTOWER_API_URL points to this laptop. For the deployed site use https://<your-app>.vercel.app');

console.log('2. Can this laptop reach WATCHTOWER?');
try { const r = await fetch(config.apiUrl + '/login', { signal: AbortSignal.timeout(10000) }); ok(`HTTP ${r.status} from ${config.apiUrl}`); }
catch (e) { bad(`Network error: ${e?.cause?.code || e.message} — check internet, URL, firewall`); }

console.log('3. Cameras (LAN, from this laptop)');
const mgr = createCameraManager({ config, state: { setCameras() {} }, scheduler: { has: () => true, register() {}, start() {}, stop() {} }, logger });
const v380 = config.cameras.v380.bridge;
console.log(`   V380 bridge: ${v380.enabled ? `enabled (device ${v380.deviceId}, mode ${v380.mode}); verifying real frames…` : 'disabled (set V380_DEVICE_ID + V380_PASSWORD to enable)'}`);
if (v380.enabled) {
  const { V380Bridge } = await import('./bridge/v380-bridge.js');
  const br = new V380Bridge({ ...v380, host: config.cameras.v380.host, port: config.cameras.v380.port }, logger);
  const r = await br.verifyOnce(15000);
  (r.ok ? ok : bad)(r.ok ? `v380 video: VERIFIED JPEG ${r.width}x${r.height}` : `v380 video: ${r.kind}: ${r.error}`);
  br.session?.stop();
}
for (const c of await mgr.checkAll()) {
  (c.status === 'online' ? ok : bad)(`${c.id} ${c.host}: ${c.status} — ${c.reason}`);
  info(`   stream: ${c.streamUrl ? `AVAILABLE (${c.streamType})` : 'not available'}; details: ${JSON.stringify(c.diagnostics)}`);
}

console.log('4. Registration + token (sends the real camera results above)');
try { const r = await createApiClient(config, logger).register({ agentId: config.agentId, name: config.agentName, version: config.agentVersion, cameras: mgr.getHeartbeatStates() }); ok(`registered; server knows cameras: ${(r.cameras || []).map((c) => c.id).join(', ') || 'NONE (cameras table empty!)'}`); }
catch (e) {
  bad(e.message);
  if (e.status === 401) info('Token mismatch: AGENT_TOKEN here must equal AGENT_TOKEN in Vercel (no spaces/quotes).');
  if (e.status === 503) info('Server has no AGENT_TOKEN set. Add it in Vercel env vars and redeploy.');
  if (e.status === 500) info('Database problem on the server (see message above). Run supabase/migrations/0002_repair.sql.');
  if (e.status === 404) info('Wrong URL or an old deployment without /api/agent/register.');
}

