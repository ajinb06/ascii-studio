import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BACKGROUND_SWATCHES,
  CHARACTER_PRESETS,
  COLOR_MODE_OPTIONS,
  MONOCHROME_SWATCHES,
} from '../constants/charsets';
import {
  buildExportFilename,
  exportAsciiAsPng,
  exportAsciiAsTxt,
  resolveForegroundColor,
} from '../engine';
import {
  TEXT_CHARACTER_LIMIT,
  TEXT_FONT_OPTIONS,
  TEXT_TYPOGRAPHY_LIMITS,
  TextFrameRenderer,
  buildTextSourceFileName,
} from '../engine/text/textRenderer';
import { buildArtworkDraft } from '../gallery/artworkBuilder';
import { buildDefaultArtworkName } from '../gallery/artworkModel';
import { saveArtwork } from '../storage/artworkStore';
import { AsciiOutput, ConversionSettings } from '../types/ascii';
import { TextAlignment, TextFontFamily, TextTypographySettings } from '../types/text';
import { CharacterRampEditor } from './CharacterRampEditor';
import { SaveArtworkDialog } from './SaveArtworkDialog';

interface TextStudioViewProps {
  settings: ConversionSettings;
  text: string;
  typography: TextTypographySettings;
  onTextChange: (text: string) => void;
  onTypographyChange: <K extends keyof TextTypographySettings>(
    key: K,
    value: TextTypographySettings[K],
  ) => void;
  onResetTypography: () => void;
  onUpdateSetting: <K extends keyof ConversionSettings>(
    key: K,
    value: ConversionSettings[K],
  ) => void;
}

type CopyState = 'idle' | 'copied' | 'failed';

const ALIGN_OPTIONS: Array<{ id: TextAlignment; label: string }> = [
  { id: 'left', label: 'Left' },
  { id: 'center', label: 'Center' },
  { id: 'right', label: 'Right' },
];

