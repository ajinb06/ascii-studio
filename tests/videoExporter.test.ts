import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONVERSION_SETTINGS } from '../src/constants/charsets.ts';
import { VideoFrameProcessor } from '../src/engine/video/videoProcessor.ts';
import {
  DEFAULT_VIDEO_EXPORT_FPS,
  MAX_VIDEO_EXPORT_DURATION_SECONDS,
  MAX_VIDEO_EXPORT_FPS,
  MIN_VIDEO_EXPORT_FPS,
  WEBM_MIME_CANDIDATES,
  VideoExportCancelledError,
  VideoExportSurface,
  exportAsciiVideo,
  getSupportedWebmMimeType,
  normalizeExportFps,
  validateVideoExport,
} from '../src/engine/video/videoExporter.ts';

const SETTINGS = { ...DEFAULT_CONVERSION_SETTINGS };
const ENV_OK = {
  hasMediaRecorder: true,
  hasCanvasCapture: true,
  supportedMimeType: 'video/webm;codecs=vp9',
};

// ---------------------------------------------------------------------------
// Minimal fake DOM. The exporter only needs Canvas 2D drawing, video element
// state and MediaRecorder behaviour, so a tiny stub is enough here.
// ---------------------------------------------------------------------------

let canvasCount = 0;

class FakeContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.font = '';
    this.fillStyle = '';
    this.textBaseline = '';
    this.textAlign = '';
    this.fillTextCalls = [];
    this.fillRectCalls = 0;
    this.clearRectCalls = 0;
    this.imageSmoothingEnabled = false;
    this.imageSmoothingQuality = 'low';
  }

  measureText(text) {
    return { width: String(text).length * 8 };
  }

  clearRect() {
    this.clearRectCalls += 1;
  }

  fillRect() {
    this.fillRectCalls += 1;
  }

  drawImage() {}

  getImageData(_x, _y, width, height) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      const shade = 120 + ((i / 4) % 120);
      data[i] = shade;
      data[i + 1] = shade;
      data[i + 2] = shade;
      data[i + 3] = 255;
    }
    return { data, width, height };
  }

  fillText(text, x, y) {
    this.fillTextCalls.push({ text, x, y, color: this.fillStyle });
  }
}

class FakeCanvas {
  constructor() {
    canvasCount += 1;
    this.width = 300;
    this.height = 150;
    this.context = new FakeContext(this);
    this.captureStreamCalls = [];
    this.lastStream = null;
  }

  getContext() {
    return this.context;
  }

  captureStream(fps) {
    this.captureStreamCalls.push(fps);
    this.lastStream = createFakeStream();
    return this.lastStream;
  }
}

class FakeTrack {
  constructor() {
    this.stopped = false;
  }

  stop() {
    this.stopped = true;
  }
}

function createFakeStream() {
  const videoTrack = new FakeTrack();
  const audioTrack = new FakeTrack();
  return {
    videoTrack,
    audioTrack,
    getTracks: () => [videoTrack, audioTrack],
    getVideoTracks: () => [videoTrack],
  };
}

class FakeVideoElement {
  constructor(duration = 0.4) {
    this.duration = duration;
    this.videoWidth = 160;
    this.videoHeight = 90;
    this.readyState = 2;
    this._currentTime = 0;
    this.paused = true;
    this.ended = false;
    this.muted = false;
    this.playbackRate = 1;
    this.playbackRateWrites = [];
    this.listeners = new Map();
    this.timer = null;
    this.seekHandler = null;
  }

  get currentTime() {
    return this._currentTime;
  }

  set currentTime(value) {
    this._currentTime = value;
    if (this.seekHandler) {
      this.seekHandler();
    }
    setTimeout(() => this.dispatch('seeked'), 0);
  }

  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item !== handler),
    );
  }

  dispatch(type) {
    for (const handler of [...(this.listeners.get(type) ?? [])]) {
      handler({ type });
    }
  }

  advance(delta) {
    if (this.paused) return;
    this._currentTime = Math.min(this.duration, this._currentTime + delta);
    if (this._currentTime >= this.duration) {
      this.ended = true;
      this.paused = true;
      this.dispatch('ended');
      return;
    }
    this.timer = setTimeout(() => this.advance(delta), 20);
  }

  play() {
    this.paused = false;
    this.ended = false;
    this.dispatch('play');
    this.timer = setTimeout(() => this.advance(0.05), 20);
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dispatch('pause');
  }
}

