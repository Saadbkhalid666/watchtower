
/**
 * Resolves a browser-playable stream for a camera.
 *
 * Supported stream types:
 * - mjpeg: <img>
 * - video: native browser video playback
 * - fmp4: fragmented MP4 using Media Source Extensions
 *
 * A manually configured stream endpoint takes precedence over
 * the URL reported by the local camera agent.
 */
export function resolveStream(camera, reported, state) {
  if (state !== 'online') {
    return {
      url: null,
      type: 'none',
    };
  }

  const manualUrl = camera.stream_endpoint || null;

  const url = manualUrl || reported?.streamUrl || null;

  const type = manualUrl
    ? camera.stream_type
    : reported?.streamType || camera.stream_type || 'none';

  const supportedTypes = [
    'mjpeg',
    'video',
    'fmp4',
  ];

  if (!url || !supportedTypes.includes(type)) {
    return {
      url: null,
      type: 'none',
    };
  }

  return {
    url,
    type,
  };
}
