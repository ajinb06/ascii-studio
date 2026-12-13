import { useEffect, useRef, type RefObject } from 'react';
import {
  getBackgroundElements,
  getFocusableElements,
  getInitialFocusTarget,
  getNextFocusTarget,
  restoreFocusToOpener,
} from '../a11y/dialogFocus';

interface DialogFocusOptions {
  open: boolean;
  /** The dialog panel that holds the focus. */
  panelRef: RefObject<HTMLElement | null>;
  /** Optional control to focus first instead of the dialog panel. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Focus the first focusable element instead of the panel. */
  focusFirstElement?: boolean;
  /** Runs when Escape is pressed and escaping is allowed. */
  onEscape?: () => void;
  /** Set to false while an action must not be interrupted, e.g. an export. */
  escapeEnabled?: boolean;
  /** Focus the opener again after the dialog closes. Defaults to true. */
  restoreFocus?: boolean;
}

/** Open dialog panels, oldest first. The last one owns the keyboard. */
const openPanels: HTMLElement[] = [];

const inertedElements = new Map<
  Element,
  { inert: string | null; ariaHidden: string | null }
>();

let scrollLockCount = 0;
let savedBodyOverflow = '';

function restoreInertedElements(): void {
  for (const [element, previous] of inertedElements) {
    if (previous.inert === null) element.removeAttribute('inert');
    else element.setAttribute('inert', previous.inert);

    if (previous.ariaHidden === null) element.removeAttribute('aria-hidden');
    else element.setAttribute('aria-hidden', previous.ariaHidden);
  }
  inertedElements.clear();
}

/** Rebuilds the inert background for the dialog panels that are open now. */
function refreshBackgroundInert(): void {
  restoreInertedElements();

  for (const element of getBackgroundElements(openPanels)) {
    inertedElements.set(element, {
      inert: element.getAttribute('inert'),
      ariaHidden: element.getAttribute('aria-hidden'),
    });
    element.setAttribute('inert', '');
    element.setAttribute('aria-hidden', 'true');
  }
}

function lockPageScroll(): void {
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
}

function unlockPageScroll(): void {
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) document.body.style.overflow = savedBodyOverflow;
}

/**
 * Keeps keyboard focus inside one dialog while it is open:
 * initial focus, a Tab loop, an Escape hook, an inert background and
 * focus restoration to the opener.
 *
 * Every dialog owns its own scope, so closing one dialog never removes the
 * trap of another dialog that is still open.
 */
export function useDialogFocus({
  open,
  panelRef,
  initialFocusRef,
  onEscape,
  escapeEnabled = true,
  restoreFocus = true,
  focusFirstElement = false,
}: DialogFocusOptions): void {
  // Keep the latest callbacks without re-running the focus effect.
  const handlersRef = useRef({ onEscape, escapeEnabled });
  handlersRef.current = { onEscape, escapeEnabled };

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    openPanels.push(panel);
    refreshBackgroundInert();
    lockPageScroll();

    const initialTarget = getInitialFocusTarget(
      panel,
      focusFirstElement ? getFocusableElements(panel) : [],
      initialFocusRef?.current ?? null,
    );
    initialTarget.focus({ preventScroll: true });

    const ownsKeyboard = () => openPanels[openPanels.length - 1] === panel;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!ownsKeyboard()) return;

      if (event.key === 'Escape') {
        const { onEscape: escape, escapeEnabled: canEscape } = handlersRef.current;
        if (!canEscape || !escape) return;
        event.preventDefault();
        escape();
        return;
      }

      if (event.key !== 'Tab') return;

      const activeElement =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const target = getNextFocusTarget(
        getFocusableElements(panel),
        activeElement,
        event.shiftKey,
      );

      event.preventDefault();
      target?.focus({ preventScroll: true });
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);

      const index = openPanels.indexOf(panel);
      if (index !== -1) openPanels.splice(index, 1);

      refreshBackgroundInert();
      unlockPageScroll();

      if (restoreFocus) restoreFocusToOpener(opener);
    };
  }, [open, panelRef, initialFocusRef, restoreFocus, focusFirstElement]);
}
