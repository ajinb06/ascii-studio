import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------------------
// WCAG 2.2 relative luminance and contrast ratio
// ---------------------------------------------------------------------------

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

// ---------------------------------------------------------------------------
// Read the real tokens so the tests guard the shipped values
// ---------------------------------------------------------------------------

function readTokens(): Record<string, string> {
  const css = readFileSync('src/styles/tokens.css', 'utf8');
  const tokens: Record<string, string> = {};
  const pattern = /--([a-z-]+):\s*(#[0-9a-fA-F]{6});/g;
  let match = pattern.exec(css);
  while (match) {
    tokens[match[1]] = match[2].toLowerCase();
    match = pattern.exec(css);
  }
  return tokens;
}

const tokens = readTokens();
const surfaces = ['bg-main', 'bg-panel', 'bg-elevated'] as const;

function token(name: string): string {
  const value = tokens[name];
  assert.ok(value, `Missing token --${name}`);
  return value;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('normal text tokens reach 4.5:1 on every surface', () => {
  for (const text of ['text-primary', 'text-secondary', 'text-muted']) {
    for (const surface of surfaces) {
      const ratio = contrastRatio(token(text), token(surface));
      assert.ok(
        ratio >= 4.5,
        `--${text} on --${surface} is ${ratio.toFixed(2)}:1, needs 4.5:1`,
      );
    }
  }
});

test('accent text tokens reach 4.5:1 on every surface', () => {
  for (const text of ['accent-green', 'accent-amber', 'danger']) {
    for (const surface of surfaces) {
      const ratio = contrastRatio(token(text), token(surface));
      assert.ok(
        ratio >= 4.5,
        `--${text} on --${surface} is ${ratio.toFixed(2)}:1, needs 4.5:1`,
      );
    }
  }
});

test('primary button label stays readable on its fill', () => {
  const ratio = contrastRatio(token('bg-main'), token('accent-green'));
  assert.ok(ratio >= 4.5, `primary button label is ${ratio.toFixed(2)}:1`);
});

test('control boundaries reach 3:1 against panel surfaces', () => {
  for (const surface of surfaces) {
    const ratio = contrastRatio(token('border-control'), token(surface));
    assert.ok(
      ratio >= 3,
      `--border-control on --${surface} is ${ratio.toFixed(2)}:1, needs 3:1`,
    );
  }
});

test('focus ring reaches 3:1 against every surface', () => {
  for (const surface of surfaces) {
    const ratio = contrastRatio(token('accent-green'), token(surface));
    assert.ok(ratio >= 3, `focus ring on --${surface} is ${ratio.toFixed(2)}:1`);
  }
});

test('no base control rule removes the focus outline', () => {
  const css = readFileSync('src/styles/global.css', 'utf8');
  assert.doesNotMatch(css, /outline:\s*none/, 'a control hides the focus outline');
});
