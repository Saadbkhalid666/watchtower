import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AGENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const VALID_LEVELS = new Set(['debug', 'info', 'warn', 'error']);
const AGENT_ID_RE = /^[A-Za-z0-9_-]{3,64}$/;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

/** Parses agent/.env without overriding pre-existing environment variables. */
function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return false;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = val;
    }
  }
  return true;
}

function parseIntRange(name, raw, fallback, min, max) {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max} (got "${raw}")`);
  }
  return n;
}

function parseUrl(name, raw) {
  if (!raw || !raw.trim()) {
    throw new Error(`${name} is required. Set it in agent/.env (see agent/.env.example).`);
  }
  let u;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error(`${name} must be a valid http:// or https:// URL`);
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error(`${name} must use http: or https:`);
  }
  if (u.username || u.password) {
    throw new Error(`${name} must not contain embedded credentials`);
  }
  return raw.trim().replace(/\/+$/, '');
}

function parseOptionalStreamUrl(name, raw) {
  if (!raw || !raw.trim()) return null;
  const u = new URL(raw.trim());
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error(`${name} must use http: or https:`);
  }
  return u.toString();
}

function parseMac(name, raw, fallback) {
  const v = (raw || fallback || '').trim();
  if (!v) return null;
  if (!/^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(v)) throw new Error(`${name} must look like aa:bb:cc:dd:ee:ff`);
  return v.toLowerCase().replace(/-/g, ':');
}

function parseBridge(env, host, port) {
  const idRaw = (env.V380_DEVICE_ID || '').trim();
  const deviceId = idRaw ? parseIntRange('V380_DEVICE_ID', idRaw, 0, 1, 4294967295) : null;
  const password = env.V380_PASSWORD || '';
  const allowEmptyPassword = env.V380_ALLOW_EMPTY_PASSWORD === 'true';
  if (password && (!/^[\x20-\x7e]+$/.test(password) || password.length > 48)) {
    throw new Error('V380_PASSWORD must be printable ASCII, max 48 characters');
  }
  const mode = (env.V380_BRIDGE_MODE || 'ondemand').toLowerCase();
  if (!['ondemand', 'always'].includes(mode)) throw new Error('V380_BRIDGE_MODE must be ondemand or always');
  const publicUrl = (env.V380_PUBLIC_URL || '').trim().replace(/\/$/, '');
  if (publicUrl) {
    let u;
    try { u = new URL(publicUrl); } catch { /* handled below */ }
    if (!u || u.protocol !== 'https:' || u.username) {
      throw new Error('V380_PUBLIC_URL must be an https:// URL without credentials');
    }
  }
  let credentialIssue = null;
  if (!deviceId) {
    credentialIssue = 'V380_DEVICE_ID is not set (the number printed on the camera / shown in the V380 app).';
  } else if (!password && !allowEmptyPassword) {
    credentialIssue = 'V380_PASSWORD is not set. If your camera has no password, set V380_ALLOW_EMPTY_PASSWORD=true to make ONE login attempt with an empty password.';
  }
  return {
    enabled: Boolean(deviceId && (password || allowEmptyPassword)) && env.V380_BRIDGE_ENABLED !== 'false',
    allowEmptyPassword,
    credentialIssue,
    blockFile: path.join(AGENT_DIR, '.v380-auth-block.json'),
    host,
    port,
    deviceId,
    password,
    username: (env.V380_USERNAME || '').trim() || String(deviceId || ''),
    mode,
    httpPort: parseIntRange('V380_BRIDGE_PORT', env.V380_BRIDGE_PORT, 8091, 1, 65535),
    bindHost: (env.V380_BRIDGE_BIND || '127.0.0.1').trim(),
    token: (env.V380_STREAM_TOKEN || '').trim() || crypto.randomBytes(24).toString('hex'),
    publicUrl: publicUrl || null,
    publishLocal: env.V380_PUBLISH_LOCAL === 'true',
    idleMs: parseIntRange('V380_IDLE_MS', env.V380_IDLE_MS, 15000, 3000, 600000),
    probeIntervalMs: parseIntRange('V380_PROBE_INTERVAL_MS', env.V380_PROBE_INTERVAL_MS, 600000, 0, 86400000),
    maxFps: parseIntRange('V380_MAX_FPS', env.V380_MAX_FPS, 10, 1, 30),
    maxViewers: parseIntRange('V380_MAX_VIEWERS', env.V380_MAX_VIEWERS, 4, 1, 10),
  };
}

function parseHost(name, raw, fallback) {
  const val = (raw || fallback).trim();
  if (!IPV4_RE.test(val) && !/^[a-zA-Z0-9.-]{1,253}$/.test(val)) {
    throw new Error(`${name} is not a valid host or IPv4 address`);
  }
  return val;
}

