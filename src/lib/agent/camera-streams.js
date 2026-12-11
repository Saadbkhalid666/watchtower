
/**
 * Resolves a browser-playable camera stream.
 *
 * Supported types:
 * - mjpeg: rendered through an img element
 * - video: browser-native video URL
 * - fmp4: fragmented MP4 through Media Source Extensions
 */
export function resolveStream(camera, reported, state) {
  if (state !== 'online') {
    return { url: null, type: 'none' };
  }

  // Preserve manually configured endpoint precedence.
  const url = camera.stream_endpoint || reported?.streamUrl || null;

  const type = camera.stream_endpoint
    ? camera.stream_type
    : reported?.streamType || camera.stream_type;

  const supportedTypes = ['mjpeg', 'video', 'fmp4'];

  if (!url || !supportedTypes.includes(type)) {
    return { url: null, type: 'none' };
  }

  return { url, type };
}
