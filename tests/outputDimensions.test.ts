import { test } from 'node:test';
import assert from 'node:assert/strict';

import { OUTPUT_GRID_LIMITS } from '../src/constants/charsets.ts';
import { calculateOutputDimensions } from '../src/engine/pixelExtractor.ts';

test('keeps normal landscape and portrait grids unchanged', () => {
  assert.deepEqual(calculateOutputDimensions(1920, 1080, 96), {
    columns: 96,
    rows: 27,
  });
  assert.deepEqual(calculateOutputDimensions(1080, 1920, 96), {
    columns: 96,
    rows: 85,
  });
  assert.deepEqual(calculateOutputDimensions(1200, 1200, 180), {
    columns: 180,
    rows: 90,
  });
});

test('accepts grids exactly at each safe limit', () => {
  assert.deepEqual(calculateOutputDimensions(100, 4800, 100), {
    columns: 100,
    rows: OUTPUT_GRID_LIMITS.maxRows,
  });
  assert.deepEqual(calculateOutputDimensions(90, 2000, 180), {
    columns: 180,
    rows: 2000,
  });
  assert.equal(180 * 2000, OUTPUT_GRID_LIMITS.maxPixels);
});

test('rejects a grid above the maximum row count', () => {
  assert.throws(
    () => calculateOutputDimensions(100, 20_000, 180),
    /too tall/i,
  );
  assert.throws(
    () => calculateOutputDimensions(100, 4801, 100),
    new RegExp(`safe limit is ${OUTPUT_GRID_LIMITS.maxRows} rows`, 'i'),
  );
});

test('rejects a grid above the total output pixel limit', () => {
  assert.throws(
    () => calculateOutputDimensions(90, 2001, 180),
    new RegExp(`safe limit is ${OUTPUT_GRID_LIMITS.maxPixels} cells`, 'i'),
  );
});

test('rejects invalid source dimensions before creating a grid', () => {
  assert.throws(
    () => calculateOutputDimensions(0, 100, 96),
    /source dimensions are invalid/i,
  );
  assert.throws(
    () => calculateOutputDimensions(100, Number.NaN, 96),
    /source dimensions are invalid/i,
  );
});
