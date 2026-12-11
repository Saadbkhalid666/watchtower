/** Registration & 15-second heartbeat loop with automatic reconnection. */

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createHeartbeatService({ apiClient, state, cameraManager, scheduler, config, logger }) {
  let inFlight = false;
  let started = false;
  let stopSignal = null;

  function buildPayload(includeCameras = true) {
    return {
      agentId: config.agentId,
      name: config.agentName,
      version: config.agentVersion,
      cameras: includeCameras ? cameraManager.getHeartbeatStates() : [],
    };
  }

  async function sendOnce() {
    if (inFlight || stopSignal?.aborted) return false;
    inFlight = true;
    state.markHeartbeatAttempt();
    try {
      const wasFailing = state.getConsecutiveFailures() > 0;
      const res = await apiClient.sendHeartbeat(buildPayload(true), stopSignal);
      state.markHeartbeatSuccess(res);
      if (wasFailing) {
        logger.info('WATCHTOWER connection recovered; heartbeat succeeded');
      } else {
        logger.debug('Heartbeat acknowledged', { serverTime: res.serverTime });
      }
      return true;
    } catch (err) {
      state.markHeartbeatFailure(err.message);
      if (err.status === 401 || err.status === 503) {
        logger.error('Heartbeat rejected by server', { status: err.status, error: err.message });
      } else {
        logger.warn('Heartbeat failed; will retry automatically', {
          attempt: state.getConsecutiveFailures(),
          error: err.message,
        });
      }
      return false;
    } finally {
      inFlight = false;
    }
  }

  async function registerWithRetry(signal) {
    let attempt = 0;
    while (!signal.aborted) {
      attempt += 1;
      try {
        const res = await apiClient.register(buildPayload(true), signal);
        state.markRegistered(res);
        logger.info('Agent registered with WATCHTOWER', {
          agentId: config.agentId,
          serverTime: res.serverTime,
          camerasConfigured: Array.isArray(res.cameras) ? res.cameras.length : 0,
        });
        return true;
      } catch (err) {
        if (signal.aborted) return false;
        state.markHeartbeatFailure(err.message);
        const waitMs = err.retryable === false
          ? 30000
          : apiClient.computeBackoffMs(attempt, { baseMs: 2000, maxMs: 30000 });
        logger.warn(`Registration failed; retrying in ${Math.round(waitMs / 1000)}s`, {
          attempt,
          status: err.status || undefined,
          error: err.message,
        });
        await sleep(waitMs, signal);
      }
    }
    return false;
  }

  async function start(signal) {
    if (started) return;
    started = true;
    stopSignal = signal;

    const registered = await registerWithRetry(signal);
    if (!registered || signal.aborted) return;

    // Send first heartbeat immediately after registration.
    await sendOnce();
    if (signal.aborted) return;

    if (!scheduler.has('heartbeat')) {
      scheduler.register('heartbeat', config.heartbeatIntervalMs, sendOnce);
    }
    scheduler.start('heartbeat');
    logger.info(`Heartbeat scheduler active (every ${config.heartbeatIntervalMs} ms)`);
  }

  function stop() {
    scheduler.stop('heartbeat');
    started = false;
  }

  return { start, stop, sendOnce };
}
