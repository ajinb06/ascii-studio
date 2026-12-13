import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  handleActivationKey,
  isActivationKey,
} from '../src/a11y/keyboard.ts';

function makeEvent(key: string) {
  const calls = { prevented: 0 };
  return {
    calls,
    event: {
      key,
      preventDefault: () => {
        calls.prevented += 1;
      },
    },
  };
}

test('Enter and Space count as activation keys', () => {
  assert.equal(isActivationKey('Enter'), true);
  assert.equal(isActivationKey(' '), true);
  assert.equal(isActivationKey('Spacebar'), true);
  assert.equal(isActivationKey('Escape'), false);
  assert.equal(isActivationKey('a'), false);
});

test('Enter runs the action and stops the default behaviour', () => {
  const { calls, event } = makeEvent('Enter');
  let activations = 0;

  const handled = handleActivationKey(event, () => {
    activations += 1;
  });

  assert.equal(handled, true);
  assert.equal(activations, 1);
  assert.equal(calls.prevented, 1);
});

test('Space runs the action and stops page scrolling', () => {
  const { calls, event } = makeEvent(' ');
  let activations = 0;

  const handled = handleActivationKey(event, () => {
    activations += 1;
  });

  assert.equal(handled, true);
  assert.equal(activations, 1);
  assert.equal(calls.prevented, 1, 'Space must not scroll the page');
});

test('other keys do nothing', () => {
  for (const key of ['Escape', 'Tab', 'a', 'ArrowDown']) {
    const { calls, event } = makeEvent(key);
    let activations = 0;

    const handled = handleActivationKey(event, () => {
      activations += 1;
    });

    assert.equal(handled, false, `${key} must not activate`);
    assert.equal(activations, 0);
    assert.equal(calls.prevented, 0);
  }
});
