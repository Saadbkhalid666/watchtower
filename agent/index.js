import { loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createAgentState } from './agent-state.js';
import { createScheduler } from './scheduler.js';
import { createApiClient } from './api-client.js';
import { createCameraManager } from './cameras/index.js';
import { createHeartbeatService } from './heartbeat.js';
import { createHealthServer } from './health-check.js';

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(`[${new Date().toISOString()}] [ERROR] Configuration error: ${err.message}`);
    process.exit(1);
  }

  const logger = createLogger({
    level: config.logLevel,
    secrets: [config.agentToken, config.cameras.v380.bridge.password, config.cameras.v380.bridge.token].filter(Boolean),
  });

  logger.info('Starting WATCHTOWER standalone CCTV agent', {
    agentId: config.agentId,
    agentName: config.agentName,
    version: config.agentVersion,
    apiUrl: config.apiUrl,
    heartbeatIntervalMs: config.heartbeatIntervalMs,
    nodeVersion: process.version,
    platform: process.platform,
  });

  if (config.isInsecureRemote) {
    logger.warn('WATCHTOWER_API_URL is non-local and uses HTTP; use HTTPS in production');
  }

  const state = createAgentState({
    agentId: config.agentId,
    agentName: config.agentName,
    agentVersion: config.agentVersion,
  });

  const scheduler = createScheduler(logger);
  const apiClient = createApiClient(config, logger);
  const cameraManager = createCameraManager({ config, state, scheduler, logger });
  const heartbeatService = createHeartbeatService({
    apiClient,
    state,
    cameraManager,
    scheduler,
    config,
    logger,
  });
  const healthServer = createHealthServer({ state, config, logger });

  const shutdownController = new AbortController();
  let shuttingDown = false;

  async function shutdown(signalName) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signalName}; shutting down gracefully...`);
    state.markShuttingDown();
    shutdownController.abort(new Error(`Shutdown on ${signalName}`));

    try {
      heartbeatService.stop();
      await cameraManager.disconnectAll();
      await scheduler.stopAll();
      await healthServer.stop();
      logger.info('Agent stopped cleanly');
    } catch (err) {
      logger.error('Error during shutdown', { error: err?.message || String(err) });
    } finally {
      process.exit(0);
    }
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGBREAK', () => void shutdown('SIGBREAK'));

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception (keeping agent alive if non-fatal)', {
      name: err?.name,
      message: err?.message || String(err),
    });
  });

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    logger.error('Unhandled promise rejection', { message: msg });
  });

  await healthServer.start();
  await cameraManager.initialize();
  await heartbeatService.start(shutdownController.signal);
}

main().catch((err) => {
  console.error(`[${new Date().toISOString()}] [ERROR] Fatal startup failure: ${err?.message || String(err)}`);
  process.exit(1);
});
