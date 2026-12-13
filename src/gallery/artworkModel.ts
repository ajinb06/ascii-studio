import {
  AsciiOutput,
  ConversionSettings,
} from '../types/ascii';
import {
  GalleryArtwork,
  GalleryArtworkSummary,
  GalleryQuery,
  GallerySourceType,
} from '../types/gallery';

export const ARTWORK_NAME_MAX_LENGTH = 80;

/**
 * Trims, collapses whitespace and limits an artwork name.
 */
export function normalizeArtworkName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, ARTWORK_NAME_MAX_LENGTH);
}

function formatClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Builds a readable default name from the source file name.
 */
export function buildDefaultArtworkName(
  fileName: string,
  options?: { timeSeconds?: number },
): string {
  const base =
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'ASCII artwork';

  if (typeof options?.timeSeconds === 'number') {
    return `${base} · ${formatClock(options.timeSeconds)}`;
  }

  return base;
}

/**
 * Formats a saved artwork date for the gallery cards.
 */
export function formatArtworkDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Unknown date';
  return new Date(timestamp).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getSourceTypeLabel(sourceType: GallerySourceType): string {
  switch (sourceType) {
    case 'video-frame':
      return 'Video frame';
    case 'text':
      return 'Text';
    default:
      return 'Image';
  }
}

/**
 * Drops the large render data and settings from one saved artwork.
 */
export function buildArtworkSummary(artwork: GalleryArtwork): GalleryArtworkSummary {
  return {
    id: artwork.id,
    name: artwork.name,
    createdAt: artwork.createdAt,
    sourceType: artwork.sourceType,
    colorMode: artwork.settings.colorMode,
    columns: artwork.columns,
    rows: artwork.rows,
    thumbnailDataUrl: artwork.thumbnailDataUrl,
  };
}

/**
 * Applies the gallery search, source filter and sort order.
 */
export function filterAndSortArtworks<T extends GalleryArtworkSummary>(
  artworks: readonly T[],
  query: GalleryQuery,
): T[] {
  const search = query.search.trim().toLowerCase();

  return artworks
    .filter((artwork) => {
      if (query.source !== 'all' && artwork.sourceType !== query.source) {
        return false;
      }
      if (search && !artwork.name.toLowerCase().includes(search)) {
        return false;
      }
      return true;
    })
    .sort((a, b) =>
      query.sort === 'oldest' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt,
    );
}

/**
 * Rebuilds the render data for a saved artwork without touching workspace settings.
 */
export function asciiOutputFromArtwork(artwork: GalleryArtwork): AsciiOutput {
  const lines = artwork.asciiText.split('\n');
  const isRgb = artwork.settings.colorMode === 'rgb';
  const coloredLines = isRgb && artwork.colorSpans ? artwork.colorSpans : [];
  const pixelColors = coloredLines.map((row) =>
    row.flatMap((span) => Array.from(span.text, () => span.color)),
  );

  return {
    columns: artwork.columns,
    rows: artwork.rows,
    lines,
    plainText: artwork.asciiText,
    coloredLines,
    pixelColors,
    foregroundColor: artwork.foregroundColor,
    renderTimeMs: 0,
  };
}

/**
 * Small summary shown under a gallery card title.
 */
export function describeArtworkSettings(settings: ConversionSettings): string {
  return `${settings.outputWidth} cols · ${settings.charset.length} ch ramp · ${settings.letterSpacing.toFixed(2)} em spacing`;
}
