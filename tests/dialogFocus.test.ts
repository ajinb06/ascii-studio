import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  getBackgroundElements,
  getFocusableElements,
  getInitialFocusTarget,
  getNextFocusTarget,
  isTabbableElement,
  restoreFocusToOpener,
} from '../src/a11y/dialogFocus.ts';

// ---------------------------------------------------------------------------
// A small DOM stand-in: the focus helpers only use element lists and a few
// attributes, so a plain class can model a dialog tree.
// ---------------------------------------------------------------------------

class FakeElement {
  tagName: string;
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  tabIndex: number;
  focusCount = 0;
  connected = true;
  inert = false;

  constructor(tagName: string, options: { tabIndex?: number } = {}) {
    this.tagName = tagName;
    this.tabIndex = options.tabIndex ?? 0;
  }

  append(...nodes: FakeElement[]): this {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
    return this;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'inert') this.inert = true;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === 'inert') this.inert = false;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  closest(selector: string): FakeElement | null {
    if (selector !== '[inert]') return null;
    let node: FakeElement | null = this;
    while (node) {
      if (node.inert) return node;
      node = node.parentElement;
    }
    return null;
  }

  contains(other: Element): boolean {
    let node: FakeElement | null = other as unknown as FakeElement;
    while (node) {
      if (node === this) return true;
      node = node.parentElement;
    }
    return false;
  }

  querySelectorAll(): FakeElement[] {
    const result: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        result.push(child);
        walk(child);
      }
    };
    walk(this);
    return result;
  }

  focus(): void {
    this.focusCount += 1;
  }

  get isConnected(): boolean {
    return this.connected;
  }
}

function asElement(element: FakeElement): HTMLElement {
  return element as unknown as HTMLElement;
}

function asElements(...elements: FakeElement[]): HTMLElement[] {
  return elements.map(asElement);
}

// ---------------------------------------------------------------------------
// Focus order
// ---------------------------------------------------------------------------

test('Tab wraps from the last focusable element to the first', () => {
  const first = new FakeElement('BUTTON');
  const last = new FakeElement('BUTTON');
  const elements = asElements(first, last);

  assert.equal(getNextFocusTarget(elements, asElement(last), false), asElement(first));
});

test('Shift+Tab wraps from the first focusable element to the last', () => {
  const first = new FakeElement('BUTTON');
  const last = new FakeElement('BUTTON');
  const elements = asElements(first, last);

  assert.equal(getNextFocusTarget(elements, asElement(first), true), asElement(last));
});

test('Tab and Shift+Tab step through the middle of the dialog in order', () => {
  const a = new FakeElement('BUTTON');
  const b = new FakeElement('BUTTON');
  const c = new FakeElement('BUTTON');
  const elements = asElements(a, b, c);

  assert.equal(getNextFocusTarget(elements, asElement(a), false), asElement(b));
  assert.equal(getNextFocusTarget(elements, asElement(b), false), asElement(c));
  assert.equal(getNextFocusTarget(elements, asElement(b), true), asElement(a));
  assert.equal(getNextFocusTarget(elements, asElement(c), true), asElement(b));
});

test('a single focusable element keeps focus on itself', () => {
  const only = new FakeElement('BUTTON');
  const elements = asElements(only);

  assert.equal(getNextFocusTarget(elements, asElement(only), false), asElement(only));
  assert.equal(getNextFocusTarget(elements, asElement(only), true), asElement(only));
});

test('focus outside the list enters at the matching end', () => {
  const a = new FakeElement('BUTTON');
  const b = new FakeElement('BUTTON');
  const elements = asElements(a, b);

  assert.equal(getNextFocusTarget(elements, null, false), asElement(a));
  assert.equal(getNextFocusTarget(elements, null, true), asElement(b));
  assert.equal(getNextFocusTarget([], null, false), null);
});

// ---------------------------------------------------------------------------
// Initial focus
// ---------------------------------------------------------------------------

test('the dialog panel is the initial focus when no control is preferred', () => {
  const panel = new FakeElement('DIV', { tabIndex: -1 });
  const button = new FakeElement('BUTTON');

  assert.equal(getInitialFocusTarget(asElement(panel), []), asElement(panel));
  assert.equal(
    getInitialFocusTarget(asElement(panel), asElements(button)),
    asElement(button),
  );
  assert.equal(
    getInitialFocusTarget(asElement(panel), asElements(button), asElement(panel)),
    asElement(panel),
  );
});

