/**
 * Shared keyboard focus rules for application dialogs.
 *
 * The helpers take element lists and plain elements, so they can be tested
 * without a browser DOM. The React binding lives in `useDialogFocus`.
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'iframe',
  'summary',
  '[contenteditable="true"]',
  '[tabindex]',
].join(',');

/** Elements that never need to become inert behind a dialog. */
const NON_CONTENT_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TEMPLATE',
  'HEAD',
]);

/** True when an element can take keyboard focus inside the dialog. */
export function isTabbableElement(element: HTMLElement): boolean {
  if (element.hasAttribute('disabled')) return false;
  if (element.hasAttribute('hidden')) return false;
  if (element.getAttribute('aria-hidden') === 'true') return false;
  if (element.tabIndex < 0) return false;
  if (typeof element.closest === 'function' && element.closest('[inert]')) {
    return false;
  }
  return true;
}

/** All focusable elements inside a dialog, in document order. */
export function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isTabbableElement,
  );
}

/** Where focus goes when the dialog opens: the preferred control, the first control, then the panel. */
export function getInitialFocusTarget(
  panel: HTMLElement,
  elements: readonly HTMLElement[],
  preferred: HTMLElement | null = null,
): HTMLElement {
  return preferred ?? elements[0] ?? panel;
}

/**
 * The element that must receive focus for the next Tab or Shift+Tab press.
 * The list wraps, so focus can never leave the dialog.
 */
export function getNextFocusTarget(
  elements: readonly HTMLElement[],
  activeElement: HTMLElement | null,
  backward: boolean,
): HTMLElement | null {
  if (elements.length === 0) return null;

  const current = activeElement ? elements.indexOf(activeElement) : -1;
  if (current === -1) return backward ? elements[elements.length - 1] : elements[0];

  const offset = backward ? -1 : 1;
  const next = (current + offset + elements.length) % elements.length;
  return elements[next];
}

/** Returns focus to the control that opened the dialog, when it still exists. */
export function restoreFocusToOpener(opener: HTMLElement | null): boolean {
  if (!opener || !opener.isConnected || typeof opener.focus !== 'function') return false;
  opener.focus({ preventScroll: true });
  return true;
}

/** True when an element can be made inert while a dialog covers the page. */
export function isBackgroundElementCandidate(element: Element): boolean {
  return !NON_CONTENT_TAGS.has(element.tagName.toUpperCase());
}

/**
 * Every element that must become inert while the given dialogs are open.
 *
 * It walks up from each dialog panel and collects the siblings on the way, so
 * the page behind the dialog cannot take focus or be read by assistive
 * technology. Elements that contain another open dialog are kept active.
 */
export function getBackgroundElements(panels: readonly Element[]): Element[] {
  const result: Element[] = [];
  const seen = new Set<Element>();

  for (const panel of panels) {
    let node: Element | null = panel;

    while (node && node.parentElement) {
      const parent: Element = node.parentElement;

      for (const sibling of Array.from(parent.children)) {
        if (sibling === node) continue;
        if (seen.has(sibling)) continue;
        if (!isBackgroundElementCandidate(sibling)) continue;
        if (panels.some((openPanel) => sibling.contains(openPanel))) continue;
        seen.add(sibling);
        result.push(sibling);
      }

      node = parent;
    }
  }

  return result;
}
