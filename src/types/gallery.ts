import type { AsciiColorSpan, ColorMode, ConversionSettings } from './ascii';

export type GallerySourceType = 'image' | 'video-frame' | 'text';

/** The fields needed to draw and filter one gallery card. */
export interface GalleryArtworkSummary {
  id: string;
  name: string;
  /** Unix epoch milliseconds. */
  createdAt: number;
  sourceType: GallerySourceType;
  colorMode: ColorMode;
  columns: number;
  rows: number;
  /** Small PNG preview encoded as a data URL. */
  thumbnailDataUrl: string;
}

/** A saved ASCII artwork. Contains no original media files. */
export interface GalleryArtwork {
  id: string;
  name: string;
  /** Unix epoch milliseconds. */
  createdAt: number;
  sourceType: GallerySourceType;
  sourceFileName: string;
  columns: number;
  rows: number;
  asciiText: string;
  /** Per-run colours, stored only for Full RGB artworks. */
  colorSpans: AsciiColorSpan[][] | null;
  /** Resolved single foreground colour for non-RGB artworks. */
  foregroundColor: string | null;
  settings: ConversionSettings;
  /** Small PNG preview encoded as a data URL. */
  thumbnailDataUrl: string;
}

export type GalleryArtworkDraft = Omit<GalleryArtwork, 'id' | 'createdAt'>;

export type GallerySourceFilter = 'all' | 'image' | 'video-frame' | 'text';

export type GallerySortOrder = 'newest' | 'oldest';

export interface GalleryQuery {
  search: string;
  source: GallerySourceFilter;
  sort: GallerySortOrder;
}
