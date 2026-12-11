/** Maintains live in-memory agent runtime state for heartbeats and local health checks. */

export function createAgentState({ agentId, agentName, agentVersion }) {
  const startedAt = Date.now();
  const state = {
    agentId,
    agentName,
    agentVersion,
    startedAt: new Date(startedAt).toISOString(),
    registered: false,
    lastRegisteredAt: null,
    connectionStatus: 'starting',
    lastHeartbeatAttempt: null,
    lastSuccessfulHeartbeat: null,
    consecutiveFailures: 0,
    lastError: null,
    serverTimeOffsetMs: null,
    serverCameras: [],
    cameras: [],
  };

  return {
    markRegistered(response) {
      state.registered = true;
      state.lastRegisteredAt = new Date().toISOString();
      state.connectionStatus = 'connected';
      state.consecutiveFailures = 0;
      state.lastError = null;
      if (Array.isArray(response?.cameras)) state.serverCameras = response.cameras;
      if (response?.serverTime) {
        state.serverTimeOffsetMs = new Date(response.serverTime).getTime() - Date.now();
      }
    },

    markHeartbeatAttempt() {
      state.lastHeartbeatAttempt = new Date().toISOString();
    },

    markHeartbeatSuccess(response) {
      state.lastSuccessfulHeartbeat = new Date().toISOString();
      state.connectionStatus = 'connected';
      state.consecutiveFailures = 0;
      state.lastError = null;
      if (Array.isArray(response?.cameras)) state.serverCameras = response.cameras;
      if (response?.serverTime) {
        state.serverTimeOffsetMs = new Date(response.serverTime).getTime() - Date.now();
      }
    },

    markHeartbeatFailure(message) {
      state.consecutiveFailures += 1;
      state.connectionStatus = state.registered ? 'reconnecting' : 'disconnected';
      state.lastError = {
        message: String(message || 'Unknown error').slice(0, 300),
        at: new Date().toISOString(),
      };
    },

    markShuttingDown() {
      state.connectionStatus = 'stopping';
    },

    setCameras(cameras) {
      state.cameras = Array.isArray(cameras) ? cameras : [];
    },

    getServerCameraEnabled(cameraId) {
      const found = state.serverCameras.find((c) => c.id === cameraId);
      return found ? Boolean(found.enabled) : true;
    },

    getConsecutiveFailures() {
      return state.consecutiveFailures;
    },

    isRegistered() {
      return state.registered;
    },

    getSnapshot() {
      return {
        agentId: state.agentId,
        agentName: state.agentName,
        agentVersion: state.agentVersion,
        startedAt: state.startedAt,
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        registered: state.registered,
        lastRegisteredAt: state.lastRegisteredAt,
        connectionStatus: state.connectionStatus,
        lastHeartbeatAttempt: state.lastHeartbeatAttempt,
        lastSuccessfulHeartbeat: state.lastSuccessfulHeartbeat,
        consecutiveFailures: state.consecutiveFailures,
        lastError: state.lastError,
        cameras: state.cameras,
      };
    },
  };
}
