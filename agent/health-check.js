import http from 'node:http';

/** Optional localhost-only (127.0.0.1) health endpoint for diagnostics and Windows monitoring. */
export function createHealthServer({ state, config, logger }) {
  let server = null;

  function handleRequest(req, res) {
    if (!['GET', 'HEAD'].includes(req.method || '')) {
      res.writeHead(405, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath !== '/health' && urlPath !== '/') {
      res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const snap = state.getSnapshot();
    const healthy = snap.connectionStatus !== 'stopping';
    const body = {
      ok: healthy,
      status: healthy ? 'running' : 'stopping',
      agent: {
        id: snap.agentId,
        name: snap.agentName,
        version: snap.agentVersion,
        uptimeSec: snap.uptimeSec,
        startedAt: snap.startedAt,
      },
      connection: {
        status: snap.connectionStatus,
        registered: snap.registered,
        lastRegisteredAt: snap.lastRegisteredAt,
        lastHeartbeatAttempt: snap.lastHeartbeatAttempt,
        lastSuccessfulHeartbeat: snap.lastSuccessfulHeartbeat,
        consecutiveFailures: snap.consecutiveFailures,
        lastError: snap.lastError,
      },
      cameras: snap.cameras,
    };

    res.writeHead(healthy ? 200 : 503, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') res.end();
    else res.end(JSON.stringify(body, null, 2));
  }

  function start() {
    if (!config.healthCheckEnabled) {
      logger.debug('Local health check endpoint disabled by configuration');
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      server = http.createServer(handleRequest);
      server.on('error', (err) => {
        logger.warn('Local health check server error (continuing without it)', { error: err.message });
        server = null;
        resolve();
      });
      server.listen(config.healthCheckPort, config.healthCheckHost, () => {
        logger.info(`Local health endpoint listening on http://${config.healthCheckHost}:${config.healthCheckPort}/health`);
        resolve();
      });
    });
  }

  function stop() {
    if (!server) return Promise.resolve();
    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  return { start, stop };
}
