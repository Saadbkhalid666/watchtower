/**
 * V380 -> MJPEG bridge. No transcoding: verified JPEG frames are passed straight through.
 * Camera credentials stay in this process. Browsers get only a token-protected stream URL.
 * The camera serves ONE client at a time, so by default (mode "ondemand") the camera session is
 * opened only for a periodic verification probe and while someone is watching.
 *
 * Auth failures are persisted to blockFile (credential fingerprint only — never the password)
 * so a wrong password does not hammer the camera after every agent restart.
 */
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { V380Session, V380Error } from './v380-protocol.js';

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();
const BOUNDARY = 'wtframe';

/** Fingerprint of credentials. The actual password is never written to disk. */
export function credFingerprint(c) {
  return crypto
    .createHash('sha256')
    .update(`${c.deviceId}|${c.username}|${c.password}`)
    .digest('hex')
    .slice(0, 24);
}

/** Reads a persistent authentication block. Returns null if none is active. */
export function readBlock(file, fp) {
  if (!file) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data.fp === fp && Number(data.until) > Date.now()) return data;
  } catch {
    /* missing or invalid */
  }
  return null;
}

/** Persists an authentication block. Never stores the password. */
export function writeBlock(file, fp, until, error) {
  if (!file) return;
  try {
    fs.writeFileSync(file, JSON.stringify({ fp, until, error }), 'utf8');
  } catch {
    /* persistence failure must not crash the bridge */
  }
}

export class V380Bridge extends EventEmitter {
  constructor(cfg, logger) {
    super();
    this.cfg = {
      mode: 'ondemand',
      httpPort: 8091,
      bindHost: '127.0.0.1',
      idleMs: 15000,
      probeIntervalMs: 600000,
      maxFps: 10,
      maxViewers: 4,
      publicUrl: null,
      publishLocal: false,
      blockFile: null,
      ...cfg,
    };
    this.log = logger;
    this.session = null;
    this._opening = null;
    this.viewers = new Set();
    this.server = null;
    this.stopped = false;
    this._blockedUntil = 0;
    this._idleTimer = null;
    this._probeTimer = null;
    this.lastJpeg = null;
    this.state = {
      phase: 'starting',
      verifiedAt: null,
      lastFrameAt: null,
      frames: 0,
      width: null,
      height: null,
      deviceVersion: null,
      commVersion: null,
      lastError: null,
      errorKind: null,
    };
  }

  _freshMs() {
    return this.cfg.mode === 'always'
      ? 20000
      : this.cfg.probeIntervalMs > 0
        ? this.cfg.probeIntervalMs * 1.5 + 30000
        : 3600000;
  }

  isVerified() {
    return Boolean(this.state.verifiedAt) && Date.now() - this.state.verifiedAt < this._freshMs();
  }

  publishedUrl() {
    if (!this.isVerified()) return null;
    const base = this.cfg.publicUrl || (this.cfg.publishLocal ? `http://127.0.0.1:${this.cfg.httpPort}` : null);
    return base ? `${base}/stream?t=${this.cfg.token}` : null;
  }

  getState() {
    const s = this.state;
    return {
      ...s,
      verified: this.isVerified(),
      sessionActive: Boolean(this.session) && !this.session.closed,
      publishedUrl: this.publishedUrl(),
      blockedUntil: this._blockedUntil > Date.now() ? this._blockedUntil : null,
      viewers: this.viewers.size,
    };
  }

  getLastJpeg() {
    return this.lastJpeg;
  }

