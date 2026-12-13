import { useEffect, useMemo, useRef, useState } from 'react';
import { CHARACTER_PRESETS, COLOR_MODE_OPTIONS } from '../constants/charsets';
import { exportAsciiAsPng, exportAsciiAsTxt, resolveForegroundColor } from '../engine';
import {
  asciiOutputFromArtwork,
  formatArtworkDate,
  getSourceTypeLabel,
} from '../gallery/artworkModel';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { GalleryArtwork } from '../types/gallery';

interface ArtworkPreviewDialogProps {
  artwork: GalleryArtwork | null;
  onClose: () => void;
}

export function ArtworkPreviewDialog({ artwork, onClose }: ArtworkPreviewDialogProps) {
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const ascii = useMemo(
    () => (artwork ? asciiOutputFromArtwork(artwork) : null),
    [artwork],
  );

  useDialogFocus({ open: artwork !== null, panelRef, onEscape: onClose });

  useEffect(() => {
    if (!artwork) return;
    setExportNotice(null);
    setExportError(null);
    setIsExporting(false);
  }, [artwork]);

  if (!artwork || !ascii) return null;

  const settings = artwork.settings;
  const isRgb = settings.colorMode === 'rgb';
  const colorModeLabel =
    COLOR_MODE_OPTIONS.find((option) => option.id === settings.colorMode)?.label ??
    settings.colorMode;
  const presetLabel =
    CHARACTER_PRESETS.find((preset) => preset.id === settings.presetId)?.label ?? 'Custom ramp';
  const foreground =
    artwork.foregroundColor ??
    resolveForegroundColor(settings.colorMode, settings.monochromeColor) ??
    '#33ff66';

  const preStyle: React.CSSProperties = {
    fontSize: '9px',
    letterSpacing: `${settings.letterSpacing}em`,
    color: isRgb ? undefined : foreground,
    backgroundColor: settings.transparentBackground
      ? 'transparent'
      : settings.backgroundColor,
  };

  const handleExportPng = async () => {
    setExportError(null);
    setExportNotice(null);
    setIsExporting(true);
    try {
      const fileName = await exportAsciiAsPng(ascii, artwork.sourceFileName, settings);
      setExportNotice(`Exported ${fileName}`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'PNG export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportTxt = () => {
    setExportError(null);
    setExportNotice(null);
    try {
      const fileName = exportAsciiAsTxt(ascii, artwork.sourceFileName, settings);
      setExportNotice(`Exported ${fileName}`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'TXT export failed.');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        className="modal-panel is-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="artwork-preview-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-heading">
            <h2 id="artwork-preview-title" className="modal-title">
              {artwork.name}
            </h2>
            <p className="modal-subtitle">
              {getSourceTypeLabel(artwork.sourceType)} · {formatArtworkDate(artwork.createdAt)}
            </p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Close artwork preview"
          >
            ×
          </button>
        </div>

        <div className="artwork-preview-tags">
          <span className="format-chip">{colorModeLabel}</span>
          <span className="format-chip">
            {artwork.columns}×{artwork.rows}
          </span>
          <span className="format-chip">{presetLabel}</span>
        </div>

        <div
          className={`artwork-preview-viewport ${
            settings.transparentBackground ? 'is-transparent-grid' : ''
          }`}
          style={
            settings.transparentBackground
              ? undefined
              : { backgroundColor: settings.backgroundColor }
          }
        >
          {isRgb && ascii.coloredLines.length > 0 ? (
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

        <dl className="meta-list">
          <div className="meta-row">
            <dt className="meta-label">Source file</dt>
            <dd className="meta-value" title={artwork.sourceFileName}>
              {artwork.sourceFileName}
            </dd>
          </div>
          <div className="meta-row">
            <dt className="meta-label">Grid</dt>
            <dd className="meta-value">
              {artwork.columns} × {artwork.rows} chars
            </dd>
          </div>
          <div className="meta-row">
            <dt className="meta-label">Colour mode</dt>
            <dd className="meta-value">{colorModeLabel}</dd>
          </div>
          <div className="meta-row">
            <dt className="meta-label">Character ramp</dt>
            <dd className="meta-value">
              {presetLabel} · {Array.from(settings.charset).length} chars
            </dd>
          </div>
          <div className="meta-row">
            <dt className="meta-label">Saved</dt>
            <dd className="meta-value">{formatArtworkDate(artwork.createdAt)}</dd>
          </div>
        </dl>

        {exportNotice && (
          <p className="export-notice" role="status">
            {exportNotice}
          </p>
        )}
        {exportError && (
          <p className="field-error" role="alert">
            {exportError}
          </p>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="retro-btn is-primary"
            onClick={handleExportPng}
            disabled={isExporting}
          >
            {isExporting ? 'Rendering…' : 'Download PNG'}
          </button>
          <button type="button" className="retro-btn is-secondary" onClick={handleExportTxt}>
            Download TXT
          </button>
          <button type="button" className="retro-btn is-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        <p className="modal-footnote">
          This preview uses the saved settings. Your current studio settings are unchanged.
        </p>
      </div>
    </div>
  );
}
