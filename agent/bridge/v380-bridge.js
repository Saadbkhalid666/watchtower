
/**
 * V380 -> fragmented MP4 bridge.
 *
 * Receives real H.264 Annex B access units from V380Session.rawframe,
 * remuxes them to fragmented MP4, and streams them over HTTP.
 *
 * No decoding, no transcoding, no FFmpeg.
 * Camera credentials remain inside this process.
 * Browsers receive only a token-protected stream URL.
 *
 * Browser playback requires Media Source Extensions (MSE).
 */
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

import { V380Session, V380Error } from './v380-protocol.js';
import { toSample, buildInit, buildFragment, TIMESCALE } from './fmp4.js';
import { parseSps } from './h264.js';

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest();

const MIN_FRAME_DURATION = 3000;
const MAX_FRAME_DURATION = 12000;
const DEFAULT_FPS = 15.8;
const FIRST_FRAME_TIMEOUT = 15000;

/** Fingerprint credentials without storing the actual password. */
export function credFingerprint(c) {
  return crypto
    .createHash('sha256')
    .update(`${c.deviceId}|${c.username}|${c.password}`)
    .digest('hex')
    .slice(0, 24);
}

/** Read a persistent authentication block. */
export function readBlock(file, fp) {
  if (!file) return null;

  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));

    if (data.fp === fp && Number(data.until) > Date.now()) {
      return data;
    }
  } catch {
    // Missing or invalid block file.
  }

  return null;
}