  async _open() {
    if (this.session && !this.session.closed) return this.session;
    if (this._opening) return this._opening;

    const fp = credFingerprint(this.cfg);
    const pb = this.cfg.blockFile && readBlock(this.cfg.blockFile, fp);
    if (pb) {
      this._blockedUntil = pb.until;
      this.state.lastError =
        `login blocked until ${new Date(pb.until).toISOString()} after: ${pb.error} (change the credentials, or delete ${this.cfg.blockFile})`;
      this.state.errorKind = 'auth';
      this.state.phase = 'auth_rejected';
      throw new V380Error(this.state.lastError, 'auth');
    }

    if (Date.now() < this._blockedUntil) {
      throw new V380Error(
        this.state.lastError || 'login temporarily blocked after a rejection',
        this.state.errorKind || 'auth',
      );
    }

    const { host, port, deviceId, username, password } = this.cfg;
    const s = new V380Session({ host, port, deviceId, username, password });

    s.on('info', (i) => {
      Object.assign(this.state, {
        deviceVersion: i.deviceVersion,
        commVersion: i.commVersion,
        width: i.width,
        height: i.height,
      });
    });

    s.on('frame', (jpeg, dim) => {
      Object.assign(this.state, {
        verifiedAt: Date.now(),
        lastFrameAt: Date.now(),
        width: dim.width,
        height: dim.height,
        phase: 'streaming',
        lastError: null,
        errorKind: null,
      });
      this.state.frames++;
      this.lastJpeg = jpeg;
      this.emit('frame', jpeg);
      this._fanout(jpeg);
    });

    s.on('unsupported', (msg) => {
      this._record(new V380Error(msg, 'unsupported'));
      this.state.verifiedAt = null;
      this._blockedUntil = Date.now() + 600000;
      s.stop();
    });

    s.on('close', (why) => {
      if (this.session === s) this.session = null;
      if (this.state.phase === 'streaming' || this.state.phase === 'connecting') {
        this.state.phase = this.state.verifiedAt ? 'idle' : 'error';
      }
      if (why !== 'stopped') this.log?.info('V380 session closed', { reason: why });
      if (!this.stopped && why !== 'stopped' && (this.cfg.mode === 'always' || this.viewers.size)) {
        setTimeout(() => this._open().catch(() => {}), 3000);
      }
    });

    this._opening = (async () => {
      try {
        this.state.phase = 'connecting';
        await s.start();
        this.session = s;
        return s;
      } catch (e) {
        s.stop();
        this._record(e);
        throw e;
      } finally {
        this._opening = null;
      }
    })();

    return this._opening;
  }

  _record(e) {
    const kind = e.kind || 'protocol';
    this.state.lastError = e.message;
    this.state.errorKind = kind;
    this.state.phase =
      kind === 'auth' ? 'auth_rejected' : kind === 'unsupported' ? 'unsupported_codec' : 'error';
    if (kind === 'auth') {
      this._blockedUntil = Date.now() + 600000;
      this.state.verifiedAt = null;
      writeBlock(this.cfg.blockFile, credFingerprint(this.cfg), this._blockedUntil, e.message);
    }
    this.log?.warn('V380 bridge problem', { kind, error: e.message });
  }

  /** Opens a session, waits for one structurally valid JPEG, then lets the session idle out. */
  async verifyOnce(timeoutMs = 12000) {
    const t0 = Date.now();
    try {
      await this._open();
      if (!(this.state.lastFrameAt && this.state.lastFrameAt >= t0)) {
        await new Promise((res, rej) => {
          const t = setTimeout(() => {
            this.off('frame', f);
            rej(new V380Error(this.state.lastError || `no valid JPEG frame within ${timeoutMs / 1000}s`));
          }, timeoutMs);
          const f = () => {
            clearTimeout(t);
            res();
          };
          this.once('frame', f);
        });
      }
      this._scheduleIdle();
      return {
        ok: true,
        width: this.state.width,
        height: this.state.height,
        deviceVersion: this.state.deviceVersion,
        commVersion: this.state.commVersion,
        bytes: this.lastJpeg.length,
      };
    } catch (e) {
      if (!this.state.lastError) this._record(e);
      if (this.session) this.session.stop();
      return { ok: false, kind: e.kind || this.state.errorKind, error: e.message };
    }
  }

  _scheduleIdle() {
    clearTimeout(this._idleTimer);
    if (this.cfg.mode === 'always') return;
    this._idleTimer = setTimeout(() => {
      if (!this.viewers.size && this.session) this.session.stop();
    }, this.cfg.idleMs);
  }

  _fanout(jpeg) {
    const now = Date.now();
    const gap = 1000 / this.cfg.maxFps;
    const head = `--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`;
    for (const v of this.viewers) {
      if (!v.ready || now - v.last < gap || v.res.writableNeedDrain) continue;
      v.last = now;
      try {
        v.res.write(head);
        v.res.write(jpeg);
        v.res.write('\r\n');
      } catch {
        /* client gone */
      }
    }
  }

