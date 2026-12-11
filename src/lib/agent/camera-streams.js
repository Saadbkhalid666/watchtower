/** Resolves the browser-playable stream for a camera. Only MJPEG and browser-native video are supported;
 *  RTSP must be bridged by the agent. A manually configured endpoint overrides the agent-reported URL. */
export function resolveStream(camera, reported, state) {
  if (state !== 'online') return { url: null, type: 'none' };
  const url = camera.stream_endpoint || reported?.streamUrl || null;
  const type = camera.stream_endpoint ? camera.stream_type : reported?.streamType || camera.stream_type;
  return url && ['mjpeg', 'video'].includes(type) ? { url, type } : { url: null, type: 'none' };
}
