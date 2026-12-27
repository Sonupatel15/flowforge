import type { KeyboardEvent } from 'react';

/** Keyboard and screen-reader helpers shared by the toolbars. */

const COLOR_NAMES: Record<string, string> = {
  '#6366f1': 'Indigo',
  '#0ea5e9': 'Sky blue',
  '#10b981': 'Emerald green',
  '#f59e0b': 'Amber',
  '#ef4444': 'Red',
  '#a855f7': 'Purple',
  '#64748b': 'Slate grey',
};

/** A spoken name for a swatch colour, falling back to the hex code. */
export function colorName(hex: string): string {
  return COLOR_NAMES[hex.toLowerCase()] ?? hex;
}

const FOCUSABLE =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Index reached by an arrow / Home / End key, wrapping around; null for other keys. */
export function nextIndexForKey(
  key: string,
  current: number,
  count: number,
  orientation: 'horizontal' | 'both',
): number | null {
  if (count === 0) {
    return null;
  }
  const forward = key === 'ArrowRight' || (orientation === 'both' && key === 'ArrowDown');
  const backward = key === 'ArrowLeft' || (orientation === 'both' && key === 'ArrowUp');
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  if (forward) {
    return (current + 1) % count;
  }
  if (backward) {
    return (current - 1 + count) % count;
  }
  return null;
}

/**
 * Left / Right (and Home / End) move focus between the controls of a `role="toolbar"`, as the
 * WAI-ARIA toolbar pattern expects. Selects and text fields keep their own arrow keys.
 */
export function handleToolbarKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const target = event.target as HTMLElement;
  if (target.closest('select, input, textarea')) {
    return;
  }
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const next = nextIndexForKey(event.key, items.indexOf(target), items.length, 'horizontal');
  if (next === null) {
    return;
  }
  event.preventDefault();
  items[next].focus();
}

/** Arrow keys move between and select the options of a `role="radiogroup"` made of buttons. */
export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const current = radios.indexOf(event.target as HTMLElement);
  if (current < 0) {
    return;
  }
  const next = nextIndexForKey(event.key, current, radios.length, 'both');
  if (next === null) {
    return;
  }
  event.preventDefault();
  radios[next].focus();
  radios[next].click();
}
