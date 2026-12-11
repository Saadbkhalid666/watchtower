/** Timestamped console logger that redacts secrets and tokens. */

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const SECRET_KEYS = /token|secret|password|authorization|credential|apikey|api_key/i;

function sanitizeValue(value, secretValues) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    let out = value.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
    for (const secret of secretValues) {
      if (secret && secret.length >= 6) out = out.split(secret).join('[REDACTED]');
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, secretValues));
  if (typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      clean[k] = SECRET_KEYS.test(k) ? '[REDACTED]' : sanitizeValue(v, secretValues);
    }
    return clean;
  }
  return value;
}

export function createLogger({ level = 'info', secrets = [] } = {}) {
  const minLevel = LEVELS[String(level).toLowerCase()] ?? LEVELS.info;
  const secretValues = secrets.filter((s) => typeof s === 'string' && s.length >= 6);

  function write(lvlName, lvlNum, msg, meta) {
    if (lvlNum < minLevel) return;
    const ts = new Date().toISOString();
    const tag = lvlName.toUpperCase().padEnd(5, ' ');
    const safeMsg = sanitizeValue(String(msg), secretValues);
    const suffix = meta !== undefined ? ` ${JSON.stringify(sanitizeValue(meta, secretValues))}` : '';
    const line = `[${ts}] [${tag}] ${safeMsg}${suffix}`;
    if (lvlNum >= LEVELS.error) console.error(line);
    else if (lvlNum >= LEVELS.warn) console.warn(line);
    else console.log(line);
  }

  return {
    debug: (msg, meta) => write('debug', LEVELS.debug, msg, meta),
    info: (msg, meta) => write('info', LEVELS.info, msg, meta),
    warn: (msg, meta) => write('warn', LEVELS.warn, msg, meta),
    error: (msg, meta) => write('error', LEVELS.error, msg, meta),
  };
}
