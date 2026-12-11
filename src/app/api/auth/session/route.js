import { route, json } from '@/lib/utils/api';
import { authConfigured } from '@/lib/auth/token';
import { agentConfig } from '@/lib/agent/agent-config';
import { dbMode } from '@/lib/database/db';

export const GET = route(async (req) => json({
  email: req.session.email,
  issuedAt: new Date(req.session.iat * 1000).toISOString(),
  expiresAt: new Date(req.session.exp * 1000).toISOString(),
  config: { auth: authConfigured(), agentToken: agentConfig().tokenConfigured, database: dbMode(), demo: agentConfig().demo },
}));
