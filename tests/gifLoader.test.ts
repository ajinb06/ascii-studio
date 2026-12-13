import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  GifLoadCancelledError,
  loadGifFromFile,
} from '../src/engine/gif/gifLoader.ts';
import type { DecodedGif } from '../src/types/gif.ts';

// ---------------------------------------------------------------------------
// A tiny two-frame GIF fixture
// ---------------------------------------------------------------------------

function uint16(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

function packCodes(codes: number[], codeSize: number): Uint8Array {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const code of codes) {
    buffer |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(buffer & 0xff);
      buffer >>>= 8;
      bits -= 8;
    }
  }
  if (bits > 0) bytes.push(buffer & 0xff);
  return Uint8Array.from(bytes);
}

function encodeLzw(indices: number[], minCodeSize: number): Uint8Array {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const codes: number[] = [];
  for (const index of indices) codes.push(clear, index);
  codes.push(end);
  return packCodes(codes, minCodeSize + 1);
}

function subBlocks(data: Uint8Array): number[] {
  const out: number[] = [];
  for (let offset = 0; offset < data.length; offset += 255) {
    const chunk = data.subarray(offset, offset + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0);
  return out;
}

const PALETTE = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 0],
] as const;

function buildGif(): Uint8Array {
  const bytes: number[] = [];
  for (const char of 'GIF89a') bytes.push(char.charCodeAt(0));
  bytes.push(...uint16(2), ...uint16(2));
  bytes.push(0x80 | 0x70 | 0x01); // global table, 4 entries
  bytes.push(0, 0);
  for (const [r, g, b] of PALETTE) bytes.push(r, g, b);

  const frames = [
    { pixels: [0, 0, 0, 0], delay: 10 },
    { pixels: [1, 1, 1, 1], delay: 20 },
  ];
  const minCodeSize = 2;

  for (const frame of frames) {
    bytes.push(0x21, 0xf9, 0x04, 0x00, ...uint16(frame.delay), 0x00, 0x00);
    bytes.push(0x2c);
    bytes.push(...uint16(0), ...uint16(0), ...uint16(2), ...uint16(2));
    bytes.push(0x00);
    bytes.push(minCodeSize);
    bytes.push(...subBlocks(encodeLzw(frame.pixels, minCodeSize)));
  }

  bytes.push(0x3b);
  return Uint8Array.from(bytes);
}

const GIF_BYTES = buildGif();

function makeGifFile(bytes: Uint8Array = GIF_BYTES): File {
  const copy = bytes.slice();
  return {
    name: 'test.gif',
    size: copy.byteLength,
    type: 'image/gif',
    arrayBuffer: async () => copy.buffer.slice(0) as ArrayBuffer,
  } as unknown as File;
}

// ---------------------------------------------------------------------------
// Fake Worker environment
// ---------------------------------------------------------------------------

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;

  message: unknown = null;
  transfer: Transferable[] | undefined;
  terminated = 0;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(message: unknown, transfer?: Transferable[]) {
    this.message = message;
    this.transfer = transfer;
  }

  terminate() {
    this.terminated += 1;
  }
}

class ThrowingWorker {
  constructor() {
    throw new Error('Worker creation is blocked.');
  }
}

interface TestGlobals {
  Worker?: unknown;
  window?: unknown;
}

const globalScope = globalThis as unknown as TestGlobals;

function installEnvironment(workerImplementation: unknown): () => void {
  const originalWorker = globalScope.Worker;
  const originalWindow = globalScope.window;

  globalScope.Worker = workerImplementation;
  globalScope.window = {
    setTimeout: (handler: () => void, timeout?: number) =>
      setTimeout(handler, timeout),
  };

  return () => {
    globalScope.Worker = originalWorker;
    globalScope.window = originalWindow;
  };
}

async function waitForWorker(): Promise<FakeWorker> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const found = FakeWorker.instances[0];
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('The loader did not create a Worker.');
}

function craftedDecode(loopCount: number): DecodedGif {
  return {
    width: 1,
    height: 1,
    frames: [
      {
        rgba: new Uint8ClampedArray([1, 2, 3, 255]),
        delayMs: 42,
        startTimeMs: 0,
      },
    ],
    loopCount,
    totalDurationMs: 42,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('a Worker construction failure uses the main-thread decoder', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(ThrowingWorker);

  try {
    const gif = await loadGifFromFile(makeGifFile());
    assert.equal(gif.frames.length, 2);
    assert.equal(gif.frames[0].delayMs, 100);
    assert.equal(gif.frames[1].delayMs, 200);
    assert.equal(gif.fileName, 'test.gif');
    assert.equal(FakeWorker.instances.length, 0);
  } finally {
    restore();
  }
});

test('a runtime Worker error falls back to the main thread', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const promise = loadGifFromFile(makeGifFile());
    const worker = await waitForWorker();
    assert.equal(worker.transfer, undefined, 'bytes are kept for a fallback');

    worker.onerror?.(new Event('error'));
    const gif = await promise;

    assert.equal(gif.frames.length, 2);
    assert.deepEqual(Array.from(gif.frames[0].rgba.subarray(0, 4)), [255, 0, 0, 255]);
    assert.equal(worker.terminated, 1, 'the failed Worker is terminated');
    assert.equal(worker.onmessage, null);
    assert.equal(worker.onerror, null);
    assert.equal(worker.onmessageerror, null);
  } finally {
    restore();
  }
});

