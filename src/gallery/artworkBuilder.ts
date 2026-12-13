import { renderAsciiToCanvas } from '../engine/exporters';
import { AsciiOutput, ConversionSettings } from '../types/ascii';
import {
  GalleryArtworkDraft,
  GallerySourceType,
} from '../types/gallery';
import { normalizeArtworkName } from './artworkModel';

export const THUMBNAIL_MAX_WIDTH = 480;

/**
 * Draws the rendered ASCII Canvas into a small PNG data URL for the gallery card.
 */
export function createThumbnailDataUrl(source: HTMLCanvasElement): string {
  const sourceWidth = Math.max(1, source.width);
  const sourceHeight = Math.max(1, source.height);
  const scale = Math.min(1, THUMBNAIL_MAX_WIDTH / sourceWidth);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Failed to create a thumbnail for the gallery.');
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL('image/png');
}

export interface BuildArtworkDraftInput {
  name: string;
  sourceType: GallerySourceType;
  sourceFileName: string;
  ascii: AsciiOutput;
  settings: ConversionSettings;
}

/**
 * Captures one rendered ASCII artwork for storage. Original media is never stored.
 */
export async function buildArtworkDraft(
  input: BuildArtworkDraftInput,
): Promise<GalleryArtworkDraft> {
  const settings: ConversionSettings = { ...input.settings };

  if (!input.ascii.plainText) {
    throw new Error('There is no ASCII output to save yet.');
  }

  const canvas = renderAsciiToCanvas(input.ascii, settings);
  const thumbnailDataUrl = createThumbnailDataUrl(canvas);

  return {
    name: normalizeArtworkName(input.name),
    sourceType: input.sourceType,
    sourceFileName: input.sourceFileName,
    columns: input.ascii.columns,
    rows: input.ascii.rows,
    asciiText: input.ascii.plainText,
    colorSpans: settings.colorMode === 'rgb' ? input.ascii.coloredLines : null,
    foregroundColor: input.ascii.foregroundColor,
    settings,
    thumbnailDataUrl,
  };
}
