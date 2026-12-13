import { useEffect, useState } from 'react';
import { CHARACTER_PRESETS } from '../constants/charsets';
import { validateCharset } from '../engine';
import { CharacterPresetId } from '../types/ascii';

interface CharacterRampEditorProps {
  presetId: CharacterPresetId;
  charset: string;
  previewColor: string;
  onSelectPreset: (presetId: Exclude<CharacterPresetId, 'custom'>) => void;
  onChangeCharset: (nextCharset: string) => void;
  onRestoreDefault: () => void;
}

export function CharacterRampEditor({
  presetId,
  charset,
  previewColor,
  onSelectPreset,
  onChangeCharset,
  onRestoreDefault,
}: CharacterRampEditorProps) {
  const chars = Array.from(charset);
  const validation = validateCharset(charset);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  useEffect(() => {
    if (chars.length === 0) {
      setSelectedIndex(0);
    } else if (selectedIndex >= chars.length) {
      setSelectedIndex(chars.length - 1);
    }
  }, [chars.length, selectedIndex]);

  const handleSelectChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const val = event.target.value;
    if (val !== 'custom') {
      onSelectPreset(val as Exclude<CharacterPresetId, 'custom'>);
    }
  };

  const moveSelected = (delta: -1 | 1) => {
    const target = selectedIndex + delta;
    if (target < 0 || target >= chars.length) return;
    const next = [...chars];
    const [moved] = next.splice(selectedIndex, 1);
    next.splice(target, 0, moved);
    setSelectedIndex(target);
    onChangeCharset(next.join(''));
  };

  const removeSelected = () => {
    if (chars.length === 0) return;
    const next = chars.filter((_, idx) => idx !== selectedIndex);
    setSelectedIndex(Math.max(0, selectedIndex - 1));
    onChangeCharset(next.join(''));
  };

  const reverseRamp = () => {
    if (chars.length < 2) return;
    const reversed = [...chars].reverse().join('');
    setSelectedIndex(chars.length - 1 - selectedIndex);
    onChangeCharset(reversed);
  };

  const displayRamp = chars.slice(0, 24);

  return (
    <section className="terminal-block" aria-label="Character ramp editor">
      <div className="block-header">
        <h2 className="block-title">Character Ramp</h2>
        <span className="block-code">Glyphs</span>
      </div>

      <div className="control-group">
        <div className="control-label-row">
          <label htmlFor="charset-select" className="control-label">
            Preset Profile
          </label>
          <span className="control-readout">{chars.length} ch</span>
        </div>

        <select
          id="charset-select"
          className="retro-select"
          value={presetId}
          onChange={handleSelectChange}
          title="Choose a built-in character ramp preset"
        >
          {CHARACTER_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
          {presetId === 'custom' && <option value="custom">Custom Ramp</option>}
        </select>

        <div className="control-label-row" style={{ marginTop: '4px' }}>
          <label htmlFor="custom-charset-input" className="control-label">
            Ramp String (Dark → Light)
          </label>
          <button
            type="button"
            className="mini-link-btn"
            onClick={onRestoreDefault}
            title="Restore default Standard CRT character ramp"
          >
            Restore default
          </button>
        </div>

        <input
          id="custom-charset-input"
          type="text"
          className={`retro-input ${!validation.valid ? 'is-invalid' : ''}`}
          value={charset}
          onChange={(e) => onChangeCharset(e.target.value)}
          spellCheck={false}
          placeholder="e.g.  .:-=+*#%@"
          aria-label="Custom ASCII character ramp"
          aria-invalid={!validation.valid}
        />

        <p className="field-hint">
          Left is darkest, right is brightest. Use the strip below to reorder or remove
          single characters.
        </p>

        {!validation.valid && validation.error && (
          <p className="field-error" role="alert">
            {validation.error} Using fallback ramp until resolved.
          </p>
        )}

        {/* Interactive character reordering & editing strip */}
        {chars.length > 0 && (
          <div className="ramp-editor-box">
            <div className="ramp-toolbar">
              <span className="field-hint">
                Selected #{selectedIndex + 1}:
              </span>
              <div className="ramp-tool-btns">
                <button
                  type="button"
                  className="mini-tool-btn"
                  disabled={selectedIndex <= 0}
                  onClick={() => moveSelected(-1)}
                  title="Move selected character left (darker)"
                  aria-label="Move selected character left"
                >
                  ←
                </button>
                <button
                  type="button"
                  className="mini-tool-btn"
                  disabled={selectedIndex >= chars.length - 1}
                  onClick={() => moveSelected(1)}
                  title="Move selected character right (brighter)"
                  aria-label="Move selected character right"
                >
                  →
                </button>
                <button
                  type="button"
                  className="mini-tool-btn is-danger"
                  disabled={chars.length <= 1}
                  onClick={removeSelected}
                  title="Remove selected character"
                  aria-label="Remove selected character"
                >
                  ✕
                </button>
                <button
                  type="button"
                  className="mini-tool-btn is-amber"
                  disabled={chars.length < 2}
                  onClick={reverseRamp}
                  title="Reverse ramp order (invert brightness mapping)"
                  aria-label="Reverse ramp order"
                >
                  ⇄ Reverse
                </button>
              </div>
            </div>

            <div className="ramp-tokens" role="group" aria-label="Ramp characters">
              {chars.map((ch, idx) => (
                <button
                  key={`${idx}-${ch}`}
                  type="button"
                  aria-pressed={idx === selectedIndex}
                  aria-label={`Character ${idx + 1}: ${ch === ' ' ? 'space' : ch}`}
                  className={`ramp-token ${idx === selectedIndex ? 'is-selected' : ''}`}
                  onClick={() => setSelectedIndex(idx)}
                  title={`Position ${idx + 1}: ${ch === ' ' ? 'SPACE' : ch}`}
                >
                  {ch === ' ' ? '␣' : ch}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Live tonal gradient preview */}
        <div className="ramp-preview-wrap" aria-label="Live character ramp tonal preview">
          <div className="control-label-row">
            <span className="field-hint">Tonal gradient (dark → light)</span>
            <span className="field-hint" style={{ fontFamily: 'var(--font-mono)' }}>
              {validation.valid ? 'Valid' : 'Fallback'}
            </span>
          </div>
          <div className="ramp-preview-strip">
            {(displayRamp.length >= 2 ? displayRamp : Array.from(' .:-=+*#%@')).map(
              (ch, idx, arr) => {
                const lumaPct = Math.round((idx / Math.max(1, arr.length - 1)) * 32);
                return (
                  <span
                    key={`${idx}-${ch}`}
                    className="ramp-preview-cell"
                    style={{
                      backgroundColor: `rgb(${lumaPct}, ${lumaPct + 4}, ${lumaPct})`,
                      color: previewColor,
                    }}
                    title={`Step ${idx + 1}/${arr.length}: "${ch}"`}
                  >
                    {ch === ' ' ? '\u00A0' : ch}
                  </span>
                );
              },
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
