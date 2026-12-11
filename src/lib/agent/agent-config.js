/** Agent runtime configuration (server-side). */
export const agentConfig = () => ({
  demo: process.env.DEMO_MODE === 'true',
  tokenConfigured: Boolean(process.env.AGENT_TOKEN),
  staleMs: Number(process.env.AGENT_STALE_MS) || 45000, // heartbeat older than this => agent offline
});
