
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Maximize2,
  Minimize2,
  RefreshCw,
  Loader2,
  VideoOff,
} from 'lucide-react';

import { useApp } from '@/components/layout/AppProvider';
import { api } from '@/lib/utils/fetcher';
import { Button } from '@/components/ui';

const FMP4_MIME = 'video/mp4; codecs="avc1.4de028"';
const FIRST_FRAME_TIMEOUT = 25000;
const MAX_BOX_SIZE = 128 * 1024 * 1024;

function buildSrc(url, quality, nonce) {
  try {
    const u = new URL(url);

    if (quality !== 'auto') {
      u.searchParams.set('quality', quality);
    }

    if (nonce) {
      u.searchParams.set('_r', String(nonce));
    }

    return u.toString();
  } catch {
    return null;
  }
}

function concatBytes(parts) {
  const length = parts.reduce(
    (total, part) => total + part.length,
    0,
  );

  const result = new Uint8Array(length);
  let offset = 0;

  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }

  return result;
}

function readU32(bytes, offset) {
  return (
    bytes[offset] * 0x1000000 +
    bytes[offset + 1] * 0x10000 +
    bytes[offset + 2] * 0x100 +
    bytes[offset + 3]
  );
}

function extractBoxes(buffer) {
  const boxes = [];
  let offset = 0;

  while (offset + 8 <= buffer.length) {
    let size = readU32(buffer, offset);

    const type = String.fromCharCode(
      buffer[offset + 4],
      buffer[offset + 5],
      buffer[offset + 6],
      buffer[offset + 7],
    );

    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > buffer.length) break;

      const high = readU32(buffer, offset + 8);
      const low = readU32(buffer, offset + 12);

      size = high * 0x100000000 + low;
      headerSize = 16;

      if (!Number.isSafeInteger(size)) {
        throw new Error('MP4 box is too large');
      }
    } else if (size === 0) {
      break;
    }

    if (size < headerSize) {
      throw new Error(`Invalid MP4 box size: ${type}`);
    }

    if (size > MAX_BOX_SIZE) {
      throw new Error(`MP4 box exceeds size limit: ${type}`);
    }

    if (offset + size > buffer.length) break;

    boxes.push({
      type,
      data: buffer.slice(offset, offset + size),
    });

    offset += size;
  }

  return {
    boxes,
    remaining: buffer.slice(offset),
  };
}

const PLACEHOLDER = {
  disabled: [
    'Camera disabled',
    'Enable this camera to monitor it.',
  ],
  demo: [
    'Demo mode',
    'Sample state only — there is no real video feed.',
  ],
  connecting: [
    'Connecting to camera…',
    'Waiting for the local agent to report this camera.',
  ],
  online: [
    'Camera stream unavailable',
    'The camera is online, but no browser-compatible stream is configured.',
  ],
  offline: [
    'Camera stream unavailable',
    'The camera is offline or the local agent is not connected.',
  ],
};

