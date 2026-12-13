import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const COMPONENTS_DIR = 'src/components';

function componentSource(name: string): string {
  return readFileSync(`${COMPONENTS_DIR}/${name}`, 'utf8');
}

function allComponentSources(): Array<{ name: string; source: string }> {
  return readdirSync(COMPONENTS_DIR)
    .filter((file) => file.endsWith('.tsx'))
    .map((name) => ({ name, source: componentSource(name) }));
}

test('hidden file inputs are not tab stops and are hidden from assistive tech', () => {
  for (const { name, source } of allComponentSources()) {
    const inputs = source.match(/<input[\s\S]*?\/>/g) ?? [];
    const fileInputs = inputs.filter((input) => input.includes('type="file"'));

    for (const input of fileInputs) {
      assert.match(input, /tabIndex=\{-1\}/, `${name}: file input is a tab stop`);
      assert.match(
        input,
        /aria-hidden="true"/,
        `${name}: file input is visible to assistive tech`,
      );
    }
  }
});

test('custom activation controls use the shared Enter and Space handler', () => {
  for (const name of ['LeftSidebar.tsx', 'GifStudioView.tsx']) {
    const source = componentSource(name);
    assert.match(source, /handleActivationKey/, `${name}: no keyboard handler`);
    assert.doesNotMatch(
      source,
      /event\.key === 'Enter' \|\| event\.key === ' '/,
      `${name}: duplicate ad-hoc key handling`,
    );
  }
});

test('toggle groups do not claim unsupported radio or listbox behaviour', () => {
  for (const { name, source } of allComponentSources()) {
    assert.doesNotMatch(source, /role="radio"/, `${name}: radio role without arrow keys`);
    assert.doesNotMatch(source, /aria-checked=/, `${name}: aria-checked without radio group`);
    assert.doesNotMatch(source, /role="listbox"/, `${name}: listbox role without arrow keys`);
    assert.doesNotMatch(source, /role="option"/, `${name}: option role without a listbox`);
  }
});

test('character ramp tokens are pressed-state buttons', () => {
  const source = componentSource('CharacterRampEditor.tsx');
  assert.match(source, /role="group" aria-label="Ramp characters"/);
  assert.match(source, /aria-pressed=\{idx === selectedIndex\}/);
  assert.match(source, /aria-label=\{`Character \$\{idx \+ 1\}/);
});

test('upload dropzones are buttons with an instruction and keyboard support', () => {
  for (const name of ['LeftSidebar.tsx', 'GifStudioView.tsx']) {
    const source = componentSource(name);
    assert.match(source, /role="button"/, `${name}: dropzone has no button role`);
    assert.match(source, /tabIndex=\{0\}/, `${name}: dropzone is not a tab stop`);
    assert.match(source, /aria-describedby=/, `${name}: dropzone has no hint`);
  }
});

test('every dialog uses the shared focus trap', () => {
  for (const name of [
    'GifExportDialog.tsx',
    'VideoExportDialog.tsx',
    'ArtworkPreviewDialog.tsx',
    'SaveArtworkDialog.tsx',
    'GalleryView.tsx',
  ]) {
    assert.match(componentSource(name), /useDialogFocus/, `${name}: no focus trap`);
  }
});

test('media sliders announce their value as text', () => {
  for (const name of ['GifPlayerControls.tsx', 'VideoPlayerControls.tsx']) {
    assert.match(componentSource(name), /aria-valuetext=/, `${name}: no aria-valuetext`);
  }
});
