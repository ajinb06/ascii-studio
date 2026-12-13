import { useMemo } from 'react';
import {
  BACKGROUND_SWATCHES,
  BRIGHTNESS_LIMITS,
  COLOR_MODE_OPTIONS,
  CONTRAST_LIMITS,
  LETTER_SPACING_LIMITS,
  MONOCHROME_SWATCHES,
  OUTPUT_WIDTH_LIMITS,
  PREVIEW_SCALE_LIMITS,
} from '../constants/charsets';
import { calculateOutputDimensions, resolveForegroundColor } from '../engine';
import {
  CharacterPresetId,
  ConversionSettings,
} from '../types/ascii';
import { CharacterRampEditor } from './CharacterRampEditor';

interface RightSettingsPanelProps {
  settings: ConversionSettings;
  sourceDimensions: { width: number; height: number } | null;
  onChangeCharsetPreset: (presetId: Exclude<CharacterPresetId, 'custom'>) => void;
  onChangeCustomCharset: (charset: string) => void;
  onRestoreDefaultRamp: () => void;
  onUpdateSetting: <K extends keyof ConversionSettings>(
    key: K,
    value: ConversionSettings[K],
  ) => void;
  onResetDefaults: () => void;
}

export function RightSettingsPanel({
  settings,
  sourceDimensions,
  onChangeCharsetPreset,
  onChangeCustomCharset,
  onRestoreDefaultRamp,
  onUpdateSetting,
  onResetDefaults,
}: RightSettingsPanelProps) {
  const { estimatedGrid, gridLimitError } = useMemo(() => {
    if (!sourceDimensions) {
      return { estimatedGrid: null, gridLimitError: null as string | null };
    }

    try {
      return {
        estimatedGrid: calculateOutputDimensions(
          sourceDimensions.width,
          sourceDimensions.height,
          settings.outputWidth,
        ),
        gridLimitError: null as string | null,
      };
    } catch (error) {
      return {
        estimatedGrid: null,
        gridLimitError:
          error instanceof Error ? error.message : 'This output grid is too large.',
      };
    }
  }, [sourceDimensions?.width, sourceDimensions?.height, settings.outputWidth]);

  const previewRampColor =
    resolveForegroundColor(settings.colorMode, settings.monochromeColor) ?? '#d8f5df';

  const activeColorMode = COLOR_MODE_OPTIONS.find(
    (option) => option.id === settings.colorMode,
  );

  return (
    <aside className="panel-column panel-right" aria-label="Output parameters">
      <CharacterRampEditor
        presetId={settings.presetId}
        charset={settings.charset}
        previewColor={previewRampColor}
        onSelectPreset={onChangeCharsetPreset}
        onChangeCharset={onChangeCustomCharset}
        onRestoreDefault={onRestoreDefaultRamp}
      />

      <section className="terminal-block" aria-label="Geometry, tone, and spacing controls">
        <div className="block-header">
          <h2 className="block-title">Geometry &amp; Tone</h2>
          <span className="block-code">Adjust</span>
        </div>

        <p className="field-hint" style={{ marginBottom: '12px' }}>
          Brightness and contrast are applied before the character ramp.
        </p>

        <div className="control-group" style={{ marginBottom: '13px' }}>
          <div className="control-label-row">
            <label htmlFor="output-width-range" className="control-label">
              Output Width
            </label>
            <span className="control-readout">{settings.outputWidth} cols</span>
          </div>
          <input
            id="output-width-range"
            type="range"
            className="retro-range"
            min={OUTPUT_WIDTH_LIMITS.min}
            max={OUTPUT_WIDTH_LIMITS.max}
            step={OUTPUT_WIDTH_LIMITS.step}
            value={settings.outputWidth}
            onChange={(e) => onUpdateSetting('outputWidth', Number(e.target.value))}
            title="Horizontal character resolution (height scales proportionally)"
          />
          <div className="range-bounds">
            <span>{OUTPUT_WIDTH_LIMITS.min} cols</span>
            <span title={gridLimitError ?? undefined}>
              {estimatedGrid
                ? `${estimatedGrid.columns}×${estimatedGrid.rows}`
                : gridLimitError
                  ? 'Above safe limit'
                  : 'Aspect locked'}
            </span>
            <span>{OUTPUT_WIDTH_LIMITS.max} cols</span>
          </div>
          <p className="field-hint">
            Higher width keeps more detail. Row count follows the source shape.
          </p>
        </div>

        <div className="control-group" style={{ marginBottom: '13px' }}>
          <div className="control-label-row">
            <label htmlFor="brightness-range" className="control-label">
              Brightness
            </label>
            <span className="control-readout">
              {settings.brightness > 0 ? `+${settings.brightness}` : settings.brightness}
            </span>
          </div>
          <input
            id="brightness-range"
            type="range"
            className="retro-range"
            min={BRIGHTNESS_LIMITS.min}
            max={BRIGHTNESS_LIMITS.max}
            step={BRIGHTNESS_LIMITS.step}
            value={settings.brightness}
            onChange={(e) => onUpdateSetting('brightness', Number(e.target.value))}
            title="Adjust luminance offset before mapping characters"
          />
          <div className="range-bounds">
            <span>{BRIGHTNESS_LIMITS.min}</span>
            <span>0</span>
            <span>+{BRIGHTNESS_LIMITS.max}</span>
          </div>
        </div>

        <div className="control-group" style={{ marginBottom: '13px' }}>
          <div className="control-label-row">
            <label htmlFor="contrast-range" className="control-label">
              Contrast
            </label>
            <span className="control-readout">
              {settings.contrast > 0 ? `+${settings.contrast}` : settings.contrast}
            </span>
          </div>
          <input
            id="contrast-range"
            type="range"
            className="retro-range"
            min={CONTRAST_LIMITS.min}
            max={CONTRAST_LIMITS.max}
            step={CONTRAST_LIMITS.step}
            value={settings.contrast}
            onChange={(e) => onUpdateSetting('contrast', Number(e.target.value))}
            title="Expand or compress tonal dynamic range"
          />
          <div className="range-bounds">
            <span>{CONTRAST_LIMITS.min}</span>
            <span>0</span>
            <span>+{CONTRAST_LIMITS.max}</span>
          </div>
        </div>

        <div className="control-group" style={{ marginBottom: '13px' }}>
          <div className="control-label-row">
            <label htmlFor="char-spacing-range" className="control-label">
              Character Spacing
            </label>
            <span className="control-readout">
              {settings.letterSpacing.toFixed(2)} em
            </span>
          </div>
          <input
            id="char-spacing-range"
            type="range"
            className="retro-range"
            min={LETTER_SPACING_LIMITS.min}
            max={LETTER_SPACING_LIMITS.max}
            step={LETTER_SPACING_LIMITS.step}
            value={settings.letterSpacing}
            onChange={(e) => onUpdateSetting('letterSpacing', Number(e.target.value))}
            title="Adjust horizontal glyph tracking in preview and PNG export"
          />
          <div className="range-bounds">
            <span>Tight</span>
            <span>0.00 em</span>
            <span>Wide</span>
          </div>
          <p className="field-hint">
            Adds space between characters. Applies to the preview and all exports.
          </p>
        </div>

        <div className="control-group">
          <div className="control-label-row">
            <label htmlFor="preview-scale-range" className="control-label">
              Preview Scale
            </label>
            <span className="control-readout">{settings.previewScale}%</span>
          </div>
          <input
            id="preview-scale-range"
            type="range"
            className="retro-range"
            min={PREVIEW_SCALE_LIMITS.min}
            max={PREVIEW_SCALE_LIMITS.max}
            step={PREVIEW_SCALE_LIMITS.step}
            value={settings.previewScale}
            onChange={(e) => onUpdateSetting('previewScale', Number(e.target.value))}
            title="Zoom CRT preview text size without changing output resolution"
          />
          <div className="range-bounds">
            <span>{PREVIEW_SCALE_LIMITS.min}%</span>
            <span>100%</span>
            <span>{PREVIEW_SCALE_LIMITS.max}%</span>
          </div>
          <p className="field-hint">
            Zooms the preview only. Export size does not change.
          </p>
        </div>
      </section>

      <section className="terminal-block" aria-label="Colour mode and background settings">
        <div className="block-header">
          <h2 className="block-title">Colour &amp; Backdrop</h2>
          <span className="block-code">Palette</span>
        </div>

        <div className="color-mode-grid" role="group" aria-label="Colour mode">
          {COLOR_MODE_OPTIONS.map((option) => {
            const active = settings.colorMode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                className={`segment-btn mode-${option.id} ${active ? 'is-active' : ''}`}
                onClick={() => onUpdateSetting('colorMode', option.id)}
                title={option.description}
              >
                <span
                  className="mode-swatch"
                  style={{
                    background:
                      option.id === 'rgb'
                        ? 'linear-gradient(135deg, #ff5555, #33ff66, #55aaff)'
                        : option.id === 'monochrome'
                          ? settings.monochromeColor
                          : option.fixedColor ?? '#33ff66',
                  }}
                  aria-hidden="true"
                />
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>

        {activeColorMode && (
          <p className="field-hint" style={{ marginTop: '8px' }}>
            {activeColorMode.description}.
          </p>
        )}

        {settings.colorMode === 'monochrome' && (
          <div className="subpanel-box" style={{ marginTop: '10px' }}>
            <div className="control-label-row">
              <label htmlFor="mono-fg-picker" className="control-label">
                Foreground Ink
              </label>
              <span className="control-readout">
                {settings.monochromeColor.toUpperCase()}
              </span>
            </div>
            <div className="color-picker-row">
              <input
                id="mono-fg-picker"
                type="color"
                className="retro-color-input"
                value={settings.monochromeColor}
                onChange={(e) => onUpdateSetting('monochromeColor', e.target.value)}
                title="Pick custom monochrome foreground colour"
              />
              <div className="swatch-row">
                {MONOCHROME_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch-btn ${
                      settings.monochromeColor.toLowerCase() === hex ? 'is-active' : ''
                    }`}
                    style={{ backgroundColor: hex }}
                    onClick={() => onUpdateSetting('monochromeColor', hex)}
                    title={`Use foreground ${hex.toUpperCase()}`}
                    aria-label={`Foreground colour ${hex}`}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="subpanel-box" style={{ marginTop: '10px' }}>
          <div className="control-label-row">
            <label htmlFor="bg-color-picker" className="control-label">
              Background
            </label>
            <span className="control-readout">
              {settings.transparentBackground
                ? 'ALPHA'
                : settings.backgroundColor.toUpperCase()}
            </span>
          </div>

          <div className="color-picker-row">
            <input
              id="bg-color-picker"
              type="color"
              className="retro-color-input"
              disabled={settings.transparentBackground}
              value={settings.backgroundColor}
              onChange={(e) => onUpdateSetting('backgroundColor', e.target.value)}
              title="Pick custom CRT / PNG background colour"
            />
            <div className="swatch-row">
              {BACKGROUND_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  disabled={settings.transparentBackground}
                  className={`swatch-btn ${
                    !settings.transparentBackground &&
                    settings.backgroundColor.toLowerCase() === hex
                      ? 'is-active'
                      : ''
                  }`}
                  style={{ backgroundColor: hex }}
                  onClick={() => onUpdateSetting('backgroundColor', hex)}
                  title={`Use background ${hex.toUpperCase()}`}
                  aria-label={`Background colour ${hex}`}
                />
              ))}
            </div>
          </div>

          <p className="field-hint">
            Used by the preview and PNG export. TXT export keeps characters only.
          </p>

          <label
            className="toggle-row"
            title="PNG export with a transparent background; the preview shows a checkerboard"
          >
            <span>Transparent background</span>
            <span className="toggle-switch">
              <input
                type="checkbox"
                checked={settings.transparentBackground}
                onChange={(e) => onUpdateSetting('transparentBackground', e.target.checked)}
              />
              <span className="toggle-track" aria-hidden="true" />
              <span className="toggle-thumb" aria-hidden="true" />
            </span>
          </label>
        </div>

      </section>

      <section className="terminal-block" aria-label="Reset workspace settings">
        <div className="block-header">
          <h2 className="block-title">Workspace</h2>
          <span className="block-code">Reset</span>
        </div>
        <p className="field-hint" style={{ marginBottom: '10px' }}>
          Restore the default ramp, tone, colour, background and spacing for both studios.
        </p>
        <button
          type="button"
          className="retro-btn is-secondary is-full"
          onClick={onResetDefaults}
          title="Restore all conversion, ramp, colour, and visual settings to defaults"
        >
          Reset All Settings
        </button>
      </section>
    </aside>
  );
}