class FakeMediaRecorder {
  static instances = [];
  static supported = new Set(['video/webm;codecs=vp9']);
  static isTypeSupported(type) {
    return FakeMediaRecorder.supported.has(type);
  }

  constructor(stream, options) {
    this.stream = stream;
    this.mimeType = options?.mimeType ?? null;
    this.videoBitsPerSecond = options?.videoBitsPerSecond ?? null;
    this.state = 'inactive';
    this.timeslice = null;
    this.ondataavailable = null;
    this.onerror = null;
    this.onstop = null;
    FakeMediaRecorder.instances.push(this);
  }

  start(timeslice) {
    this.state = 'recording';
    this.timeslice = timeslice;
  }

  stop() {
    if (this.state === 'inactive') return;
    this.state = 'inactive';
    setTimeout(() => {
      if (this.ondataavailable) {
        this.ondataavailable({
          data: new Blob([new Uint8Array([7, 7, 7, 7])], { type: this.mimeType }),
        });
      }
      if (this.onstop) this.onstop();
    }, 0);
  }
}

function installFakeDom() {
  canvasCount = 0;
  FakeMediaRecorder.instances = [];
  globalThis.document = {
    createElement: (tag) => {
      if (tag !== 'canvas') throw new Error(`Unexpected element: ${tag}`);
      return new FakeCanvas();
    },
  };
  globalThis.MediaRecorder = FakeMediaRecorder;
}

