
import { V380Bridge } from '../bridge/v380-bridge.js';
import {
  BaseCamera,
  latencyToQuality,
  lanCheck,
  probeTcpPort,
  verifyHttpStream,
} from './base-camera.js';

/**
 * V380 Wi-Fi camera adapter.
 *
 * The local bridge receives H.264 access units and publishes fragmented MP4.
 * The browser consumes that stream using Media Source Extensions (MSE).
 *
 * TCP reachability confirms LAN availability only. A video stream is reported
 * only when the bridge has verified frames and published a usable URL.
 */
export class V380Camera extends BaseCamera {
  constructor(opts) {
    super({ ...opts, model: 'V380' });

    this.port = opts.port || 8800;

    this.credentialIssue =
      opts.bridgeConfig && !opts.bridgeConfig.enabled
        ? opts.bridgeConfig.credentialIssue
        : null;

    this.bridge =
      opts.bridgeConfig?.enabled && !opts.streamUrl
        ? new V380Bridge(
            {
              ...opts.bridgeConfig,
              host: opts.host,
              port: this.port,
            },
            opts.logger,
          )
        : null;
  }

  async initialize() {
    await super.initialize();

    if (this.bridge) {
      await this.bridge.start();
    }

    this.logger?.info('V380 adapter initialized', {
      id: this.id,
      host: this.host,
      port: this.port,
      bridgeEnabled: Boolean(this.bridge),
      credentialIssue: this.credentialIssue || null,
    });
  }

  async disconnect() {
    await this.bridge?.stop();
    await super.disconnect();
  }

  async healthCheck() {
    const b = this.bridge?.getState();

    // Avoid opening another connection while the bridge owns a live session.
    const live =
      Boolean(b?.sessionActive) &&
      Boolean(b?.lastFrameAt) &&
      Date.now() - b.lastFrameAt < 10000;

    const tcp = live
      ? {
          open: true,
          latencyMs: 0,
          reason: 'stream session active',
        }
      : await probeTcpPort(this.host, this.port, this.timeoutMs);

    let streamUrl = null;
    let streamType = 'none';
    let framesVerified = false;
    let streamDiag = null;

    // Optional externally configured stream endpoint.
    if (tcp.open && this.configuredStreamUrl) {
      const check = await verifyHttpStream(
        this.configuredStreamUrl,
        this.timeoutMs,
      );

      streamDiag = check.reason;

      if (check.ok) {
        streamUrl = this.configuredStreamUrl;
        streamType = check.streamType;
        framesVerified = true;
      }
    }

    let bridgeReason = null;

    if (tcp.open && b) {
      if (b.verified && b.publishedUrl) {
        // The bridge publishes fragmented MP4 containing H.264.
        streamUrl = b.publishedUrl;
        streamType = 'fmp4';
        framesVerified = true;
      } else if (b.verified) {
        bridgeReason =
          `V380 H.264 frames verified locally (${b.width}x${b.height}), ` +
          'but no published stream URL is available.';

      } else if (
        ['starting', 'connecting'].includes(b.phase)
      ) {
        bridgeReason = 'V380 bridge is verifying the video stream…';

      } else if (b.phase === 'auth_rejected') {
        bridgeReason =
          `V380 bridge authentication failed: ${b.lastError || 'credentials rejected'}. ` +
          'Check V380_DEVICE_ID, V380_USERNAME and V380_PASSWORD in agent/.env.';

      } else if (b.phase === 'unsupported_codec') {
        bridgeReason =
          `V380 bridge does not support the received stream: ${b.lastError || 'unsupported codec'}`;

      } else if (b.lastError) {
        bridgeReason = `V380 bridge failed: ${b.lastError}`;

      } else {
        bridgeReason = 'V380 bridge: waiting for verified H.264 frames';
      }
    }

    if (tcp.open) {
      const verifiedAt = b?.verifiedAt
        ? new Date(b.verifiedAt).toISOString()
        : null;

      const reason =
        framesVerified && b?.publishedUrl
          ? `Verified H.264 fMP4 ${b.width}x${b.height} via local V380 bridge` +
            (verifiedAt ? ` (verified ${verifiedAt})` : '')
          : bridgeReason
            ? `TCP port ${this.port} open; ${bridgeReason}`
            : framesVerified
              ? 'Verified configured video stream available'
              : streamDiag
                ? `TCP port ${this.port} open (${tcp.latencyMs}ms), stream verification failed: ${streamDiag}`
                : `TCP port ${this.port} open (${tcp.latencyMs}ms); video stream not verified` +
                  (this.credentialIssue
                    ? ` (bridge disabled: ${this.credentialIssue})`
                    : '');

      return this._updateState({
        status: 'online',
        streamUrl,
        streamType,
        quality: latencyToQuality(tcp.latencyMs),
        reason,
        diagnostics: {
          lanReachable: true,
          port: this.port,
          tcpOpen: true,
          latencyMs: tcp.latencyMs,
          protocolVerified: framesVerified || Boolean(b?.verified),
          framesVerified: framesVerified || Boolean(b?.verified),
          bridgePhase: b?.phase || null,
          bridgeCodec: b?.codec || null,
          codecString: b?.codecString || null,
          frameSize: b?.width
            ? `${b.width}x${b.height}`
            : null,
          deviceVersion: b?.deviceVersion ?? null,
          published: Boolean(b?.publishedUrl),
          credentialIssue: this.credentialIssue || null,
        },
      });
    }

    const ping = await lanCheck(
      this.host,
      this.mac,
      this.timeoutMs,
    );

    const reason = ping.reachable
      ? `Host ${this.host} reachable (${ping.rttMs}ms), but V380 TCP port ${this.port} is closed (${tcp.reason})`
      : `Host ${this.host} unreachable on LAN (TCP ${this.port}: ${tcp.reason})`;

    return this._updateState({
      status: 'offline',
      streamUrl: null,
      streamType: 'none',
      quality: null,
      reason,
      diagnostics: {
        lanReachable: ping.reachable,
        rttMs: ping.rttMs,
        port: this.port,
        tcpOpen: false,
        tcpReason: tcp.reason,
        protocolVerified: false,
        framesVerified: false,
        bridgePhase: b?.phase || null,
        credentialIssue: this.credentialIssue || null,
      },
    });
  }
}
