import { route, json, fail } from '@/lib/utils/api';
import { getSettings } from '@/lib/database/db';
import { getSnapshot, probeUrl } from '@/lib/agent/agent-client';

export const POST = route(async () => {
  const { snapshot } = await getSnapshot();
  const { agentEndpoint } = await getSettings();
  const hb = snapshot.agent.status;
  const heartbeat = hb === 'online' ? 'Heartbeat is current.' : hb === 'demo' ? 'Demo mode — no real agent.' : hb === 'not_registered' ? 'No agent has registered yet.' : 'No recent heartbeat — agent is offline.';
  if (!agentEndpoint) return json({ ok: hb === 'online', message: `${heartbeat} No agent endpoint configured for a direct health probe.` });
  const p = await probeUrl(`${agentEndpoint}/health`);
  return json({ ok: p.ok && hb === 'online', message: `${heartbeat} Endpoint: ${p.message}` });
});
