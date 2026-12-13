/**
 * Runs the TypeScript test files with Node's built-in test runner.
 * esbuild (already installed with Vite) bundles the sources so the tests can
 * import the project's extensionless TypeScript modules.
 */
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TESTS_DIR = 'tests';
const outDir = await mkdtemp(join(tmpdir(), 'ascii-studio-tests-'));

try {
  const entries = (await readdir(TESTS_DIR)).filter((file) => file.endsWith('.test.ts'));
  if (entries.length === 0) {
    throw new Error(`No *.test.ts files found in ${TESTS_DIR}.`);
  }

  for (const entry of entries) {
    await build({
      entryPoints: [join(TESTS_DIR, entry)],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      outfile: join(outDir, entry.replace(/\.ts$/, '.mjs')),
      sourcemap: 'inline',
      logLevel: 'warning',
    });
  }

  const result = spawnSync(process.execPath, ['--test', outDir], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(outDir, { recursive: true, force: true });
}