export default function VideoPlayer({
  camera,
  className = '',
}) {
  const { settings, refresh } = useApp();

  const live = camera.live;

  const {
    auto,
    intervalSec,
    maxAttempts,
  } = settings.reconnect;

  const [phase, setPhase] = useState('loading');
  const [nonce, setNonce] = useState(0);
  const [tries, setTries] = useState(0);
  const [full, setFull] = useState(false);

  const wrap = useRef(null);
  const media = useRef(null);
  const reported = useRef(false);

  const src = live.streamUrl
    ? buildSrc(
        live.streamUrl,
        settings.streamQuality,
        nonce,
      )
    : null;

  useEffect(() => {
    setPhase('loading');
    setTries(0);
    reported.current = false;
  }, [live.streamUrl, live.streamType]);

  useEffect(() => {
    const mediaRef = media;

    return () => {
      if (mediaRef.current?.tagName === 'IMG') {
        mediaRef.current.src = '';
      }
    };
  }, []);

  useEffect(() => {
    const handleFullscreen = () => {
      setFull(
        document.fullscreenElement === wrap.current,
      );
    };

    document.addEventListener(
      'fullscreenchange',
      handleFullscreen,
    );

    return () => {
      document.removeEventListener(
        'fullscreenchange',
        handleFullscreen,
      );
    };
  }, []);

  useEffect(() => {
    if (phase !== 'error') return;

    if (auto && tries < maxAttempts) {
      const timer = setTimeout(() => {
        setTries((n) => n + 1);
        setNonce((n) => n + 1);
        setPhase('loading');
      }, intervalSec * 1000);

      return () => clearTimeout(timer);
    }

    if (!reported.current) {
      reported.current = true;

      api('/api/activity', {
        method: 'POST',
        body: {
          event_type: 'stream_error',
          camera_id: camera.id,
        },
      }).catch(() => {});
    }
  }, [
    phase,
    auto,
    tries,
    maxAttempts,
    intervalSec,
    camera.id,
  ]);

  const ready = useCallback(() => {
    setPhase('playing');
    setTries(0);
  }, []);

  const failed = useCallback(() => {
    setPhase('error');
  }, []);

  /**
   * fMP4 / H.264 playback using Media Source Extensions.
   */
  useEffect(() => {
    if (!src || live.streamType !== 'fmp4') {
      return;
    }

    const video = media.current;

    if (!video) return;

    if (
      typeof window === 'undefined' ||
      !window.MediaSource
    ) {
      setPhase('error');
      return;
    }

    if (!MediaSource.isTypeSupported(FMP4_MIME)) {
      console.error(
        'Browser does not support codec:',
        FMP4_MIME,
      );

      setPhase('error');
      return;
    }

    const controller = new AbortController();

    let reader = null;
    let mediaSource = null;
    let sourceBuffer = null;
    let objectUrl = null;

    let pendingBytes = new Uint8Array(0);

    let initFtyp = null;
    let initMoov = null;
    let initAppended = false;

    let pendingMoof = null;

    let sourceBufferQueue = [];

    let stopped = false;
    let fatal = false;

    let firstFrameTimer = null;

    let playbackStarted = false;
    let playbackStarting = false;
    let initialSeekDone = false;

    const cleanupListeners = [];

    const fail = (error) => {
      if (stopped || fatal) return;

      fatal = true;

      clearTimeout(firstFrameTimer);

      console.error(
        'V380 MSE playback error:',
        error,
      );

      setPhase('error');

      controller.abort();

      if (reader) {
        reader.cancel().catch(() => {});
      }
    };

    const listen = (target, event, handler) => {
      target.addEventListener(event, handler);

      cleanupListeners.push(() => {
        target.removeEventListener(event, handler);
      });
    };

    /**
     * Start playback at the actual buffered timestamp.
     *
     * The bridge's tfdt can start at a non-zero timestamp.
     * For example, the first buffered range might start at 375s,
     * while the video element's initial currentTime is 0.
     */
    const tryStartPlayback = async () => {
      if (
        stopped ||
        fatal ||
        playbackStarted ||
        playbackStarting ||
        !video.buffered.length
      ) {
        return;
      }

      try {
        const start = video.buffered.start(0);
        const end = video.buffered.end(0);

        if (end - start < 0.1) return;

        // Seek once to the actual beginning of the buffered range.
        if (!initialSeekDone) {
          initialSeekDone = true;

          console.log('V380 initial buffer:', {
            start,
            end,
            currentTime: video.currentTime,
          });

          video.currentTime = start + 0.05;
        }

        // Wait until the browser has data available at this position.
        if (
          video.readyState <
          HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
          return;
        }

        playbackStarting = true;

        await video.play();

        if (stopped || fatal) return;

        playbackStarted = true;

        clearTimeout(firstFrameTimer);

        console.log('V380 playback started:', {
          currentTime: video.currentTime,
          bufferedStart: start,
          bufferedEnd: end,
          readyState: video.readyState,
        });

      } catch (error) {
        if (
          !stopped &&
          !fatal &&
          error?.name !== 'AbortError'
        ) {
          console.error(
            'V380 playback start failed:',
            error,
          );
        }
      } finally {
        playbackStarting = false;
      }
    };

    const pumpQueue = () => {
      if (
        stopped ||
        fatal ||
        !sourceBuffer ||
        sourceBuffer.updating ||
        sourceBufferQueue.length === 0
      ) {
        return;
      }

      const next = sourceBufferQueue[0];

      try {
        sourceBuffer.appendBuffer(next);
        sourceBufferQueue.shift();

      } catch (error) {
        if (error?.name === 'QuotaExceededError') {
          try {
            const currentTime = video.currentTime;

            if (
              sourceBuffer.buffered.length > 0 &&
              currentTime > 35
            ) {
              const start =
                sourceBuffer.buffered.start(0);

              const end = Math.min(
                currentTime - 30,
                sourceBuffer.buffered.end(0),
              );

              if (end > start) {
                sourceBuffer.remove(start, end);
                return;
              }
            }
          } catch {
            // Continue to normal error handling.
          }
        }

        fail(error);
      }
    };

    const enqueue = (bytes) => {
      if (stopped || fatal) return;

      sourceBufferQueue.push(bytes);
      pumpQueue();
    };

    const processBoxes = (boxes) => {
      for (const box of boxes) {
        if (stopped || fatal) return;

        if (box.type === 'ftyp') {
          initFtyp = box.data;
        } else if (box.type === 'moov') {
          initMoov = box.data;
        }

        if (
          !initAppended &&
          initFtyp &&
          initMoov
        ) {
          enqueue(
            concatBytes([
              initFtyp,
              initMoov,
            ]),
          );

          initAppended = true;
        }

        if (box.type === 'moof') {
          pendingMoof = box.data;

        } else if (
          box.type === 'mdat' &&
          pendingMoof
        ) {
          if (!initAppended) {
            throw new Error(
              'Received media fragment before initialization segment',
            );
          }

          enqueue(
            concatBytes([
              pendingMoof,
              box.data,
            ]),
          );

          pendingMoof = null;
        }
      }
    };

    const consumeBytes = (chunk) => {
      pendingBytes = concatBytes([
        pendingBytes,
        chunk,
      ]);

      const parsed = extractBoxes(pendingBytes);

      pendingBytes = parsed.remaining;

      processBoxes(parsed.boxes);
    };

    const start = async () => {
      try {
        mediaSource = new MediaSource();

        objectUrl = URL.createObjectURL(mediaSource);

        video.muted = true;
        video.playsInline = true;
        video.autoplay = true;
        video.preload = 'auto';

        video.src = objectUrl;
        video.load();

        if (mediaSource.readyState !== 'open') {
          await new Promise((resolve, reject) => {
            const onOpen = () => resolve();

            const onError = () => {
              reject(
                new Error('MediaSource failed to open'),
              );
            };

            mediaSource.addEventListener(
              'sourceopen',
              onOpen,
              { once: true },
            );

            mediaSource.addEventListener(
              'sourceclose',
              onError,
              { once: true },
            );

            cleanupListeners.push(() => {
              mediaSource?.removeEventListener(
                'sourceopen',
                onOpen,
              );

              mediaSource?.removeEventListener(
                'sourceclose',
                onError,
              );
            });
          });
        }

        if (stopped) return;

        sourceBuffer = mediaSource.addSourceBuffer(
          FMP4_MIME,
        );

        sourceBuffer.mode = 'segments';

        listen(sourceBuffer, 'updateend', () => {
          pumpQueue();
          tryStartPlayback();
        });

        listen(sourceBuffer, 'error', () => {
          fail(
            new Error(
              'SourceBuffer reported a decoding error',
            ),
          );
        });

        listen(video, 'loadeddata', () => {
          tryStartPlayback();
        });

        listen(video, 'canplay', () => {
          tryStartPlayback();
        });

        listen(video, 'playing', () => {
          if (stopped || fatal) return;

          playbackStarted = true;

          clearTimeout(firstFrameTimer);

          ready();
        });

        firstFrameTimer = setTimeout(() => {
          if (
            !stopped &&
            !fatal &&
            !playbackStarted
          ) {
            fail(
              new Error(
                'Timed out waiting for the first video frame',
              ),
            );
          }
        }, FIRST_FRAME_TIMEOUT);

        const response = await fetch(src, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            Accept: 'video/mp4',
          },
        });

        if (!response.ok) {
          throw new Error(
            `V380 bridge returned HTTP ${response.status}`,
          );
        }

        const contentType = (
          response.headers.get('content-type') || ''
        ).toLowerCase();

        if (!contentType.includes('video/mp4')) {
          throw new Error(
            `Expected video/mp4 but received ${contentType || 'unknown content type'}`,
          );
        }

        if (!response.body) {
          throw new Error(
            'Browser does not expose the streaming response body',
          );
        }

        reader = response.body.getReader();

        while (!stopped && !fatal) {
          const { value, done } = await reader.read();

          if (done) {
            if (!stopped && !fatal) {
              throw new Error(
                'V380 stream ended unexpectedly',
              );
            }

            break;
          }

          if (value?.length) {
            consumeBytes(value);
          }
        }

      } catch (error) {
        if (
          !stopped &&
          !fatal &&
          error?.name !== 'AbortError'
        ) {
          fail(error);
        }
      }
    };

    start();

    return () => {
      stopped = true;

      clearTimeout(firstFrameTimer);

      controller.abort();

      if (reader) {
        reader.cancel().catch(() => {});
      }

      cleanupListeners.forEach((cleanup) => {
        try {
          cleanup();
        } catch {
          // Ignore cleanup errors.
        }
      });

      sourceBufferQueue = [];

      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore media cleanup errors.
      }

      if (
        mediaSource &&
        mediaSource.readyState === 'open'
      ) {
        try {
          mediaSource.endOfStream();
        } catch {
          // SourceBuffer may still be updating.
        }
      }

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [
    src,
    live.streamType,
    ready,
  ]);

  const retry = () => {
    setTries(0);
    setNonce((n) => n + 1);
    setPhase('loading');
    reported.current = false;
    refresh();
  };

  const toggleFull = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      wrap.current?.requestFullscreen?.();
    }
  };

  const [placeholderTitle, placeholderText] =
    PLACEHOLDER[
      live.demo ? 'demo' : live.state
    ] || PLACEHOLDER.offline;

  const title =
    live.state === 'online' && !live.demo
      ? 'Camera online — no video stream yet'
      : placeholderTitle;

  const text = live.message || placeholderText;

  const Overlay = ({
    children,
    icon: Icon = Camera,
    spin = false,
  }) => (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-bg2/95 p-4 text-center">
      <Icon
        className={`h-8 w-8 ${
          spin
            ? 'animate-spin text-accent'
            : 'text-mute'
        }`}
      />

      {children}
    </div>
  );

  return (
    <div
      ref={wrap}
      className={`group relative aspect-video overflow-hidden rounded-xl border border-line bg-black ${className}`}
    >
      {/* MJPEG */}
      {src && live.streamType === 'mjpeg' && (
        <img
          key={nonce}
          ref={media}
          src={src}
          alt={`${camera.name} live stream`}
          onLoad={ready}
          onError={failed}
          className="h-full w-full object-contain"
        />
      )}

      {/* Browser-native video */}
      {src && live.streamType === 'video' && (
        <video
          key={nonce}
          ref={media}
          src={src}
          autoPlay
          muted
          playsInline
          onPlaying={ready}
          onError={failed}
          className="h-full w-full object-contain"
        />
      )}

      {/* Fragmented MP4 */}
      {src && live.streamType === 'fmp4' && (
        <video
          key={nonce}
          ref={media}
          autoPlay
          muted
          playsInline
          onPlaying={ready}
          onError={failed}
          className="h-full w-full object-contain"
        />
      )}

      {/* Loading overlay */}
      {src && phase === 'loading' && (
        <Overlay icon={Loader2} spin>
          <p className="text-sm text-ink2">
            {tries
              ? `Reconnecting… (${tries}/${maxAttempts})`
              : 'Connecting to stream…'}
          </p>
        </Overlay>
      )}

      {/* Error overlay */}
      {src && phase === 'error' && (
        <Overlay icon={VideoOff}>
          <p className="text-sm font-medium">
            Stream disconnected
          </p>

          <p className="text-xs text-ink2">
            {auto && tries < maxAttempts
              ? `Retrying in ${intervalSec}s…`
              : 'Could not load the stream.'}
          </p>

          <Button size="sm" onClick={retry}>
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </Button>
        </Overlay>
      )}

      {/* No stream configured */}
      {!src && (
        <Overlay
          icon={
            live.state === 'connecting' && !live.demo
              ? Loader2
              : Camera
          }
          spin={
            live.state === 'connecting' && !live.demo
          }
        >
          <p className="text-sm font-medium">
            {title}
          </p>

          <p className="max-w-xs text-xs text-ink2">
            {text}
          </p>

          {live.state !== 'disabled' && (
            <Button
              size="sm"
              onClick={retry}
              className="mt-1"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          )}
        </Overlay>
      )}

      {/* Live indicator */}
      {src && phase === 'playing' && (
        <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-ok">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" />
          LIVE
        </span>
      )}

      {/* Fullscreen */}
      <button
        onClick={toggleFull}
        aria-label={
          full ? 'Exit fullscreen' : 'Fullscreen'
        }
        className="absolute bottom-3 right-3 rounded-lg bg-black/60 p-2 text-ink opacity-90 transition hover:bg-black/80 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
      >
        {full ? (
          <Minimize2 className="h-4 w-4" />
        ) : (
          <Maximize2 className="h-4 w-4" />
        )}
      </button>
    </div>
  );
}
