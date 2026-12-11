import { route, json } from '@/lib/utils/api';
import { getSnapshot } from '@/lib/agent/agent-client';
import { agentConfig } from '@/lib/agent/agent-config';

export const GET = route(async () => {
  const { snapshot } = await getSnapshot();
  return json({ mode: snapshot.mode, agent: snapshot.agent, cameras: snapshot.live, tokenConfigured: agentConfig().tokenConfigured });
});
