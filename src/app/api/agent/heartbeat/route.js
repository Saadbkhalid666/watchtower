import { route, json, readJson } from '@/lib/utils/api';
import { applyHeartbeat } from '@/lib/agent/agent-client';
export const POST = route(async (req) => json(await applyHeartbeat(await readJson(req))), { agent: true });
