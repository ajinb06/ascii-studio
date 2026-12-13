import { DecodedGif, LoadedGif } from '../../types/gif';
import { GIF_LIMITS, GifParseError, decodeGif } from './gifDecoder';

export const SUPPORTED_GIF_MIME_TYPES = ['image/gif'] as const;
export const SUPPORTED_GIF_FORMAT_LABELS = ['GIF'] as const;
export const SUPPORTED_GIF_ACCEPT = '.gif,image/gif';
export const MAX_GIF_FILE_SIZE_BYTES = GIF_LIMITS.maxFileSizeBytes;

const SUPPORTED_GIF_EXTENSIONS = new Set(['gif']);

type FileLike = Pick<File, 'name' | 'size' | 'type'>;

/**
 * Validates whether a File is a supported GIF.
 */
export function validateGifFile(file: FileLike): string | null {
  if (!file) {
    return 'No file was provided.';
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const hasSupportedMime = (SUPPORTED_GIF_MIME_TYPES as readonly string[]).includes(
    file.type.toLowerCase(),
  );
  const hasSupportedExtension = SUPPORTED_GIF_EXTENSIONS.has(extension);

  if (!hasSupportedMime && !hasSupportedExtension) {
    return `Unsupported file format "${file.name}". Please select an animated GIF.`;
  }

  if (file.size === 0) {
    return `File "${file.name}" is empty (0 bytes).`;
  }

  if (file.size > MAX_GIF_FILE_SIZE_BYTES) {
    return `File "${file.name}" exceeds the 20 MB GIF size limit.`;
  }

  return null;
}

interface GifWorkerResponse {
  ok: boolean;
  decoded?: DecodedGif;
  message?: string;
}

/**
 * Raised when a caller aborts GIF loading. The caller's request guard decides
 * whether the cancellation is shown.
 */
export class GifLoadCancelledError extends Error {
  constructor() {
    super('GIF loading was cancelled.');
    this.name = 'AbortError';
  }
}

function isDecodedGif(value: unknown): value is DecodedGif {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DecodedGif>;
  return (
    typeof candidate.width === 'number' &&
    typeof candidate.height === 'number' &&
    typeof candidate.loopCount === 'number' &&
    typeof candidate.totalDurationMs === 'number' &&
    Array.isArray(candidate.frames) &&
    candidate.frames.length > 0 &&
    candidate.frames.every(
      (frame) =>
        Boolean(frame) &&
        frame.rgba instanceof Uint8ClampedArray &&
        typeof frame.delayMs === 'number',
    )
  );
}

/**
 * Decodes on the main thread. The decode yields once first, so an abort that
 * arrives before it starts avoids the work completely.
 */
function decodeGifOnMainThread(
  buffer: ArrayBuffer,
  signal?: AbortSignal,
): Promise<DecodedGif> {
  if (signal?.aborted) return Promise.reject(new GifLoadCancelledError());

  return new Promise<DecodedGif>((resolve, reject) => {
    window.setTimeout(() => {
      if (signal?.aborted) {
        reject(new GifLoadCancelledError());
        return;
      }
      try {
        resolve(decodeGif(new Uint8Array(buffer)));
      } catch (error) {
        reject(error);
      }
    }, 0);
  });
}

/**
 * Decodes GIF bytes in a module Worker when the browser supports one. If the
 * Worker cannot be created, stops at runtime or sends a malformed reply, the
 * decode continues on the main thread.
 */
function decodeGifInWorker(
  buffer: ArrayBuffer,
  signal?: AbortSignal,
): Promise<DecodedGif> {
  if (signal?.aborted) return Promise.reject(new GifLoadCancelledError());

  if (typeof Worker === 'undefined') {
    return decodeGifOnMainThread(buffer, signal);
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL('./gifDecodeWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return decodeGifOnMainThread(buffer, signal);
  }

  return new Promise<DecodedGif>((resolve, reject) => {
    let settled = false;

    const detach = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      signal?.removeEventListener('abort', handleAbort);
      try {
        worker.terminate();
      } catch {
        // The Worker has already stopped.
      }
    };

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      detach();
      reject(error);
    };

    // A broken Worker must not fail the load: decode the same bytes here.
    const startFallback = () => {
      if (settled) return;
      settled = true;
      detach();
      if (signal?.aborted) {
        reject(new GifLoadCancelledError());
        return;
      }
      decodeGifOnMainThread(buffer, signal).then(resolve, reject);
    };

    function handleAbort() {
      fail(new GifLoadCancelledError());
    }

    worker.onmessage = (event: MessageEvent<GifWorkerResponse>) => {
      if (settled) return;

      const data = event.data as unknown;
      if (!data || typeof data !== 'object' || typeof (data as GifWorkerResponse).ok !== 'boolean') {
        startFallback();
        return;
      }

      const response = data as GifWorkerResponse;
      if (!response.ok) {
        // A real decode error: the main thread would report the same message.
        fail(
          new GifParseError(
            response.message ?? 'The GIF could not be decoded in the background.',
          ),
        );
        return;
      }

      if (!isDecodedGif(response.decoded)) {
        startFallback();
        return;
      }

      settled = true;
      detach();
      resolve(response.decoded);
    };

    worker.onerror = () => startFallback();
    worker.onmessageerror = () => startFallback();

    signal?.addEventListener('abort', handleAbort);

    try {
      // Send a copy, so the bytes stay available for a main-thread fallback.
      worker.postMessage(buffer);
    } catch {
      startFallback();
    }
  });
}

export interface GifLoadOptions {
  /** Stops loading when the selection is replaced, cleared or unmounted. */
  signal?: AbortSignal;
}

/**
 * Reads and decodes an animated GIF. Decoding runs in a Worker so the loading
 * state stays responsive; frame conversion starts later.
 */
export async function loadGifFromFile(
  file: File,
  options?: GifLoadOptions,
): Promise<LoadedGif> {
  const signal = options?.signal;

  const validationError = validateGifFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  if (signal?.aborted) {
    throw new GifLoadCancelledError();
  }

  const buffer = await file.arrayBuffer();

  if (signal?.aborted) {
    throw new GifLoadCancelledError();
  }

  // Give the browser one frame to paint the loading state.
  await new Promise<void>((resolve) => {
    window.setTimeout(resolve, 0);
  });

  if (signal?.aborted) {
    throw new GifLoadCancelledError();
  }

  const decoded = await decodeGifInWorker(buffer, signal);

  return {
    ...decoded,
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type || 'image/gif',
  };
}

/**
 * Releases GIF frame buffers. Frames are plain typed arrays, so dropping the
 * reference is enough for the garbage collector.
 */
export function releaseLoadedGif(gif: LoadedGif | null): void {
  if (!gif) return;
  gif.frames.length = 0;
}