function makeLoadedVideo(element, overrides = {}) {
  return {
    element,
    fileName: 'Demo Clip.mp4',
    fileSize: 1024,
    mimeType: 'video/mp4',
    width: element.videoWidth,
    height: element.videoHeight,
    duration: element.duration,
    objectUrl: 'blob:fake',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// MIME + capability detection
// ---------------------------------------------------------------------------

test('MIME candidates are ordered from VP9 to generic WebM', () => {
  assert.deepEqual([...WEBM_MIME_CANDIDATES], [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ]);
});

test('getSupportedWebmMimeType returns the first supported candidate', () => {
  assert.equal(getSupportedWebmMimeType(() => false), null);
  assert.equal(
    getSupportedWebmMimeType((type) => type === 'video/webm'),
    'video/webm',
  );
  assert.equal(
    getSupportedWebmMimeType((type) => type === 'video/webm;codecs=vp8'),
    'video/webm;codecs=vp8',
  );
  assert.equal(getSupportedWebmMimeType(() => true), 'video/webm;codecs=vp9');
});

test('getSupportedWebmMimeType ignores probes that throw', () => {
  const mime = getSupportedWebmMimeType((type) => {
    if (type.includes('vp9')) throw new Error('probe failed');
    return type === 'video/webm';
  });
  assert.equal(mime, 'video/webm');
});

test('getSupportedWebmMimeType returns null without MediaRecorder', () => {
  const original = globalThis.MediaRecorder;
  delete globalThis.MediaRecorder;
  try {
    assert.equal(getSupportedWebmMimeType(), null);
  } finally {
    globalThis.MediaRecorder = original;
  }
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

test('normalizeExportFps clamps and defaults', () => {
  assert.equal(normalizeExportFps(undefined), DEFAULT_VIDEO_EXPORT_FPS);
  assert.equal(normalizeExportFps(Number.NaN), DEFAULT_VIDEO_EXPORT_FPS);
  assert.equal(normalizeExportFps(1), MIN_VIDEO_EXPORT_FPS);
  assert.equal(normalizeExportFps(500), MAX_VIDEO_EXPORT_FPS);
  assert.equal(normalizeExportFps(29.6), 30);
});

test('validateVideoExport rejects missing, invalid and unsupported input', () => {
  installFakeDom();
  const element = new FakeVideoElement();
  const video = makeLoadedVideo(element);

  assert.match(validateVideoExport(null, ENV_OK), /Load a video/i);

  const noFrameElement = new FakeVideoElement();
  noFrameElement.videoWidth = 0;
  const noFrame = makeLoadedVideo(noFrameElement, { width: 0 });
  assert.match(validateVideoExport(noFrame, ENV_OK), /decoded frame/i);

  const zeroDuration = makeLoadedVideo(new FakeVideoElement(0));
  assert.match(validateVideoExport(zeroDuration, ENV_OK), /invalid duration/i);

  const tooLong = makeLoadedVideo(
    new FakeVideoElement(MAX_VIDEO_EXPORT_DURATION_SECONDS + 5),
  );
  assert.match(validateVideoExport(tooLong, ENV_OK), /too long/i);

  assert.match(
    validateVideoExport(video, { ...ENV_OK, hasMediaRecorder: false }),
    /MediaRecorder/i,
  );
  assert.match(
    validateVideoExport(video, { ...ENV_OK, hasCanvasCapture: false }),
    /captureStream/i,
  );
  assert.match(
    validateVideoExport(video, { ...ENV_OK, supportedMimeType: null }),
    /WebM/i,
  );

  assert.equal(validateVideoExport(video, ENV_OK), null);
});

// ---------------------------------------------------------------------------
// Frame rendering surface
// ---------------------------------------------------------------------------

test('VideoExportSurface reuses one Canvas and paints every ASCII cell', () => {
  installFakeDom();
  const surface = new VideoExportSurface();
  const video = new FakeVideoElement();

  const first = surface.renderFrame(video, SETTINGS);
  assert.ok(first);
  assert.equal(first.columns, SETTINGS.outputWidth);

  const canvas = surface.getCanvas();
  const layout = surface.getLayout();
  assert.ok(layout);
  assert.equal(canvas.width, layout.canvasWidth);
  assert.equal(canvas.height, layout.canvasHeight);

  const firstDrawCount = canvas.context.fillTextCalls.length;
  assert.equal(firstDrawCount, first.columns * first.rows);
  assert.ok(firstDrawCount > 0);
  assert.equal(canvas.context.fillRectCalls, 1);

  const second = surface.renderFrame(video, SETTINGS);
  assert.ok(second);
  // One Canvas for the frame processor and one for the export surface.
  assert.equal(canvasCount, 2);
  assert.equal(surface.getCanvas(), canvas, 'Canvas is reused across frames');
  assert.equal(canvas.context.fillTextCalls.length, firstDrawCount * 2);

  surface.dispose();
  assert.equal(canvas.width, 0);
  assert.equal(canvas.height, 0);
});

test('VideoExportSurface honours colour mode and spacing settings', () => {
  installFakeDom();
  const surface = new VideoExportSurface();
  const video = new FakeVideoElement();

  surface.renderFrame(video, { ...SETTINGS, colorMode: 'monochrome', letterSpacing: 0.2 });
  const canvas = surface.getCanvas();
  const layout = surface.getLayout();
  assert.ok(layout);
  assert.ok(layout.charStepX > 0);
  const colors = new Set(canvas.context.fillTextCalls.map((call) => call.color));
  assert.deepEqual([...colors], [SETTINGS.monochromeColor]);

  surface.dispose();

  const rgbSurface = new VideoExportSurface();
  rgbSurface.renderFrame(video, { ...SETTINGS, colorMode: 'rgb' });
  const rgbCalls = rgbSurface.getCanvas().context.fillTextCalls;
  assert.ok(rgbCalls.length > 0);
  assert.ok(rgbCalls.every((call) => /^rgb\(\d+,\d+,\d+\)$/.test(call.color)));
  rgbSurface.dispose();
});

// ---------------------------------------------------------------------------
// End-to-end export with fake browser APIs
// ---------------------------------------------------------------------------

test('exportAsciiVideo records WebM, reports progress and restores playback', async () => {
  installFakeDom();
  const element = new FakeVideoElement(1);
  element._currentTime = 0.1;
  element.muted = false;
  element.playbackRate = 2;
  const video = makeLoadedVideo(element);

  const stages = [];
  const result = await exportAsciiVideo(
    video,
    SETTINGS,
    {
      fps: 10,
      videoBitsPerSecond: 1_000_000,
      onProgress: (progress) => stages.push(progress.stage),
    },
    ENV_OK,
  );

  assert.equal(result.mimeType, 'video/webm;codecs=vp9');
  assert.equal(result.fps, 10);
  // Frame count depends on timer pacing, but it must stay inside the budget.
  assert.ok(result.frameCount >= 2, `expected at least 2 frames, got ${result.frameCount}`);
  assert.ok(result.frameCount <= 10, `expected at most 10 frames, got ${result.frameCount}`);
  assert.equal(result.durationSeconds, result.frameCount / 10);
  assert.equal(result.fileName, 'demo-clip_ascii-96w-green-phosphor.webm');
  assert.ok(result.width > 0 && result.height > 0);
  assert.ok(result.blob.size > 0);

  assert.equal(stages[0], 'preparing');
  assert.ok(stages.includes('recording'));
  assert.equal(stages.at(-1), 'completed');

  const recorder = FakeMediaRecorder.instances.at(-1);
  assert.equal(recorder.mimeType, 'video/webm;codecs=vp9');
  assert.equal(recorder.videoBitsPerSecond, 1_000_000);
  assert.equal(recorder.state, 'inactive');
  assert.equal(recorder.timeslice, 1000);

  const stream = recorder.stream;
  assert.equal(stream.videoTrack.stopped, true);
  assert.equal(stream.audioTrack.stopped, true);

  // Playback state restored.
  assert.equal(element.muted, false);
  assert.equal(element.playbackRate, 2);
  assert.equal(element.paused, true);
  assert.ok(Math.abs(element.currentTime - 0.1) < 0.001);
});

test('exportAsciiVideo rejects with AbortError and releases media tracks', async () => {
  installFakeDom();
  const element = new FakeVideoElement(3);
  const video = makeLoadedVideo(element, { duration: 3 });

  const controller = new AbortController();
  const stages = [];
  const promise = exportAsciiVideo(
    video,
    SETTINGS,
    {
      fps: 10,
      signal: controller.signal,
      onProgress: (progress) => {
        stages.push(progress.stage);
        if (progress.stage === 'recording') {
          controller.abort();
        }
      },
    },
    ENV_OK,
  );

  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof VideoExportCancelledError);
    assert.equal(error.name, 'AbortError');
    return true;
  });

  assert.ok(stages.includes('recording'));
  assert.equal(stages.at(-1), 'cancelled');

  const recorder = FakeMediaRecorder.instances.at(-1);
  assert.equal(recorder.state, 'inactive');
  assert.equal(recorder.stream.videoTrack.stopped, true);
  assert.equal(element.paused, true);
});

test('exportAsciiVideo stops before recording when the signal is already aborted', async () => {
  installFakeDom();
  const element = new FakeVideoElement();
  const video = makeLoadedVideo(element);
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    exportAsciiVideo(video, SETTINGS, { signal: controller.signal }, ENV_OK),
    VideoExportCancelledError,
  );
  assert.equal(FakeMediaRecorder.instances.length, 0);
});

test('exportAsciiVideo validates before creating a recorder', async () => {
  installFakeDom();
  await assert.rejects(
    exportAsciiVideo(null, SETTINGS, {}, ENV_OK),
    /Load a video/i,
  );
  assert.equal(FakeMediaRecorder.instances.length, 0);

  const video = makeLoadedVideo(new FakeVideoElement());
  await assert.rejects(
    exportAsciiVideo(video, SETTINGS, {}, { ...ENV_OK, supportedMimeType: null }),
    /WebM/i,
  );
  assert.equal(FakeMediaRecorder.instances.length, 0);
});
