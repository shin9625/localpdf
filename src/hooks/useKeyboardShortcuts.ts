import { useEffect, useRef } from 'react';
import type { KeyboardShortcut } from '../types/pdf';

const EDITABLE_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) {
    return false;
  }

  if (EDITABLE_TAG_NAMES.has(target.tagName)) {
    return true;
  }

  if (target.isContentEditable) {
    return true;
  }

  const contentEditableAttr = target.getAttribute('contenteditable');
  if (contentEditableAttr === '' || contentEditableAttr === 'true') {
    return true;
  }

  return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
}

function matchesKey(eventKey: string, shortcutKey: string): boolean {
  if (shortcutKey.length === 1 && eventKey.length === 1) {
    return eventKey.toLowerCase() === shortcutKey.toLowerCase();
  }
  return eventKey.toLowerCase() === shortcutKey.toLowerCase();
}

function matchesModifiers(
  event: KeyboardEvent,
  shortcut: KeyboardShortcut,
): boolean {
  if (Boolean(shortcut.ctrl) !== event.ctrlKey) {
    return false;
  }
  if (Boolean(shortcut.meta) !== event.metaKey) {
    return false;
  }
  if (Boolean(shortcut.alt) !== event.altKey) {
    return false;
  }

  if (shortcut.shift !== undefined) {
    return shortcut.shift === event.shiftKey;
  }

  // When shift is not explicitly specified, require shiftKey=false for letters,
  // digits, and named keys, while allowing shifted punctuation like '?' or '!'.
  const isAlphanumericOrNamed =
    shortcut.key.length > 1 || /^[a-z0-9]$/i.test(shortcut.key);
  if (isAlphanumericOrNamed && event.shiftKey) {
    return false;
  }

  return true;
}

/**
 * Registers global keyboard shortcuts with accessibility guards:
 * - Ignores events originating from form inputs, textareas, selects, or contentEditable regions
 * - Ignores IME composition events (essential for Japanese/CJK input)
 * - Prevents default browser behavior when a shortcut matches
 */
export function useKeyboardShortcuts(shortcuts: KeyboardShortcut[]): void {
  const shortcutsRef = useRef<KeyboardShortcut[]>(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.key === 'Process') {
        return;
      }

      if (isEditableElement(event.target)) {
        return;
      }

      for (const shortcut of shortcutsRef.current) {
        if (shortcut.enabled === false) {
          continue;
        }

        if (
          matchesKey(event.key, shortcut.key) &&
          matchesModifiers(event, shortcut)
        ) {
          event.preventDefault();
          shortcut.handler(event);
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