function buildCameras(checkIntervalMs, timeoutMs) {
  const v380Host = parseHost('V380_HOST', process.env.V380_HOST, '192.168.1.4');
  const v380Port = parseIntRange('V380_PORT', process.env.V380_PORT, 8800, 1, 65535);
  return {
    checkIntervalMs,
    timeoutMs,
    v720: {
      host: parseHost('V720_HOST', process.env.V720_HOST, '192.168.1.3'),
      mac: parseMac('V720_MAC', process.env.V720_MAC, '24:c0:40:04:64:00'),
      streamUrl: parseOptionalStreamUrl('V720_STREAM_URL', process.env.V720_STREAM_URL),
    },
    v380: {
      host: v380Host,
      mac: parseMac('V380_MAC', process.env.V380_MAC, '2c:c3:e6:e2:90:5a'),
      port: v380Port,
      streamUrl: parseOptionalStreamUrl('V380_STREAM_URL', process.env.V380_STREAM_URL),
      bridge: parseBridge(process.env, v380Host, v380Port),
    },
  };
}

/** Camera-only configuration for standalone tools (discover/compat/probe/serve/capture). Needs NO backend URL or agent token. */
export function loadCameraConfig() {
  const loadedEnvFile = loadDotEnv(path.join(AGENT_DIR, '.env'));
  const cameras = buildCameras(
    parseIntRange('CAMERA_CHECK_INTERVAL_MS', process.env.CAMERA_CHECK_INTERVAL_MS, 30000, 5000, 300000),
    parseIntRange('CAMERA_TIMEOUT_MS', process.env.CAMERA_TIMEOUT_MS, 2500, 500, 15000),
  );
  return Object.freeze({ loadedEnvFile, cameras });
}

/** Full production agent configuration: still REQUIRES WATCHTOWER_API_URL and AGENT_TOKEN. */
export function loadConfig() {
  const envFile = path.join(AGENT_DIR, '.env');
  const loadedEnvFile = loadDotEnv(envFile);

  const apiUrl = parseUrl('WATCHTOWER_API_URL', process.env.WATCHTOWER_API_URL);
  const agentToken = (process.env.AGENT_TOKEN || '').trim();
  if (!agentToken) {
    throw new Error('AGENT_TOKEN is required. Set the same AGENT_TOKEN configured in WATCHTOWER.');
  }

  const agentId = (process.env.AGENT_ID || 'home-agent-01').trim();
  if (!AGENT_ID_RE.test(agentId)) {
    throw new Error('AGENT_ID must be 3–64 characters (letters, digits, - or _)');
  }

  const agentName = (process.env.AGENT_NAME || 'HP CCTV Agent').trim().slice(0, 40);
  if (!agentName) throw new Error('AGENT_NAME must not be empty');

  const agentVersion = (process.env.AGENT_VERSION || '1.0.0').trim().slice(0, 20);
  const heartbeatIntervalMs = parseIntRange('HEARTBEAT_INTERVAL_MS', process.env.HEARTBEAT_INTERVAL_MS, 15000, 5000, 40000);
  const requestTimeoutMs = parseIntRange('REQUEST_TIMEOUT_MS', process.env.REQUEST_TIMEOUT_MS, 10000, 1000, 30000);

  const logLevel = (process.env.LOG_LEVEL || 'info').trim().toLowerCase();
  if (!VALID_LEVELS.has(logLevel)) {
    throw new Error(`LOG_LEVEL must be one of: ${[...VALID_LEVELS].join(', ')}`);
  }

  const healthCheckEnabled = (process.env.HEALTH_CHECK_ENABLED || 'true').trim().toLowerCase() !== 'false';
  const healthCheckPort = parseIntRange('HEALTH_CHECK_PORT', process.env.HEALTH_CHECK_PORT, 8787, 1024, 65535);

  const cameraCheckIntervalMs = parseIntRange('CAMERA_CHECK_INTERVAL_MS', process.env.CAMERA_CHECK_INTERVAL_MS, 30000, 5000, 300000);
  const cameraTimeoutMs = parseIntRange('CAMERA_TIMEOUT_MS', process.env.CAMERA_TIMEOUT_MS, 2500, 500, 15000);

  const parsedApi = new URL(apiUrl);
  const isLocalApi = ['localhost', '127.0.0.1', '::1'].includes(parsedApi.hostname);

  return Object.freeze({
    loadedEnvFile,
    apiUrl,
    isInsecureRemote: !isLocalApi && parsedApi.protocol !== 'https:',
    agentToken,
    agentId,
    agentName,
    agentVersion,
    heartbeatIntervalMs,
    requestTimeoutMs,
    logLevel,
    healthCheckEnabled,
    healthCheckHost: '127.0.0.1',
    healthCheckPort,
    cameras: buildCameras(cameraCheckIntervalMs, cameraTimeoutMs),
  });
}
