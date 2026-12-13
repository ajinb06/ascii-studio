export type TextFontFamily = 'mono' | 'sans' | 'serif';

export type TextAlignment = 'left' | 'center' | 'right';

/** Typography controls for the Text-to-ASCII studio. */
export interface TextTypographySettings {
  fontFamily: TextFontFamily;
  /** Source text size in virtual canvas pixels, before auto-fit. */
  fontSize: number;
  bold: boolean;
  italic: boolean;
  /** Extra space between source glyphs, in em units. */
  glyphSpacing: number;
  /** Line height multiplier for the source text. */
  lineSpacing: number;
  align: TextAlignment;
  /** ASCII grid width in characters. */
  outputWidth: number;
  /** ASCII grid height in characters. */
  outputHeight: number;
}