export function TextStudioView({
  settings,
  text,
  typography,
  onTextChange,
  onTypographyChange,
  onResetTypography,
  onUpdateSetting,
}: TextStudioViewProps) {
  const [previewScale, setPreviewScale] = useState(100);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const textRendererRef = useRef<TextFrameRenderer | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      textRendererRef.current?.dispose();
      textRendererRef.current = null;
    };
  }, []);

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3000);
  };

  const renderResult = useMemo(() => {
    if (!text.trim()) {
      return { ascii: null as AsciiOutput | null, error: null as string | null };
    }
    try {
      const renderer =
        textRendererRef.current ??
        (textRendererRef.current = new TextFrameRenderer());
      return { ascii: renderer.render(text, typography, settings), error: null };
    } catch (error) {
      return {
        ascii: null,
        error: error instanceof Error ? error.message : 'Could not render the text.',
      };
    }
  }, [text, typography, settings]);

  const ascii = renderResult.ascii;
  const sourceFileName = useMemo(() => buildTextSourceFileName(text), [text]);
  const lineCount = useMemo(
    () => (text.trim() ? text.replace(/\r\n?/g, '\n').split('\n').length : 0),
    [text],
  );

  const isRgb = settings.colorMode === 'rgb';
  const foreground =
    ascii?.foregroundColor ??
    resolveForegroundColor(settings.colorMode, settings.monochromeColor) ??
    '#33ff66';

  const fontSizePx = (10 * previewScale) / 100;
  const preStyle: React.CSSProperties = {
    fontSize: `${fontSizePx}px`,
    letterSpacing: `${settings.letterSpacing}em`,
    color: isRgb ? undefined : foreground,
    backgroundColor: settings.transparentBackground
      ? 'transparent'
      : settings.backgroundColor,
  };

  const handleCopy = async () => {
    if (!ascii) return;
    try {
      await navigator.clipboard.writeText(ascii.plainText);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 1600);
  };

  const handleExportPng = async () => {
    if (!ascii) return;
    setExportError(null);
    setIsExportingPng(true);
    try {
      const fileName = await exportAsciiAsPng(ascii, sourceFileName, settings);
      showNotice(`Exported ${fileName}`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'PNG export failed.');
    } finally {
      setIsExportingPng(false);
    }
  };

  const handleExportTxt = () => {
    if (!ascii) return;
    setExportError(null);
    try {
      const fileName = exportAsciiAsTxt(ascii, sourceFileName, settings);
      showNotice(`Exported ${fileName}`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'TXT export failed.');
    }
  };

  const openSaveDialog = () => {
    if (!ascii) return;
    setSaveName(buildDefaultArtworkName(sourceFileName));
    setSaveError(null);
    setIsSaveOpen(true);
  };

  const closeSaveDialog = () => {
    if (isSaving) return;
    setIsSaveOpen(false);
    setSaveError(null);
  };

  const handleSaveArtwork = async (name: string) => {
    if (!ascii || isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const draft = await buildArtworkDraft({
        name,
        sourceType: 'text',
        sourceFileName,
        ascii,
        settings,
      });
      const saved = await saveArtwork(draft);
      setIsSaveOpen(false);
      showNotice(`Saved "${saved.name}" to Gallery`);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Could not save the artwork.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const selectPreset = (presetId: Exclude<ConversionSettings['presetId'], 'custom'>) => {
    const preset = CHARACTER_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    onUpdateSetting('presetId', preset.id);
    onUpdateSetting('charset', preset.charset);
  };

  const changeCharset = (charset: string) => {
    const matched = CHARACTER_PRESETS.find((item) => item.charset === charset);
    onUpdateSetting('presetId', matched ? matched.id : 'custom');
    onUpdateSetting('charset', charset);
  };

  const restoreRamp = () => {
    onUpdateSetting('presetId', 'standard');
    onUpdateSetting('charset', CHARACTER_PRESETS[0].charset);
  };

  const previewColor = resolveForegroundColor(settings.colorMode, settings.monochromeColor) ?? '#d8f5df';
  const characterCount = Array.from(text).length;

  return (
    <main className="text-studio" aria-label="Text to ASCII studio">
      <aside
        className="panel-column panel-left text-studio-controls"
        aria-label="Text and typography controls"
      >
        <section className="terminal-block" aria-label="Text input">
          <div className="block-header">
            <h2 className="block-title">Text</h2>
            <span className="block-code">Input</span>
          </div>

          <label htmlFor="text-studio-input" className="control-label">
            Your text
          </label>
          <textarea
            id="text-studio-input"
            className="text-input-area"
            value={text}
            onChange={(event) => onTextChange(event.target.value)}
            maxLength={TEXT_CHARACTER_LIMIT}
            rows={6}
            spellCheck={false}
            placeholder={'Type a name, a word,\nor a few short lines…'}
            aria-describedby="text-studio-count"
          />
          <div className="control-label-row" style={{ marginTop: '6px' }}>
            <span className="field-hint" id="text-studio-count">
              {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {characterCount}/
              {TEXT_CHARACTER_LIMIT} characters
            </span>
            {text.length > 0 && (
              <button
                type="button"
                className="mini-link-btn"
                onClick={() => onTextChange('')}
              >
                Clear
              </button>
            )}
          </div>
        </section>

        <section className="terminal-block" aria-label="Typography controls">
          <div className="block-header">
            <h2 className="block-title">Typography</h2>
            <button
              type="button"
              className="mini-link-btn"
              onClick={onResetTypography}
              title="Restore default typography"
            >
              Reset
            </button>
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <div className="control-label-row">
              <label htmlFor="text-font-select" className="control-label">
                Font family
              </label>
            </div>
            <select
              id="text-font-select"
              className="retro-select"
              value={typography.fontFamily}
              onChange={(event) =>
                onTypographyChange('fontFamily', event.target.value as TextFontFamily)
              }
            >
              {TEXT_FONT_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <div className="control-label-row">
              <label htmlFor="text-font-size" className="control-label">
                Font size
              </label>
              <span className="control-readout">{typography.fontSize} px</span>
            </div>
            <input
              id="text-font-size"
              type="range"
              className="retro-range"
              min={TEXT_TYPOGRAPHY_LIMITS.fontSize.min}
              max={TEXT_TYPOGRAPHY_LIMITS.fontSize.max}
              step={TEXT_TYPOGRAPHY_LIMITS.fontSize.step}
              value={typography.fontSize}
              onChange={(event) => onTypographyChange('fontSize', Number(event.target.value))}
            />
            <p className="field-hint">Long text shrinks automatically to fit the grid.</p>
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <span className="control-label">Style</span>
            <div className="text-style-row">
              <button
                type="button"
                className="text-toggle-btn"
                aria-pressed={typography.bold}
                onClick={() => onTypographyChange('bold', !typography.bold)}
              >
                <strong>Bold</strong>
              </button>
              <button
                type="button"
                className="text-toggle-btn"
                aria-pressed={typography.italic}
                onClick={() => onTypographyChange('italic', !typography.italic)}
              >
                <em>Italic</em>
              </button>
            </div>
            <p className="field-hint">Bold and italic depend on the font the browser loads.</p>
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <span className="control-label">Alignment</span>
            <div className="text-align-group" role="group" aria-label="Text alignment">
              {ALIGN_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="text-toggle-btn"
                  aria-pressed={typography.align === option.id}
                  onClick={() => onTypographyChange('align', option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <div className="control-label-row">
              <label htmlFor="text-glyph-spacing" className="control-label">
                Letter spacing
              </label>
              <span className="control-readout">{typography.glyphSpacing.toFixed(2)} em</span>
            </div>
            <input
              id="text-glyph-spacing"
              type="range"
              className="retro-range"
              min={TEXT_TYPOGRAPHY_LIMITS.glyphSpacing.min}
              max={TEXT_TYPOGRAPHY_LIMITS.glyphSpacing.max}
              step={TEXT_TYPOGRAPHY_LIMITS.glyphSpacing.step}
              value={typography.glyphSpacing}
              onChange={(event) =>
                onTypographyChange('glyphSpacing', Number(event.target.value))
              }
            />
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <div className="control-label-row">
              <label htmlFor="text-line-spacing" className="control-label">
                Line spacing
              </label>
              <span className="control-readout">{typography.lineSpacing.toFixed(2)}×</span>
            </div>
            <input
              id="text-line-spacing"
              type="range"
              className="retro-range"
              min={TEXT_TYPOGRAPHY_LIMITS.lineSpacing.min}
              max={TEXT_TYPOGRAPHY_LIMITS.lineSpacing.max}
              step={TEXT_TYPOGRAPHY_LIMITS.lineSpacing.step}
              value={typography.lineSpacing}
              onChange={(event) =>
                onTypographyChange('lineSpacing', Number(event.target.value))
              }
            />
          </div>

          <div className="control-group" style={{ marginBottom: '12px' }}>
            <div className="control-label-row">
              <label htmlFor="text-output-width" className="control-label">
                Output columns
              </label>
              <span className="control-readout">{typography.outputWidth}</span>
            </div>
            <input
              id="text-output-width"
              type="range"
              className="retro-range"
              min={TEXT_TYPOGRAPHY_LIMITS.outputWidth.min}
              max={TEXT_TYPOGRAPHY_LIMITS.outputWidth.max}
              step={TEXT_TYPOGRAPHY_LIMITS.outputWidth.step}
              value={typography.outputWidth}
              onChange={(event) =>
                onTypographyChange('outputWidth', Number(event.target.value))
              }
            />
          </div>

          <div className="control-group">
            <div className="control-label-row">
              <label htmlFor="text-output-height" className="control-label">
                Output rows
              </label>
              <span className="control-readout">{typography.outputHeight}</span>
            </div>
            <input
              id="text-output-height"
              type="range"
              className="retro-range"
              min={TEXT_TYPOGRAPHY_LIMITS.outputHeight.min}
              max={TEXT_TYPOGRAPHY_LIMITS.outputHeight.max}
              step={TEXT_TYPOGRAPHY_LIMITS.outputHeight.step}
              value={typography.outputHeight}
              onChange={(event) =>
                onTypographyChange('outputHeight', Number(event.target.value))
              }
            />
          </div>
        </section>

        <CharacterRampEditor
          presetId={settings.presetId}
          charset={settings.charset}
          previewColor={previewColor}
          onSelectPreset={selectPreset}
          onChangeCharset={changeCharset}
          onRestoreDefault={restoreRamp}
        />

        <section className="terminal-block" aria-label="Colour and background settings">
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

          {settings.colorMode === 'monochrome' && (
            <div className="subpanel-box" style={{ marginTop: '10px' }}>
              <div className="control-label-row">
                <label htmlFor="text-mono-picker" className="control-label">
                  Foreground ink
                </label>
                <span className="control-readout">
                  {settings.monochromeColor.toUpperCase()}
                </span>
              </div>
              <div className="color-picker-row">
                <input
                  id="text-mono-picker"
                  type="color"
                  className="retro-color-input"
                  value={settings.monochromeColor}
                  onChange={(event) =>
                    onUpdateSetting('monochromeColor', event.target.value)
                  }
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
                      aria-label={`Foreground colour ${hex}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="subpanel-box" style={{ marginTop: '10px' }}>
            <div className="control-label-row">
              <label htmlFor="text-bg-picker" className="control-label">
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
                id="text-bg-picker"
                type="color"
                className="retro-color-input"
                disabled={settings.transparentBackground}
                value={settings.backgroundColor}
                onChange={(event) =>
                  onUpdateSetting('backgroundColor', event.target.value)
                }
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
                    aria-label={`Background colour ${hex}`}
                  />
                ))}
              </div>
            </div>
            <label className="toggle-row" title="PNG export with a transparent background">
              <span>Transparent background</span>
              <span className="toggle-switch">
                <input
                  type="checkbox"
                  checked={settings.transparentBackground}
                  onChange={(event) =>
                    onUpdateSetting('transparentBackground', event.target.checked)
                  }
                />
                <span className="toggle-track" aria-hidden="true" />
                <span className="toggle-thumb" aria-hidden="true" />
              </span>
            </label>
          </div>
        </section>

        <section className="terminal-block" aria-label="ASCII character spacing">
          <div className="block-header">
            <h2 className="block-title">ASCII Spacing</h2>
            <span className="block-code">Output</span>
          </div>
          <div className="control-group">
            <div className="control-label-row">
              <label htmlFor="text-char-spacing" className="control-label">
                Character spacing
              </label>
              <span className="control-readout">{settings.letterSpacing.toFixed(2)} em</span>
            </div>
            <input
              id="text-char-spacing"
              type="range"
              className="retro-range"
              min={-0.05}
              max={0.4}
              step={0.01}
              value={settings.letterSpacing}
              onChange={(event) =>
                onUpdateSetting('letterSpacing', Number(event.target.value))
              }
            />
            <p className="field-hint">
              Space between ASCII cells. Applies to the preview and exports.
            </p>
          </div>
        </section>

        <section className="terminal-block" aria-label="Export text artwork">
          <div className="block-header">
            <h2 className="block-title">Export</h2>
            <span className="block-code">PNG / TXT</span>
          </div>

          <div className="export-actions-stack">
            <button
              type="button"
              className="retro-btn is-primary is-full"
              disabled={!ascii || isExportingPng}
              onClick={handleExportPng}
            >
              {isExportingPng ? 'Rendering…' : 'Export PNG'}
            </button>
            <button
              type="button"
              className="retro-btn is-secondary is-full"
              disabled={!ascii}
              onClick={handleExportTxt}
            >
              Export TXT
            </button>
          </div>

          <button
            type="button"
            className="retro-btn is-amber is-full"
            style={{ marginTop: '8px' }}
            disabled={!ascii}
            onClick={openSaveDialog}
          >
            Save to Gallery
          </button>

          <p className="field-hint" style={{ marginTop: '8px', wordBreak: 'break-all' }}>
            Output: {buildExportFilename(sourceFileName, 'png', settings)}
          </p>

          {notice && (
            <p className="export-notice" role="status">
              {notice}
            </p>
          )}
          {exportError && (
            <p className="field-error" role="alert">
              {exportError}
            </p>
          )}
        </section>
      </aside>

      <section className="text-studio-preview" aria-label="Text ASCII preview">
        <div className="crt-frame">
          <div className="crt-topbar">
            <div className="crt-telemetry">
              <span className="telemetry-item">
                Lines: <strong>{lineCount}</strong>
              </span>
              <span className="telemetry-item">
                Grid:{' '}
                <strong>
                  {ascii
                    ? `${ascii.columns}×${ascii.rows} chars`
                    : `${typography.outputWidth}×${typography.outputHeight} chars`}
                </strong>
              </span>
              <span className="telemetry-item is-amber">
                Render: <strong>{ascii ? `${ascii.renderTimeMs} ms` : '—'}</strong>
              </span>
            </div>

            <div className="crt-actions">
              <div className="zoom-group" role="group" aria-label="Preview scale controls">
                <button
                  type="button"
                  className="zoom-btn"
                  onClick={() => setPreviewScale((value) => Math.max(60, value - 10))}
                  disabled={previewScale <= 60}
                  aria-label="Zoom out"
                >
                  -
                </button>
                <button
                  type="button"
                  className="zoom-btn is-active"
                  onClick={() => setPreviewScale(100)}
                  title="Reset preview scale to 100%"
                >
                  {previewScale}%
                </button>
                <button
                  type="button"
                  className="zoom-btn"
                  onClick={() => setPreviewScale((value) => Math.min(160, value + 10))}
                  disabled={previewScale >= 160}
                  aria-label="Zoom in"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                className="retro-btn is-secondary"
                onClick={handleCopy}
                disabled={!ascii}
              >
                {copyState === 'copied'
                  ? 'Copied'
                  : copyState === 'failed'
                    ? 'Copy failed'
                    : 'Copy Text'}
              </button>
            </div>
          </div>

          {renderResult.error && (
            <div className="error-banner" role="alert">
              <span>{renderResult.error}</span>
            </div>
          )}

          <div
            className={`crt-viewport ${ascii ? 'has-output' : ''} ${
              ascii && settings.transparentBackground ? 'is-transparent-grid' : ''
            }`}
            style={
              ascii && !settings.transparentBackground
                ? { backgroundColor: settings.backgroundColor }
                : undefined
            }
          >
            {!ascii ? (
              <div className="terminal-empty-state">
                <p className="empty-eyebrow">Text Studio</p>
                <h2 className="empty-title">
                  {text.trim() ? 'Nothing to show yet' : 'Type text to make ASCII art'}
                </h2>
                <p className="empty-desc">
                  {text.trim()
                    ? 'Try shorter lines or a larger output grid.'
                    : 'Each letter becomes a shape made of characters. Try a name, a word, or a few short lines.'}
                </p>
              </div>
            ) : isRgb && ascii.coloredLines.length > 0 ? (
              <pre className="ascii-canvas-pre is-rgb" style={preStyle}>
                {ascii.coloredLines.map((rowSpans, rowIdx) => (
                  <span key={rowIdx}>
                    {rowSpans.map((span, spanIdx) => (
                      <span key={spanIdx} style={{ color: span.color }}>
                        {span.text}
                      </span>
                    ))}
                    {rowIdx < ascii.coloredLines.length - 1 ? '\n' : null}
                  </span>
                ))}
              </pre>
            ) : (
              <pre className="ascii-canvas-pre" style={preStyle}>
                {ascii.plainText}
              </pre>
            )}
          </div>
        </div>
      </section>

      <SaveArtworkDialog
        open={isSaveOpen}
        defaultName={saveName}
        isSaving={isSaving}
        error={saveError}
        onCancel={closeSaveDialog}
        onSave={handleSaveArtwork}
      />
    </main>
  );
}
