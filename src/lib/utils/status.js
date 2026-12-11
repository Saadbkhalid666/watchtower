export function systemStatus({ cameras, agent, mode }) {
  if (!cameras || !agent) return { label: 'Checking…', tone: 'neutral' };
  if (mode === 'demo') return { label: 'Demo mode', tone: 'warn' };
  if (agent.status !== 'online') return { label: 'Agent offline', tone: 'err' };
  const en = cameras.filter((c) => c.enabled), on = en.filter((c) => c.live.state === 'online');
  if (!en.length) return { label: 'No cameras enabled', tone: 'warn' };
  if (on.length === en.length) return { label: 'Operational', tone: 'ok' };
  return on.length ? { label: 'Degraded', tone: 'warn' } : { label: 'No cameras online', tone: 'err' };
}