test('a malformed Worker response falls back to the main thread', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const promise = loadGifFromFile(makeGifFile());
    const worker = await waitForWorker();

    worker.onmessage?.({ data: { ok: true, decoded: { width: 1 } } } as MessageEvent);
    const gif = await promise;

    assert.equal(gif.frames.length, 2);
    assert.equal(worker.terminated, 1);
    assert.equal(worker.onmessage, null);
  } finally {
    restore();
  }
});

test('a non-object Worker response falls back to the main thread', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const promise = loadGifFromFile(makeGifFile());
    const worker = await waitForWorker();

    worker.onmessage?.({ data: 'not a message' } as unknown as MessageEvent);
    const gif = await promise;

    assert.equal(gif.frames.length, 2);
    assert.equal(worker.terminated, 1);
  } finally {
    restore();
  }
});

test('a successful Worker decode never invokes the fallback', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const promise = loadGifFromFile(makeGifFile());
    const worker = await waitForWorker();

    worker.onmessage?.({ data: { ok: true, decoded: craftedDecode(7) } } as MessageEvent);
    const gif = await promise;

    assert.equal(gif.loopCount, 7, 'the Worker result is used as-is');
    assert.equal(gif.frames[0].delayMs, 42);
    assert.equal(gif.frames.length, 1);
    assert.equal(worker.terminated, 1);
    assert.equal(worker.onmessage, null);
    assert.equal(worker.onerror, null);
  } finally {
    restore();
  }
});

test('a reported decode error rejects without a fallback decode', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const promise = loadGifFromFile(makeGifFile());
    const worker = await waitForWorker();

    worker.onmessage?.({
      data: { ok: false, message: 'GIF frame data is incomplete.' },
    } as MessageEvent);

    await assert.rejects(promise, /frame data is incomplete/i);
    assert.equal(worker.terminated, 1);
    assert.equal(worker.onmessage, null);
  } finally {
    restore();
  }
});

test('cancellation stops the Worker and prevents a fallback', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const controller = new AbortController();
    const promise = loadGifFromFile(makeGifFile(), { signal: controller.signal });
    const worker = await waitForWorker();

    controller.abort();

    await assert.rejects(
      promise,
      (error: unknown) => error instanceof GifLoadCancelledError,
    );

    assert.equal(worker.terminated, 1);
    assert.equal(worker.onmessage, null);
    assert.equal(worker.onerror, null);
    assert.equal(worker.onmessageerror, null);
  } finally {
    restore();
  }
});

test('an already cancelled load creates no Worker', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      loadGifFromFile(makeGifFile(), { signal: controller.signal }),
      (error: unknown) => error instanceof GifLoadCancelledError,
    );
    assert.equal(FakeWorker.instances.length, 0);
  } finally {
    restore();
  }
});

test('a load cannot complete twice', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const promise = loadGifFromFile(makeGifFile());
    const worker = await waitForWorker();

    worker.onmessage?.({ data: { ok: true, decoded: craftedDecode(3) } } as MessageEvent);
    // A second message and a late error must be ignored.
    worker.onmessage?.({ data: { ok: true, decoded: craftedDecode(9) } } as MessageEvent);
    worker.onerror?.(new Event('error'));

    const gif = await promise;
    assert.equal(gif.loopCount, 3);
    assert.equal(worker.terminated, 1);
  } finally {
    restore();
  }
});

test('a fallback decode still reports invalid GIF data', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(FakeWorker);

  try {
    const invalid = Uint8Array.from([1, 2, 3, 4, 5, 6, 7]);
    const promise = loadGifFromFile(makeGifFile(invalid));
    const worker = await waitForWorker();

    worker.onerror?.(new Event('error'));

    await assert.rejects(promise, /not a valid GIF/i);
    assert.equal(worker.terminated, 1);
  } finally {
    restore();
  }
});

test('a missing Worker API decodes on the main thread', async () => {
  FakeWorker.instances = [];
  const restore = installEnvironment(undefined);

  try {
    const gif = await loadGifFromFile(makeGifFile());
    assert.equal(gif.frames.length, 2);
  } finally {
    restore();
  }
});
