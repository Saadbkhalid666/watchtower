import { agentConfig } from './agent-config';
import { resolveStream } from './camera-streams';

export const isFresh = (agent, t = Date.now()) => Boolean(agent?.last_heartbeat) && t - new Date(agent.last_heartbeat).getTime() < agentConfig().staleMs;

/**
 * Three independent states are derived here and never conflated:
 *   agent online  -> agent.status
 *   camera online -> live[id].state   (reported by the agent after a real LAN/TCP check)
 *   stream ready  -> live[id].streamAvailable (agent verified browser-playable bytes)
 * live[id].stage + message explain exactly which link in the chain is broken.
 */
export function buildSnapshot(cameras, agent) {
  const live = {};
  const cfg = agentConfig();
  if (cfg.demo) {
    cameras.forEach((c, i) => { live[c.id] = { state: !c.enabled ? 'disabled' : i % 2 === 0 ? 'online' : 'offline', demo: true, stage: 'demo', message: 'Demo mode — sample state only, no real video feed.', streamUrl: null, streamType: 'none', quality: null, streamAvailable: false, reason: null }; });
    return { mode: 'demo', agent: { status: 'demo', id: 'demo-agent', name: 'Demo agent', lastHeartbeat: null, version: null }, live };
  }
  const fresh = isFresh(agent);
  const reported = Object.fromEntries((agent?.camera_states || []).map((s) => [s.id, s]));
  const agentMsg = !agent
    ? (cfg.tokenConfigured ? 'No agent has ever connected. Start the WATCHTOWER agent on the HP laptop (agent/README.md) and make sure WATCHTOWER_API_URL and AGENT_TOKEN match this deployment.' : 'AGENT_TOKEN is not set on the server, so every agent request is rejected. Add it in your environment variables and redeploy.')
    : `Agent "${agent.name}" has not sent a heartbeat for over ${Math.round(cfg.staleMs / 1000)}s (last: ${agent.last_heartbeat || 'never'}). It is not running, cannot reach WATCHTOWER, or its token is wrong — run "npm run agent:diagnose" on the laptop.`;
  for (const c of cameras) {
    const r = reported[c.id];
    let state, stage, message;
    if (!c.enabled) { state = 'disabled'; stage = 'camera_disabled'; message = 'This camera is disabled in WATCHTOWER.'; }
    else if (!fresh) { state = 'offline'; stage = agent ? 'agent_offline' : 'agent_not_registered'; message = agentMsg; }
    else if (!r) { state = 'offline'; stage = 'camera_unreported'; message = 'The agent is online but did not report this camera ID.'; }
    else { state = ['online', 'connecting', 'offline'].includes(r.status) ? r.status : 'offline'; stage = state === 'offline' ? 'camera_unreachable' : state === 'connecting' ? 'camera_connecting' : 'camera_reachable'; message = r.reason || null; }
    const s = resolveStream(c, r, state);
    if (s.url) { stage = 'stream_available'; message = 'Stream available.'; }
    else if (state === 'online' && stage === 'camera_reachable') { stage = r?.streamType === 'none' && r?.reason?.includes('bridge failed') ? 'stream_failed' : 'stream_unavailable'; }
    live[c.id] = { state, demo: false, stage, message, streamUrl: s.url, streamType: s.type, quality: state === 'online' ? r?.quality || null : null, streamAvailable: Boolean(s.url), reason: r?.reason || null };
  }
  return { mode: 'live', agent: { status: !agent ? 'not_registered' : fresh ? 'online' : 'offline', id: agent?.id || null, name: agent?.name || null, lastHeartbeat: agent?.last_heartbeat || null, version: agent?.version || null }, live };
}

export const mergeCameras = (cameras, snap) => cameras.map((c) => ({ ...c, live: { ...snap.live[c.id], lastSeen: c.last_seen } }));
