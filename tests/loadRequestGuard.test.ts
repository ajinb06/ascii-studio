import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createRequestGuard,
  runGuardedLoad,
} from '../src/engine/loadRequestGuard.ts';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolveFn, rejectFn) => {
    resolve = resolveFn;
    reject = rejectFn;
  });
  return { promise, resolve, reject };
}

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Mirrors the file-loading state of one workspace in App.tsx. */
function createWorkspace() {
  const guard = createRequestGuard();
  const state: {
    selected: string | null;
    status: LoadStatus;
    error: string | null;
  } = { selected: null, status: 'idle', error: null };
  const discarded: string[] = [];

  const select = (file: Deferred<string>) => {
    state.error = null;
    state.status = 'loading';
    return runGuardedLoad({
      guard,
      load: () => file.promise,
      onSuccess: (value) => {
        state.selected = value;
        state.status = 'ready';
      },
      onError: (message) => {
        state.error = message;
        state.status = state.selected ? 'ready' : 'error';
      },
      describeError: (error) =>
        error instanceof Error ? error.message : 'Unexpected error while loading.',
      onDiscard: (value) => discarded.push(value),
    });
  };

  return { guard, state, discarded, select };
}

test('a slower earlier selection cannot replace the newer file', async () => {
  const workspace = createWorkspace();
  const first = defer<string>();
  const second = defer<string>();

  const firstLoad = workspace.select(first);
  const secondLoad = workspace.select(second);

  second.resolve('file-b');
  assert.equal(await secondLoad, 'applied');

  first.resolve('file-a');
  assert.equal(await firstLoad, 'stale');

  assert.equal(workspace.state.selected, 'file-b');
  assert.equal(workspace.state.status, 'ready');
  assert.equal(workspace.state.error, null);
  assert.deepEqual(workspace.discarded, ['file-a']);
});

test('a stale failure does not show an error after a newer success', async () => {
  const workspace = createWorkspace();
  const first = defer<string>();
  const second = defer<string>();

  const firstLoad = workspace.select(first);
  const secondLoad = workspace.select(second);

  second.resolve('file-b');
  await secondLoad;

  first.reject(new Error('file A could not be decoded'));
  assert.equal(await firstLoad, 'stale');

  assert.equal(workspace.state.selected, 'file-b');
  assert.equal(workspace.state.status, 'ready');
  assert.equal(workspace.state.error, null);
});

test('loading state belongs to the latest request only', async () => {
  const workspace = createWorkspace();
  const first = defer<string>();
  const second = defer<string>();

  const firstLoad = workspace.select(first);
  assert.equal(workspace.state.status, 'loading');

  const secondLoad = workspace.select(second);
  assert.equal(workspace.state.status, 'loading');

  second.resolve('file-b');
  await secondLoad;
  assert.equal(workspace.state.status, 'ready');

  // The still-pending first request cannot move the newer status back.
  assert.equal(workspace.state.status, 'ready');

  first.resolve('file-a');
  await firstLoad;
  assert.equal(workspace.state.status, 'ready');
  assert.equal(workspace.state.selected, 'file-b');
});

test('a new selection recovers after an earlier failure', async () => {
  const workspace = createWorkspace();
  const failed = defer<string>();
  const recovered = defer<string>();

  const failedLoad = workspace.select(failed);
  failed.reject(new Error('unsupported image format'));
  await failedLoad;

  assert.equal(workspace.state.status, 'error');
  assert.equal(workspace.state.error, 'unsupported image format');

  const recoveredLoad = workspace.select(recovered);
  assert.equal(workspace.state.error, null);
  assert.equal(workspace.state.status, 'loading');

  recovered.resolve('file-b');
  await recoveredLoad;

  assert.equal(workspace.state.selected, 'file-b');
  assert.equal(workspace.state.status, 'ready');
  assert.equal(workspace.state.error, null);
});

test('a failed selection keeps the previous file and its ready status', async () => {
  const workspace = createWorkspace();
  const loaded = defer<string>();
  const failed = defer<string>();

  const loadedRequest = workspace.select(loaded);
  loaded.resolve('file-a');
  await loadedRequest;

  const failedRequest = workspace.select(failed);
  failed.reject(new Error('file is too large'));
  await failedRequest;

  assert.equal(workspace.state.selected, 'file-a');
  assert.equal(workspace.state.status, 'ready');
  assert.equal(workspace.state.error, 'file is too large');
});

test('independent workspaces do not invalidate one another', async () => {
  const imageWorkspace = createWorkspace();
  const videoWorkspace = createWorkspace();
  const image = defer<string>();
  const video = defer<string>();

  const imageLoad = imageWorkspace.select(image);
  const videoLoad = videoWorkspace.select(video);

  video.resolve('video-b');
  assert.equal(await videoLoad, 'applied');

  image.resolve('image-a');
  assert.equal(await imageLoad, 'applied');

  assert.equal(imageWorkspace.state.selected, 'image-a');
  assert.equal(videoWorkspace.state.selected, 'video-b');
  assert.deepEqual(imageWorkspace.discarded, []);
  assert.deepEqual(videoWorkspace.discarded, []);
});

test('disposal prevents stale state updates from a pending load', async () => {
  const workspace = createWorkspace();
  const pending = defer<string>();

  const pendingLoad = workspace.select(pending);
  assert.equal(workspace.state.status, 'loading');

  workspace.guard.dispose();

  pending.resolve('file-a');
  assert.equal(await pendingLoad, 'stale');

  assert.equal(workspace.state.selected, null);
  assert.equal(workspace.state.status, 'loading');
  assert.deepEqual(workspace.discarded, ['file-a']);
});

test('invalidation discards a pending load, such as after a clear', async () => {
  const workspace = createWorkspace();
  const pending = defer<string>();

  const pendingLoad = workspace.select(pending);
  workspace.guard.invalidate();

  pending.resolve('file-a');
  assert.equal(await pendingLoad, 'stale');

  assert.equal(workspace.state.selected, null);
  assert.deepEqual(workspace.discarded, ['file-a']);
});

test('a resumed guard accepts new loads after cleanup, as StrictMode needs', async () => {
  const workspace = createWorkspace();
  const beforeCleanup = defer<string>();
  const afterCleanup = defer<string>();

  const earlyLoad = workspace.select(beforeCleanup);
  workspace.guard.dispose();
  workspace.guard.resume();

  const laterLoad = workspace.select(afterCleanup);
  afterCleanup.resolve('file-b');
  assert.equal(await laterLoad, 'applied');

  beforeCleanup.resolve('file-a');
  assert.equal(await earlyLoad, 'stale');

  assert.equal(workspace.state.selected, 'file-b');
  assert.equal(workspace.state.status, 'ready');
  assert.deepEqual(workspace.discarded, ['file-a']);
});

test('a disposed guard also rejects a later failure', async () => {
  const workspace = createWorkspace();
  const pending = defer<string>();

  const pendingLoad = workspace.select(pending);
  workspace.guard.dispose();

  pending.reject(new Error('late failure'));
  assert.equal(await pendingLoad, 'stale');
  assert.equal(workspace.state.error, null);
});
