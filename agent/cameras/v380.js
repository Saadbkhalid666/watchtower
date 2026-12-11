import { V380Bridge } from '../bridge/v380-bridge.js';
import { BaseCamera, latencyToQuality, lanCheck, probeTcpPort, verifyHttpStream } from './base-camera.js';

/**
 * V380 Wi-Fi camera adapter (192.168.1.4, aliosthings, TCP port 8800).
 *
 * Port 8800 carries the proprietary Macrovideo/V380 binary protocol (often with
 * challenge-response auth and encrypted H.264 frames on newer AliOS-Things builds).
 * TCP reachability on 8800 confirms the camera service is online on the LAN, but
 * NEVER claims a video stream unless decoded browser-playable frames are verified.
 */
export class V380Camera extends BaseCamera {
  constructor(opts) {
    super({ ...opts, model: 'V380' });
    this.port = opts.port || 8800;
    this.credentialIssue =
      opts.bridgeConfig && !opts.bridgeConfig.enabled ? opts.bridgeConfig.credentialIssue : null;
    // Local bridge: logs in with credentials that never leave this machine and verifies real JPEG frames.
    this.bridge =
      opts.bridgeConfig?.enabled && !opts.streamUrl
        ? new V380Bridge({ ...opts.bridgeConfig, host: opts.host, port: this.port }, opts.logger)
        : null;
  }

  async initialize() {
    await super.initialize();
    if (this.bridge) await this.bridge.start();
    this.logger?.info(
      'V380 adapter configured (TCP service probe; stream remains unavailable until frames are verified)',
      {
        id: this.id,
        host: this.host,
        port: this.port,
        bridgeEnabled: Boolean(this.bridge),
        credentialIssue: this.credentialIssue || null,
      },
    );
  }

  async disconnect() {
    await this.bridge?.stop();
    await super.disconnect();
  }

  async healthCheck() {
    const b = this.bridge?.getState();
    // While the bridge holds a live session, don't open extra connections to the single-session camera.
    const live = b?.sessionActive && b.lastFrameAt && Date.now() - b.lastFrameAt < 10000;
    const tcp = live
      ? { open: true, latencyMs: 0, reason: 'stream session active' }
      : await probeTcpPort(this.host, this.port, this.timeoutMs);

    let streamUrl = null;
    let streamType = 'none';
    let framesVerified = false;
    let streamDiag = null;

    if (tcp.open && this.configuredStreamUrl) {
      const check = await verifyHttpStream(this.configuredStreamUrl, this.timeoutMs);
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
        streamUrl = b.publishedUrl;
        streamType = 'mjpeg';
        framesVerified = true;
      } else if (b.verified) {
        bridgeReason =
          `V380 frames verified locally (${b.width}x${b.height} JPEG) but not published to the dashboard — set V380_PUBLIC_URL to an HTTPS tunnel (or V380_PUBLISH_LOCAL=true when viewing on this laptop)`;
      } else if (['starting', 'connecting'].includes(b.phase)) {
        bridgeReason = 'V380 bridge is verifying the video stream…';
      } else if (b.phase === 'auth_rejected') {
        bridgeReason = `V380 bridge failed: ${b.lastError} — fix V380_DEVICE_ID / V380_USERNAME / V380_PASSWORD in agent/.env`;
      } else if (b.phase === 'unsupported_codec') {
        bridgeReason = `V380 bridge: ${b.lastError || 'camera does not send JPEG frames'}`;
      } else if (b.lastError) {
        bridgeReason = `V380 bridge failed: ${b.lastError}`;
      } else {
        bridgeReason = 'V380 bridge: no verified frames yet';
      }
    }

    if (tcp.open) {
      const reason =
        framesVerified && b
          ? `Verified MJPEG ${b.width}x${b.height} via local V380 bridge (frames verified ${new Date(b.verifiedAt).toISOString()})`
          : bridgeReason
            ? `TCP port ${this.port} open; ${bridgeReason}`
            : framesVerified
              ? 'Verified local bridge stream available'
              : streamDiag
                ? `TCP port ${this.port} open (${tcp.latencyMs}ms), stream bridge failed: ${streamDiag}`
                : `TCP port ${this.port} open (${tcp.latencyMs}ms); V380 binary video stream unverified/unavailable${
                    this.credentialIssue ? ` (video bridge off: ${this.credentialIssue})` : ''
                  }`;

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
          frameSize: b?.width ? `${b.width}x${b.height}` : null,
          deviceVersion: b?.deviceVersion ?? null,
          credentialIssue: this.credentialIssue || null,
        },
      });
    }

    const ping = await lanCheck(this.host, this.mac, this.timeoutMs);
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
        credentialIssue: this.credentialIssue || null,
      },
    });
  }
}
