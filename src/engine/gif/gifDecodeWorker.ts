import { decodeGif } from './gifDecoder';

interface WorkerScope {
  onmessage: ((event: MessageEvent<ArrayBuffer>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
}

const workerScope = self as unknown as WorkerScope;

/**
 * Decodes GIF bytes off the main thread so big files do not freeze the UI.
 */
workerScope.onmessage = (event) => {
  try {
    const decoded = decodeGif(new Uint8Array(event.data));
    const transfer = decoded.frames.map(
      (frame) => frame.rgba.buffer as ArrayBuffer,
    );
    workerScope.postMessage({ ok: true, decoded }, transfer);
  } catch (error) {
    workerScope.postMessage({
      ok: false,
      message:
        error instanceof Error ? error.message : 'Could not decode the GIF.',
    });
  }
};
