import { createElement } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { translations } from '../../i18n/translations';
import {
  I18nProvider,
  LOCALE_STORAGE_KEY,
  translate,
  useI18n,
} from '../../i18n/useI18n';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import {
  createOutputFilename,
  downloadBlob,
  downloadBytes,
  downloadText,
  sanitizeFilename,
} from '../download';
import { formatFileSize, formatPercentSaved } from '../fileSize';
import type { KeyboardShortcut } from '../../types/pdf';

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{(\w+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe('i18n translations', () => {
  it('has exact key parity between ja and en', () => {
    const jaKeys = Object.keys(translations.ja).sort();
    const enKeys = Object.keys(translations.en).sort();

    expect(jaKeys.length).toBeGreaterThan(100);
    expect(enKeys).toEqual(jaKeys);
  });

  it('has non-empty values for every translation key in both locales', () => {
    for (const locale of ['ja', 'en'] as const) {
      for (const [key, value] of Object.entries(translations[locale])) {
        expect(
          value.trim().length,
          `${locale}.${key} should not be empty`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('has matching interpolation placeholders between ja and en', () => {
    for (const key of Object.keys(translations.ja)) {
      const jaPlaceholders = extractPlaceholders(translations.ja[key]);
      const enPlaceholders = extractPlaceholders(translations.en[key]);
      expect(
        enPlaceholders,
        `Placeholder mismatch for key "${key}"`,
      ).toEqual(jaPlaceholders);
    }
  });

  it('covers all 8 tools and global UI namespaces', () => {
    const requiredPrefixes = [
      'app.',
      'nav.',
      'common.',
      'dropzone.',
      'merge.',
      'split.',
      'organize.',
      'watermark.',
      'pageNumbers.',
      'metadata.',
      'convert.',
      'extractText.',
      'errors.',
      'shortcuts.',
    ];
    const keys = Object.keys(translations.ja);
    for (const prefix of requiredPrefixes) {
      expect(
        keys.some((k) => k.startsWith(prefix)),
        `Expected keys with prefix "${prefix}"`,
      ).toBe(true);
    }
  });
});

describe('I18nProvider & useI18n', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  function TestConsumer() {
    const { locale, toggleLocale, setLocale, t } = useI18n();
    return createElement(
      'div',
      null,
      createElement('span', { 'data-testid': 'locale' }, locale),
      createElement('span', { 'data-testid': 'badge' }, t('app.privacyShort')),
      createElement(
        'span',
        { 'data-testid': 'pages' },
        t('common.pages', { count: 4 }),
      ),
      createElement('span', { 'data-testid': 'missing' }, t('nonexistent.key')),
      createElement('button', { type: 'button', onClick: toggleLocale }, 'toggle'),
      createElement(
        'button',
        { type: 'button', onClick: () => setLocale('en') },
        'set-en',
      ),
    );
  }

  it('defaults to ja, interpolates parameters, and falls back gracefully', () => {
    render(createElement(I18nProvider, null, createElement(TestConsumer)));

    expect(screen.getByTestId('locale').textContent).toBe('ja');
    expect(screen.getByTestId('badge').textContent).toBe('100% ローカル処理');
    expect(screen.getByTestId('pages').textContent).toBe('4 ページ');
    expect(screen.getByTestId('missing').textContent).toBe('nonexistent.key');
    expect(document.documentElement.lang).toBe('ja');
  });

  it('toggles locale and persists to localStorage', () => {
    render(createElement(I18nProvider, null, createElement(TestConsumer)));

    fireEvent.click(screen.getByText('toggle'));
    expect(screen.getByTestId('locale').textContent).toBe('en');
    expect(screen.getByTestId('badge').textContent).toBe('100% Local');
    expect(screen.getByTestId('pages').textContent).toBe('4 pages');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('restores saved locale from localStorage on mount', () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en');
    render(createElement(I18nProvider, null, createElement(TestConsumer)));

    expect(screen.getByTestId('locale').textContent).toBe('en');
  });

  it('translate helper keeps unknown placeholders intact', () => {
    expect(translate('en', 'common.progress', { current: 2 })).toBe(
      'Processing page 2 of {total}...',
    );
  });
});

describe('useKeyboardShortcuts', () => {
  function ShortcutHarness({ shortcuts }: { shortcuts: KeyboardShortcut[] }) {
    useKeyboardShortcuts(shortcuts);
    return createElement(
      'div',
      null,
      createElement('input', { 'data-testid': 'text-input', type: 'text' }),
      createElement('textarea', { 'data-testid': 'textarea' }),
      createElement('div', {
        'data-testid': 'editable',
        contentEditable: true,
        suppressContentEditableWarning: true,
      }),
      createElement('button', { 'data-testid': 'button', type: 'button' }, 'btn'),
    );
  }

  it('fires matching shortcut and ignores inputs, textareas, and contentEditable', () => {
    const handler = vi.fn();
    render(
      createElement(ShortcutHarness, {
        shortcuts: [{ key: 'd', ctrl: true, handler }],
      }),
    );

    fireEvent.keyDown(screen.getByTestId('button'), { key: 'd', ctrlKey: true });
    expect(handler).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByTestId('button'), { key: 'd', ctrlKey: false });
    expect(handler).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByTestId('text-input'), {
      key: 'd',
      ctrlKey: true,
    });
    fireEvent.keyDown(screen.getByTestId('textarea'), {
      key: 'd',
      ctrlKey: true,
    });
    fireEvent.keyDown(screen.getByTestId('editable'), {
      key: 'd',
      ctrlKey: true,
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores shortcuts when disabled or during IME composition', () => {
    const disabledHandler = vi.fn();
    const activeHandler = vi.fn();

    render(
      createElement(ShortcutHarness, {
        shortcuts: [
          { key: '1', enabled: false, handler: disabledHandler },
          { key: '2', handler: activeHandler },
        ],
      }),
    );

    fireEvent.keyDown(window, { key: '1' });
    expect(disabledHandler).not.toHaveBeenCalled();

    const imeEvent = new KeyboardEvent('keydown', {
      key: '2',
      isComposing: true,
      bubbles: true,
    });
    act(() => {
      window.dispatchEvent(imeEvent);
    });
    expect(activeHandler).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: '2' });
    expect(activeHandler).toHaveBeenCalledTimes(1);
  });
});

describe('sanitizeFilename & createOutputFilename', () => {
  it('sanitizes illegal characters while preserving Unicode/Japanese', () => {
    expect(sanitizeFilename('請求書_2026.pdf')).toBe('請求書_2026.pdf');
    expect(sanitizeFilename('my:bad/file*name?.pdf')).toBe('my_bad_file_name.pdf');
    expect(sanitizeFilename('report<>|"test".pdf')).toBe('report_test.pdf');
  });

  it('handles path traversal, reserved names, empty strings, and long names', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('etc_passwd');
    expect(sanitizeFilename('   ...   ')).toBe('document');
    expect(sanitizeFilename('')).toBe('document');
    expect(sanitizeFilename('CON.pdf')).toBe('CON_file.pdf');
    expect(sanitizeFilename('nul')).toBe('nul_file');

    const longName = `${'a'.repeat(250)}.pdf`;
    const sanitized = sanitizeFilename(longName);
    expect(sanitized.endsWith('.pdf')).toBe(true);
    expect(sanitized.length).toBeLessThanOrEqual(200);
  });

  it('creates clean output filenames with suffix and optional extension', () => {
    expect(createOutputFilename('report.pdf', 'watermarked')).toBe(
      'report_watermarked.pdf',
    );
    expect(createOutputFilename('請求書.pdf', 'signed')).toBe(
      '請求書_signed.pdf',
    );
    expect(createOutputFilename('slides.pdf', 'extracted', 'txt')).toBe(
      'slides_extracted.txt',
    );
    expect(createOutputFilename('slides.pdf', 'pages', '.zip')).toBe(
      'slides_pages.zip',
    );
    expect(createOutputFilename('noext', 'merged')).toBe('noext_merged.pdf');
    expect(createOutputFilename('report.pdf', '')).toBe('report.pdf');
  });
});

describe('download helpers', () => {
  const createObjectURL = vi.fn(() => 'blob:mock-url');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('downloads blobs, bytes, and text with sanitized filenames and revokes URL', () => {
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    downloadBlob(new Blob(['hello']), 'bad:name.pdf');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    downloadBytes(new Uint8Array([1, 2, 3]), 'output.pdf');
    expect(createObjectURL).toHaveBeenCalledTimes(2);

    downloadText('hello world', 'notes.md', 'text/markdown;charset=utf-8');
    expect(createObjectURL).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);

    clickSpy.mockRestore();
  });
});

describe('formatFileSize & formatPercentSaved', () => {
  it('formats byte counts cleanly across units', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(-10)).toBe('0 B');
    expect(formatFileSize(Number.NaN)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1.0 KB');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatFileSize(1024 ** 3)).toBe('1.0 GB');
  });

  it('formats percentage saved and size changes accurately', () => {
    expect(formatPercentSaved(1000, 750)).toBe('-25.0%');
    expect(formatPercentSaved(1000, 1000)).toBe('0%');
    expect(formatPercentSaved(1000, 1050)).toBe('+5.0%');
    expect(formatPercentSaved(0, 500)).toBe('0%');
    expect(formatPercentSaved(-100, 50)).toBe('0%');
  });
});
