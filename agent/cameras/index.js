import { V720Camera } from './v720.js';
import { V380Camera } from './v380.js';

export const DEFAULT_CAMERAS = [
  {
    id: 'v720',
    name: 'Home Camera 01',
    model: 'V720',
    host: '192.168.1.3',
  },
  {
    id: 'v380',
    name: 'Home Camera 02',
    model: 'V380',
    host: '192.168.1.4',
  },
];

function createAdapter(camDef, config, logger) {
  const timeoutMs = config.cameras.timeoutMs;
  if (camDef.model === 'V720') {
    return new V720Camera({
      id: camDef.id,
      name: camDef.name,
      host: config.cameras.v720.host || camDef.host,
      mac: config.cameras.v720.mac,
      streamUrl: config.cameras.v720.streamUrl,
      timeoutMs,
      logger,
    });
  }
  if (camDef.model === 'V380') {
    return new V380Camera({
      id: camDef.id,
      name: camDef.name,
      host: config.cameras.v380.host || camDef.host,
      mac: config.cameras.v380.mac,
      port: config.cameras.v380.port,
      streamUrl: config.cameras.v380.streamUrl,
      bridgeConfig: config.cameras.v380.bridge,
      timeoutMs,
      logger,
    });
  }
  throw new Error(`Unsupported camera model "${camDef.model}"`);
}

/** Manages configured camera adapters and lightweight periodic health checks. */
export function createCameraManager({ config, state, scheduler, logger }) {
  const adapters = DEFAULT_CAMERAS.map((def) => createAdapter(def, config, logger));
  const lastReported = new Map();

  async function checkAll() {
    const results = await Promise.allSettled(adapters.map((cam) => cam.healthCheck()));
    const snapshots = [];

    for (let i = 0; i < adapters.length; i += 1) {
      const cam = adapters[i];
      const res = results[i];
      const snap = res.status === 'fulfilled' ? res.value : cam.getStatus();
      snapshots.push(snap);

      const prev = lastReported.get(cam.id);
      if (!prev || prev.status !== snap.status || prev.streamUrl !== snap.streamUrl) {
        logger.info(`Camera "${snap.id}" status: ${snap.status}`, {
          host: snap.host,
          streamType: snap.streamType,
          quality: snap.quality,
          reason: snap.reason,
        });
        lastReported.set(cam.id, { status: snap.status, streamUrl: snap.streamUrl });
      }
    }

    state.setCameras(snapshots);
    return snapshots;
  }

  async function initialize() {
    for (const cam of adapters) {
      await cam.initialize();
    }
    await checkAll();
    if (!scheduler.has('camera-health')) {
      scheduler.register('camera-health', config.cameras.checkIntervalMs, checkAll);
    }
    scheduler.start('camera-health');
    logger.info(`Camera health monitor active (every ${config.cameras.checkIntervalMs} ms)`);
  }

  function getHeartbeatStates() {
    return adapters.map((cam) => {
      const s = cam.getStatus();
      return {
        id: s.id,
        status: s.status,
        streamUrl: s.streamUrl,
        streamType: s.streamType,
        quality: s.quality,
        reason: s.reason,
      };
    });
  }

  async function disconnectAll() {
    scheduler.stop('camera-health');
    await Promise.allSettled(adapters.map((cam) => cam.disconnect()));
  }

  return {
    initialize,
    checkAll,
    getHeartbeatStates,
    disconnectAll,
    getAdapters: () => [...adapters],
  };
}
