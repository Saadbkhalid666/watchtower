import { BaseCamera, latencyToQuality, lanCheck, probeTcpPort, verifyHttpStream } from './base-camera.js';

/**
 * V720 / A9 mini Wi-Fi camera adapter (192.168.1.3, rtthread, fw 202412161756).
 *
 * V720/Naxclow RT-Thread cameras normally phone home to *.naxclow.com and do not
 * expose RTSP or HTTP locally without local DNS redirection + a Naxclow emulator
 * (such as dbuezas/a9-camera-ha-add-on). We never alter DNS automatically or
 * invent unverified stream URLs.
 */
export class V720Camera extends BaseCamera {
  constructor(opts) {
    super({ ...opts, model: 'V720' });
  }

  async initialize() {
    await super.initialize();
    this.logger?.info('V720 adapter configured (read-only LAN diagnostics; no automatic DNS changes)', {
      id: this.id,
      host: this.host,
    });
  }

  async healthCheck() {
    const [ping, tcp6123] = await Promise.all([
      lanCheck(this.host, this.mac, this.timeoutMs),
      probeTcpPort(this.host, 6123, Math.min(1000, this.timeoutMs)),
    ]);

    let streamUrl = null;
    let streamType = 'none';
    let framesVerified = false;
    let streamDiag = null;

    if (this.configuredStreamUrl) {
      const check = await verifyHttpStream(this.configuredStreamUrl, this.timeoutMs);
      streamDiag = check.reason;
      if (check.ok) {
        streamUrl = this.configuredStreamUrl;
        streamType = check.streamType;
        framesVerified = true;
      }
    }

    if (framesVerified) {
      return this._updateState({
        status: 'online',
        streamUrl,
        streamType,
        quality: latencyToQuality(ping.rttMs),
        reason: 'Verified local bridge stream available',
        diagnostics: {
          lanReachable: ping.reachable,
          rttMs: ping.rttMs,
          tcp6123Open: tcp6123.open,
          protocolVerified: true,
          framesVerified: true,
        },
      });
    }

    const diag = { lanReachable: ping.reachable, rttMs: ping.rttMs, mac: ping.mac, macVerified: ping.macVerified, tcp6123Open: tcp6123.open, protocolVerified: false, framesVerified: false };
    if (ping.macMismatch) {
      return this._updateState({ status: 'offline', streamUrl: null, streamType: 'none', quality: null, diagnostics: diag, reason: `${this.host} answers, but its MAC (${ping.mac}) is not this camera's (${this.mac}) — the IP was probably reassigned; check the router's DHCP list` });
    }
    if (ping.reachable) {
      // Camera is present on the LAN (stream is a separate state and stays unavailable until verified).
      return this._updateState({
        status: 'online', streamUrl: null, streamType: 'none', quality: latencyToQuality(ping.rttMs), diagnostics: diag,
        reason: `Camera reachable on LAN${ping.macVerified ? ' (MAC verified)' : ''}${ping.rttMs != null ? `, ${ping.rttMs}ms` : ''}; no browser stream: V720 has no open local port and needs the Naxclow bridge${streamDiag ? ` (configured stream failed: ${streamDiag})` : ''}`,
      });
    }
    return this._updateState({ status: 'offline', streamUrl: null, streamType: 'none', quality: null, diagnostics: diag, reason: `Host ${this.host} unreachable on LAN (no ping reply, no ARP entry) — camera off, on another Wi-Fi/subnet, or IP changed` });
  }
}
