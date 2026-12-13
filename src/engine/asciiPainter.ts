import { AsciiOutput, ColorMode } from '../types/ascii';

/**
 * Paints an ASCII frame into an existing <pre> element.
 * Used by the GIF animation player to avoid a React render per frame.
 */
export function paintAsciiFrame(
  preElement: HTMLPreElement,
  ascii: AsciiOutput,
  colorMode: ColorMode,
): void {
  if (colorMode !== 'rgb' || ascii.coloredLines.length === 0) {
    // Fall back to plain text while an RGB frame is still being prepared.
    preElement.textContent = ascii.plainText;
    return;
  }

  const fragment = document.createDocumentFragment();
  const totalRows = ascii.coloredLines.length;

  for (let rowIdx = 0; rowIdx < totalRows; rowIdx += 1) {
    const rowSpans = ascii.coloredLines[rowIdx];
    for (let spanIdx = 0; spanIdx < rowSpans.length; spanIdx += 1) {
      const spanData = rowSpans[spanIdx];
      const span = document.createElement('span');
      span.style.color = spanData.color;
      span.textContent = spanData.text;
      fragment.appendChild(span);
    }
    if (rowIdx < totalRows - 1) {
      fragment.appendChild(document.createTextNode('\n'));
    }
  }

  preElement.replaceChildren(fragment);
}
