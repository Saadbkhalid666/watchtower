/** Outbound HTTP/HTTPS client for WATCHTOWER agent registration and heartbeats. */

export class ApiError extends Error {
  constructor(message, { status = 0, retryable = true } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function computeBackoffMs(attempt, { baseMs = 2000, maxMs = 60000 } = {}) {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const jitter = exp * (0.8 + Math.random() * 0.4);
  return Math.round(Math.min(maxMs, jitter));
}

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 422]);

export function createApiClient(config, logger) {
  async function postJson(endpointPath, payload, externalSignal) {
    const url = `${config.apiUrl}${endpointPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Request timed out')), config.requestTimeoutMs);
    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw new ApiError('Request aborted', { retryable: false });
      }
      externalSignal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${config.agentToken}`,
          'User-Agent': `watchtower-agent/${config.agentVersion}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          throw new ApiError(`Invalid JSON response from ${endpointPath} (HTTP ${res.status})`, {
            status: res.status,
            retryable: res.status >= 500,
          });
        }
      }

      if (!res.ok) {
        const detail = data?.error || `HTTP ${res.status}`;
        const retryable = !NON_RETRYABLE_STATUSES.has(res.status);
        throw new ApiError(`${endpointPath} failed: ${detail}`, { status: res.status, retryable });
      }

      if (!data || data.ok !== true) {
        throw new ApiError(`${endpointPath} returned unexpected payload`, { status: res.status, retryable: true });
      }

      return data;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const isAbort = err?.name === 'AbortError' || controller.signal.aborted;
      const msg = isAbort
        ? externalSignal?.aborted
          ? 'Request cancelled during shutdown'
          : `Request to ${endpointPath} timed out after ${config.requestTimeoutMs} ms`
        : `Network error calling ${endpointPath}: ${err?.cause?.code || err?.code || err?.message || 'unknown'}`;
      logger.debug('API request error', { endpointPath, msg });
      throw new ApiError(msg, { retryable: !externalSignal?.aborted });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    register: (payload, signal) => postJson('/api/agent/register', payload, signal),
    sendHeartbeat: (payload, signal) => postJson('/api/agent/heartbeat', payload, signal),
    computeBackoffMs,
  };
}