  async _handle(req, res) {
    const u = new URL(req.url, 'http://bridge');
    const text = (code, msg) => {
      res.writeHead(code, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      res.end(msg);
    };
    if (u.pathname === '/health') {
      const s = this.getState();
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(
        JSON.stringify({
          ok: true,
          phase: s.phase,
          verified: s.verified,
          frames: s.frames,
          width: s.width,
          height: s.height,
          viewers: s.viewers,
        }),
      );
    }
    const given = u.searchParams.get('t') || '';
    try {
      if (!crypto.timingSafeEqual(sha(given), sha(this.cfg.token))) return text(401, 'Unauthorized');
    } catch {
      return text(401, 'Unauthorized');
    }
    if (u.pathname !== '/stream' && u.pathname !== '/snapshot') return text(404, 'Not found');
    if (this.viewers.size >= this.cfg.maxViewers) return text(503, 'Too many viewers');

    const viewer = { res, last: 0, ready: false };
    this.viewers.add(viewer);
    clearTimeout(this._idleTimer);
    const leave = () => {
      if (this.viewers.delete(viewer) && !this.viewers.size) this._scheduleIdle();
    };
    res.on('close', leave);

    try {
      await this._open();
    } catch (e) {
      leave();
      return text(503, `Camera stream unavailable: ${e.message}`);
    }

    if (u.pathname === '/snapshot') {
      const t0 = Date.now();
      const jpeg =
        this.state.lastFrameAt >= t0
          ? this.lastJpeg
          : await new Promise((r) => {
              const t = setTimeout(() => {
                this.off('frame', f);
                r(null);
              }, 8000);
              const f = (j) => {
                clearTimeout(t);
                r(j);
              };
              this.once('frame', f);
            });
      leave();
      if (!jpeg) return text(504, 'No frame received');
      res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'no-store',
        'Content-Length': jpeg.length,
      });
      return res.end(jpeg);
    }

    res.writeHead(200, {
      'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
      'Cache-Control': 'no-store, no-cache',
      Pragma: 'no-cache',
      Connection: 'close',
      'X-Content-Type-Options': 'nosniff',
    });
    viewer.ready = true;
    if (this.lastJpeg && Date.now() - this.state.lastFrameAt < 2000) this._fanout(this.lastJpeg);
    setTimeout(() => {
      if (!viewer.last && !res.writableEnded) res.end();
    }, 12000);
  }

  async start() {
    this.server = http.createServer((q, r) =>
      this._handle(q, r).catch((e) => {
        try {
          r.writeHead(500);
          r.end('error');
        } catch {
          /* ignore */
        }
        this.log?.error('bridge http error', { error: e.message });
      }),
    );
    this.server.keepAliveTimeout = 0;
    await new Promise((resolve) => {
      this.server.once('error', (e) => {
        this.log?.error(`V380 bridge HTTP server failed (${e.code || e.message}); stream serving disabled`, {
          port: this.cfg.httpPort,
        });
        resolve();
      });
      this.server.listen(this.cfg.httpPort, this.cfg.bindHost, () => {
        this.cfg.httpPort = this.server.address().port;
        resolve();
      });
    });
    if (this.server.listening) {
      this.log?.info('V380 bridge listening', {
        bind: `${this.cfg.bindHost}:${this.cfg.httpPort}`,
        mode: this.cfg.mode,
        published: Boolean(this.cfg.publicUrl || this.cfg.publishLocal),
      });
    }
    this._loop();
  }

  _loop() {
    const run = async () => {
      if (this.stopped) return;
      let next = this.cfg.probeIntervalMs;
      if (this.cfg.mode === 'always') {
        try {
          await this._open();
        } catch {
          /* recorded */
        }
        next = this.state.errorKind === 'auth' ? 600000 : 5000;
      } else {
        const r = await this.verifyOnce();
        if (!r.ok && this.state.errorKind !== 'auth' && this.state.errorKind !== 'unsupported') {
          next = Math.min(next || 60000, 60000);
        } else if (!r.ok) {
          next = Math.max(next, 600000);
        }
      }
      if (next > 0 && !this.stopped) this._probeTimer = setTimeout(run, next);
    };
    this._probeTimer = setTimeout(run, 2000);
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this._probeTimer);
    clearTimeout(this._idleTimer);
    for (const v of this.viewers) {
      try {
        v.res.end();
      } catch {
        /* ignore */
      }
    }
    this.viewers.clear();
    this.session?.stop();
    await new Promise((r) =>
      this.server?.listening ? (this.server.closeAllConnections?.(), this.server.close(() => r())) : r(),
    );
  }
}
