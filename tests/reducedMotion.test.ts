import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/styles/global.css', 'utf8');

const marker = '@media (prefers-reduced-motion: reduce)';
const markerIndex = css.indexOf(marker);
const reducedBlock = markerIndex === -1 ? '' : css.slice(markerIndex);
const normalBlock = markerIndex === -1 ? css : css.slice(0, markerIndex);

test('a central reduced-motion media query exists', () => {
  assert.ok(markerIndex !== -1, 'missing prefers-reduced-motion media query');
});

test('the reduced-motion block shortens every animation and transition', () => {
  assert.match(reducedBlock, /animation-duration:\s*0\.01ms\s*!important/);
  assert.match(reducedBlock, /animation-iteration-count:\s*1\s*!important/);
  assert.match(reducedBlock, /transition-duration:\s*0\.01ms\s*!important/);
});

test('the reduced-motion block turns off the spinner and status pulse', () => {
  assert.match(reducedBlock, /\.loading-spinner[\s\S]*animation:\s*none\s*!important/);
  assert.match(
    reducedBlock,
    /\.status-badge\.is-loading \.status-led[\s\S]*animation:\s*none\s*!important/,
  );
});

test('the reduced-motion block removes press and hover movement', () => {
  assert.match(reducedBlock, /\.retro-btn:active:not\(:disabled\)[\s\S]*transform:\s*none\s*!important/);
  assert.match(
    reducedBlock,
    /\.retro-range::-webkit-slider-thumb:hover[\s\S]*transform:\s*none\s*!important/,
  );
  assert.match(reducedBlock, /\.swatch-btn:hover:not\(:disabled\)[\s\S]*transform:\s*none\s*!important/);
});

test('the reduced-motion block never disables smooth scrolling only', () => {
  assert.match(reducedBlock, /scroll-behavior:\s*auto\s*!important/);
});

test('the normal motion styles are unchanged', () => {
  assert.match(normalBlock, /@keyframes spin-ring/);
  assert.match(normalBlock, /@keyframes pulse-led/);
  assert.match(normalBlock, /animation:\s*spin-ring 0\.85s linear infinite/);
  assert.match(normalBlock, /animation:\s*pulse-led 1\.1s ease-in-out infinite/);
  assert.ok(
    !normalBlock.includes(marker),
    'the media query must come after the normal animation rules',
  );
});