/** Persist an authentication block without storing the password. */
export function writeBlock(file, fp, until, error) {
  if (!file) return;

  try {
    fs.writeFileSync(
      file,
      JSON.stringify({ fp, until, error }),
      'utf8',
    );
  } catch {
    // Persistence failure must not crash the bridge.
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
      maxFps: 30,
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
    this._restartTimer = null;

    // H.264 stream configuration.
    this.sps = null;
    this.pps = null;
    this.initSegment = null;

    this.codec = null;
    this._sequence = 1;
    this._decodeTime = 0;
    this._startedCodec = false;
    this._lastRawFrameAt = null;
    this._lastDuration = Math.round(TIMESCALE / DEFAULT_FPS);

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
      codec: null,
      lastError: null,
      errorKind: null,
      codecString:null,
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
    return (
      Boolean(this.state.verifiedAt) &&
      Date.now() - this.state.verifiedAt < this._freshMs()
    );
  }

  publishedUrl() {
    if (!this.isVerified()) return null;

    const base =
      this.cfg.publicUrl ||
      (this.cfg.publishLocal
        ? `http://127.0.0.1:${this.cfg.httpPort}`
        : null);

    return base
      ? `${base}/stream?t=${encodeURIComponent(this.cfg.token)}`
      : null;
  }

  getState() {
    return {
      ...this.state,
      verified: this.isVerified(),
      sessionActive: Boolean(this.session) && !this.session.closed,
      publishedUrl: this.publishedUrl(),
      blockedUntil:
        this._blockedUntil > Date.now()
          ? this._blockedUntil
          : null,
      viewers: this.viewers.size,
      codecReady: Boolean(this.initSegment && this._startedCodec),
    };
  }

  getLastJpeg() {
    return this.lastJpeg;
  }

  /**
   * Estimate a frame duration using arrival timestamps.
   * The camera's measured rate is approximately 15.8 FPS.
   */
  _frameDuration(timestamp) {
    const fallback = Math.round(TIMESCALE / DEFAULT_FPS);

    if (!this._lastRawFrameAt) {
      this._lastRawFrameAt = timestamp;
      return fallback;
    }

    const deltaMs = timestamp - this._lastRawFrameAt;
    this._lastRawFrameAt = timestamp;

    if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
      return this._lastDuration || fallback;
    }

    const duration = Math.round(deltaMs * (TIMESCALE / 1000));

    return Math.max(
      MIN_FRAME_DURATION,
      Math.min(MAX_FRAME_DURATION, duration),
    );
  }

  /**
   * Process one reconstructed H.264 access unit.
   *
   * rawframe.body is the Annex B H.264 data reconstructed by
   * V380Session. It is not a JPEG.
   */
  _handleRawFrame(frame) {
    try {
      if (!frame?.body?.length) return;

      const sample = toSample(frame.body);

      if (!sample.data.length) return;

      // Cache the codec configuration when SPS/PPS arrive.
      if (sample.sps) this.sps = sample.sps;
      if (sample.pps) this.pps = sample.pps;

     if (this.sps && this.pps) {
  const info = parseSps(this.sps);

  this.state.width = info.width;
  this.state.height = info.height;
  this.state.codecString = info.codec;

  this.initSegment = buildInit({
    sps: this.sps,
    pps: this.pps,
    width: info.width,
    height: info.height,
  });

  this.codec = 'H.264';
  this.state.codec = this.codec;
}

      // No valid decoder configuration yet.
      if (!this.initSegment) return;

      // MSE needs an IDR frame to begin decoding.
      // Ignore P frames until the first IDR arrives.
      if (!this._startedCodec && !sample.sync) return;

      if (sample.sync) {
        this._startedCodec = true;
        this.state.verifiedAt = Date.now();
        this.state.phase = 'streaming';
        this.state.lastError = null;
        this.state.errorKind = null;

        this.emit('h264-ready', {
          width: this.state.width,
          height: this.state.height,
          codec: this.codec,
        });
      }

      const timestamp = Number(frame.t) || Date.now();
      const duration = this._frameDuration(timestamp);

      this._lastDuration = duration;

      const fragment = buildFragment(
        this._sequence++,
        this._decodeTime,
        [{
          data: sample.data,
          sync: sample.sync,
          duration,
        }],
      );

      this._decodeTime += duration;

      this.state.lastFrameAt = timestamp;
      this.state.frames++;

      this._fanoutMp4(fragment, sample.sync);
      this.emit('h264-frame', {
        sync: sample.sync,
        timestamp,
        duration,
      });
    } catch (error) {
      this.log?.warn('V380 H.264 processing error', {
        error: error.message,
      });

      this.state.lastError = error.message;
      this.state.errorKind = 'codec';
    }
  }

  async _open() {
    if (this.session && !this.session.closed) {
      return this.session;
    }

    if (this._opening) return this._opening;

    const fp = credFingerprint(this.cfg);
    const persistentBlock =
      this.cfg.blockFile && readBlock(this.cfg.blockFile, fp);

    if (persistentBlock) {
      this._blockedUntil = persistentBlock.until;

      this.state.lastError =
        `login blocked until ${new Date(persistentBlock.until).toISOString()} after: ${persistentBlock.error}`;

      this.state.errorKind = 'auth';
      this.state.phase = 'auth_rejected';

      throw new V380Error(this.state.lastError, 'auth');
    }

    if (Date.now() < this._blockedUntil) {
      throw new V380Error(
        this.state.lastError || 'login temporarily blocked after rejection',
        this.state.errorKind || 'auth',
      );
    }

    const {
      host,
      port,
      deviceId,
      username,
      password,
    } = this.cfg;

   const s = new V380Session({
  host,
  port,
  deviceId,
  username,
  password,

  // This camera sends H.264, not JPEG.
  // The protocol's original watchdog expects JPEG frames.
  // Keep the session alive while our bridge handles H.264.
  firstFrameMs: 3600000,
  stallMs: 3600000,
});

    s.on('info', (info) => {
      Object.assign(this.state, {
        deviceVersion: info.deviceVersion,
        commVersion: info.commVersion,
        width: info.width,
        height: info.height,
      });
    });

    // Keep the JPEG event for compatibility with diagnostics.
    s.on('frame', (jpeg, dim) => {
      this.lastJpeg = jpeg;

      if (!this.state.codec) {
        this.state.lastFrameAt = Date.now();
        this.state.width = dim.width;
        this.state.height = dim.height;
      }

      this.emit('jpeg-frame', jpeg);
    });

    // This is the important change:
    // consume the actual reconstructed H.264 access units.
    s.on('rawframe', (frame) => {
      this._handleRawFrame(frame);
    });

    // The protocol emits "unsupported" after seeing non-JPEG frames.
    // That does NOT mean H.264 is unsupported.
    s.on('unsupported', (message) => {
      if (this.codec === 'H.264' || this.initSegment) {
        this.log?.info(
          'V380 is delivering H.264; ignoring JPEG-only unsupported warning',
        );
        return;
      }

      this._record(new V380Error(message, 'unsupported'));
    });

    s.on('close', (reason) => {
      if (this.session === s) {
        this.session = null;
      }

      if (
        this.state.phase === 'streaming' ||
        this.state.phase === 'connecting'
      ) {
        this.state.phase = this.state.verifiedAt ? 'idle' : 'error';
      }

      if (reason !== 'stopped') {
        this.log?.info('V380 session closed', {
          reason,
        });
      }

      if (
        !this.stopped &&
        reason !== 'stopped' &&
        (this.cfg.mode === 'always' || this.viewers.size)
      ) {
        clearTimeout(this._restartTimer);

        this._restartTimer = setTimeout(() => {
          this._open().catch(() => {});
        }, 3000);
      }
    });

    this._opening = (async () => {
      try {
        this.state.phase = 'connecting';

        await s.start();

        this.session = s;

        return s;
      } catch (error) {
        s.stop();
        this._record(error);
        throw error;
      } finally {
        this._opening = null;
      }
    })();

    return this._opening;
  }

  _record(error) {
    const kind = error.kind || 'protocol';

    this.state.lastError = error.message;
    this.state.errorKind = kind;

    this.state.phase =
      kind === 'auth'
        ? 'auth_rejected'
        : kind === 'unsupported'
          ? 'unsupported_codec'
          : 'error';

    // Only authentication errors should block future logins.
    if (kind === 'auth') {
      this._blockedUntil = Date.now() + 600000;
      this.state.verifiedAt = null;

      writeBlock(
        this.cfg.blockFile,
        credFingerprint(this.cfg),
        this._blockedUntil,
        error.message,
      );
    }

    this.log?.warn('V380 bridge problem', {
      kind,
      error: error.message,
    });
  }

  /**
   * Open the camera and wait until H.264 configuration and
   * an IDR frame have been received.
   */
  async verifyOnce(timeoutMs = 15000) {
    try {
      if (this.isVerified() && this._startedCodec) {
        return {
          ok: true,
          codec: this.codec,
          width: this.state.width,
          height: this.state.height,
          deviceVersion: this.state.deviceVersion,
          commVersion: this.state.commVersion,
        };
      }

      await this._open();

      if (!this._startedCodec) {
        await new Promise((resolve, reject) => {
          let settled = false;

          const cleanup = () => {
            clearTimeout(timer);
            this.off('h264-ready', onReady);
          };

          const finish = (error) => {
            if (settled) return;
            settled = true;
            cleanup();

            if (error) reject(error);
            else resolve();
          };

          const onReady = () => finish();

          const timer = setTimeout(() => {
            finish(
              new V380Error(
                this.state.lastError ||
                  `no valid H.264 IDR frame within ${timeoutMs / 1000}s`,
                'timeout',
              ),
            );
          }, timeoutMs);

          this.once('h264-ready', onReady);

          // Avoid missing a frame that arrived immediately
          // before the listener was attached.
          if (this._startedCodec) finish();
        });
      }

      this._scheduleIdle();

      return {
        ok: true,
        codec: this.codec,
        width: this.state.width,
        height: this.state.height,
        deviceVersion: this.state.deviceVersion,
        commVersion: this.state.commVersion,
      };
    } catch (error) {
      if (!this.state.lastError) {
        this._record(error);
      }

      if (this.session && error.kind === 'auth') {
        this.session.stop();
      }

      return {
        ok: false,
        kind: error.kind || this.state.errorKind,
        error: error.message,
      };
    }
  }

  _scheduleIdle() {
    clearTimeout(this._idleTimer);

    if (this.cfg.mode === 'always') return;

    this._idleTimer = setTimeout(() => {
      if (!this.viewers.size && this.session) {
        this.session.stop();
      }
    }, this.cfg.idleMs);
  }

  /**
   * Broadcast MP4 fragments to connected browser clients.
   *
   * New viewers wait for the next IDR frame. This ensures
   * every viewer starts with a decodable video segment.
   */
  
  _flushViewer(viewer) {
    if (
      viewer.closed ||
      viewer.blocked ||
      viewer.res.destroyed ||
      viewer.res.writableEnded
    ) {
      return;
    }

    while (viewer.queue.length > 0) {
      const chunk = viewer.queue.shift();

      viewer.queuedBytes -= chunk.length;

      try {
        const canContinue = viewer.res.write(chunk);

        if (!canContinue) {
          viewer.blocked = true;

          viewer.res.once('drain', () => {
            viewer.blocked = false;
            this._flushViewer(viewer);
          });

          return;
        }
      } catch (error) {
        this.log?.warn('V380 viewer write failed', {
          error: error.message,
        });

        viewer.res.destroy();
        return;
      }
    }
  }

  _queueViewer(viewer, chunk) {
    if (
      viewer.closed ||
      viewer.res.destroyed ||
      viewer.res.writableEnded
    ) {
      return;
    }

    viewer.queue.push(chunk);
    viewer.queuedBytes += chunk.length;

    // Protect the agent from an excessively slow browser.
    if (viewer.queuedBytes > 8 * 1024 * 1024) {
      this.log?.warn('V380 viewer exceeded stream buffer limit', {
        queuedBytes: viewer.queuedBytes,
      });

      viewer.res.destroy();
      return;
    }

    this._flushViewer(viewer);
  }

  _fanoutMp4(fragment, isSync) {
    if (!this.initSegment) return;

    for (const viewer of this.viewers) {
      if (
        viewer.closed ||
        viewer.res.destroyed ||
        viewer.res.writableEnded
      ) {
        continue;
      }

      if (!viewer.started) {
        if (!isSync) continue;

        viewer.started = true;
        viewer.startedAt = Date.now();

        clearTimeout(viewer.startTimer);

        this._queueViewer(viewer, this.initSegment);
        this._queueViewer(viewer, fragment);

        continue;
      }

      this._queueViewer(viewer, fragment);
    }
  }


  async _handle(req, res) {
    const url = new URL(req.url, 'http://bridge');

    const text = (status, message) => {
      if (res.headersSent) {
        res.end();
        return;
      }

      res.writeHead(status, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });

      res.end(message);
    };

    if (url.pathname === '/health') {
      const state = this.getState();
      

      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });

      return res.end(JSON.stringify({
        ok: true,
        phase: state.phase,
        verified: state.verified,
        codecReady: state.codecReady,
        codec: state.codec,
        frames: state.frames,
        width: state.width,
        height: state.height,
        viewers: state.viewers,
        lastError: state.lastError,
        codecString : state.codecString,
      }));
    }

    const suppliedToken = url.searchParams.get('t') || '';

    if (
      !crypto.timingSafeEqual(
        sha(suppliedToken),
        sha(this.cfg.token),
      )
    ) {
      return text(401, 'Unauthorized');
    }

    if (url.pathname === '/snapshot') {
      return text(
        415,
        'This camera provides H.264 video. Use the browser MSE player instead of an image snapshot.',
      );
    }

    if (url.pathname !== '/stream') {
      return text(404, 'Not found');
    }

    if (this.viewers.size >= this.cfg.maxViewers) {
      return text(503, 'Too many viewers');
    }

    try {
      await this._open();
    } catch (error) {
      return text(503, `Camera stream unavailable: ${error.message}`);
    }

    if (res.destroyed || res.writableEnded) return;

    const viewer = {
  res,
  ready: true,
  started: false,
  startedAt: null,
  startTimer: null,
  queue: [],
  queuedBytes: 0,
  blocked: false,
  closed: false,
};

    this.viewers.add(viewer);

    clearTimeout(this._idleTimer);

   const leave = () => {
  if (viewer.closed) return;

  viewer.closed = true;

  clearTimeout(viewer.startTimer);

  viewer.queue.length = 0;
  viewer.queuedBytes = 0;

  if (this.viewers.delete(viewer) && !this.viewers.size) {
    this._scheduleIdle();
  }
};

    res.on('close', leave);
    res.on('error', leave);

    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Range',
      'X-Content-Type': 'fragmented-mp4',
    });

    // A viewer may have to wait for the next IDR frame.
    // The camera's observed GOP interval is approximately 2.5s.
    viewer.startTimer = setTimeout(() => {
      if (!viewer.started && !res.writableEnded) {
        res.end();
      }
    }, FIRST_FRAME_TIMEOUT);
  }

  async start() {
    this.server = http.createServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Range',
        });

        return res.end();
      }

      this._handle(req, res).catch((error) => {
        try {
          if (!res.headersSent) {
            res.writeHead(500);
            res.end('Internal bridge error');
          } else {
            res.end();
          }
        } catch {
          // Client disconnected.
        }

        this.log?.error('V380 bridge HTTP error', {
          error: error.message,
        });
      });
    });

    this.server.keepAliveTimeout = 0;

    await new Promise((resolve, reject) => {
      this.server.once('error', (error) => {
        this.log?.error(
          `V380 bridge HTTP server failed (${error.code || error.message})`,
          { port: this.cfg.httpPort },
        );

        reject(error);
      });

      this.server.listen(
        this.cfg.httpPort,
        this.cfg.bindHost,
        () => {
          this.cfg.httpPort = this.server.address().port;
          resolve();
        },
      );
    });

    this.log?.info('V380 H.264 bridge listening', {
      bind: `${this.cfg.bindHost}:${this.cfg.httpPort}`,
      mode: this.cfg.mode,
      published: Boolean(this.cfg.publicUrl || this.cfg.publishLocal),
    });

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
          // Error already recorded.
        }

        next =
          this.state.errorKind === 'auth'
            ? 600000
            : 5000;
      } else {
        const result = await this.verifyOnce();

        if (
          !result.ok &&
          this.state.errorKind !== 'auth'
        ) {
          next = Math.min(next || 60000, 60000);
        } else if (!result.ok) {
          next = Math.max(next, 600000);
        }
      }

      if (next > 0 && !this.stopped) {
        this._probeTimer = setTimeout(run, next);
      }
    };

    this._probeTimer = setTimeout(run, 2000);
  }

  async stop() {
    this.stopped = true;

    clearTimeout(this._probeTimer);
    clearTimeout(this._idleTimer);
    clearTimeout(this._restartTimer);

    for (const viewer of this.viewers) {
      try {
        viewer.res.end();
      } catch {
        // Ignore disconnected clients.
      }
    }

    this.viewers.clear();

    this.session?.stop();

    await new Promise((resolve) => {
      if (this.server?.listening) {
        this.server.closeAllConnections?.();
        this.server.close(() => resolve());
      } else {
        resolve();
      }
    });
  }
}