// ---------------------------------------------------------------------------
// Focusable elements
// ---------------------------------------------------------------------------

test('disabled, hidden and removed controls are not focusable', () => {
  const normal = new FakeElement('BUTTON');
  const disabled = new FakeElement('BUTTON');
  disabled.setAttribute('disabled', '');
  const hidden = new FakeElement('BUTTON');
  hidden.setAttribute('hidden', '');
  const ariaHidden = new FakeElement('BUTTON');
  ariaHidden.setAttribute('aria-hidden', 'true');
  const negativeTabIndex = new FakeElement('BUTTON', { tabIndex: -1 });

  const panel = new FakeElement('DIV', { tabIndex: -1 });
  panel.append(normal, disabled, hidden, ariaHidden, negativeTabIndex);
  const inInertArea = new FakeElement('BUTTON');
  const inertWrapper = new FakeElement('DIV');
  inertWrapper.setAttribute('inert', '');
  inertWrapper.append(inInertArea);

  assert.deepEqual(
    getFocusableElements(asElement(panel)).map((element) => element as unknown as FakeElement),
    [normal],
  );
  assert.equal(isTabbableElement(asElement(disabled)), false);
  assert.equal(isTabbableElement(asElement(hidden)), false);
  assert.equal(isTabbableElement(asElement(ariaHidden)), false);
  assert.equal(isTabbableElement(asElement(negativeTabIndex)), false);
  assert.equal(isTabbableElement(asElement(inInertArea)), false);
  assert.equal(isTabbableElement(asElement(normal)), true);
});

// ---------------------------------------------------------------------------
// Focus restoration
// ---------------------------------------------------------------------------

test('focus returns to a connected opener and is skipped when it is gone', () => {
  const opener = new FakeElement('BUTTON');
  assert.equal(restoreFocusToOpener(asElement(opener)), true);
  assert.equal(opener.focusCount, 1);

  const removed = new FakeElement('BUTTON');
  removed.connected = false;
  assert.equal(restoreFocusToOpener(asElement(removed)), false);
  assert.equal(removed.focusCount, 0);
  assert.equal(restoreFocusToOpener(null), false);
});

// ---------------------------------------------------------------------------
// Background isolation
// ---------------------------------------------------------------------------

function buildPage() {
  const header = new FakeElement('HEADER');
  const toolbar = new FakeElement('DIV');
  const content = new FakeElement('DIV');
  const script = new FakeElement('SCRIPT');

  const panel = new FakeElement('DIV', { tabIndex: -1 });
  const backdrop = new FakeElement('DIV');
  const dialogMount = new FakeElement('DIV');

  backdrop.append(panel);
  dialogMount.append(backdrop);

  const main = new FakeElement('MAIN');
  main.append(toolbar, dialogMount, content);

  const body = new FakeElement('BODY');
  body.append(header, main, script);

  return { body, header, toolbar, content, script, panel, backdrop, dialogMount, main };
}

test('the page around a dialog becomes inert, excluding scripts', () => {
  const page = buildPage();
  const background = getBackgroundElements([page.panel]);

  assert.deepEqual(
    new Set(background.map((element) => element as unknown as FakeElement)),
    new Set([page.toolbar, page.content, page.header]),
  );
  assert.equal(background.includes(page.dialogMount), false);
  assert.equal(background.includes(page.script), false);
});

test('two open dialogs never inert each other', () => {
  const panelA = new FakeElement('DIV', { tabIndex: -1 });
  const panelB = new FakeElement('DIV', { tabIndex: -1 });
  const dialogA = new FakeElement('DIV');
  const dialogB = new FakeElement('DIV');
  dialogA.append(panelA);
  dialogB.append(panelB);

  const header = new FakeElement('HEADER');
  const content = new FakeElement('DIV');
  const root = new FakeElement('DIV');
  root.append(dialogA, dialogB, content);
  const body = new FakeElement('BODY');
  body.append(header, root);

  const background = getBackgroundElements([panelA, panelB]);

  assert.deepEqual(
    new Set(background.map((element) => element as unknown as FakeElement)),
    new Set([header, content]),
  );
  assert.equal(background.includes(dialogA), false);
  assert.equal(background.includes(dialogB), false);
});
