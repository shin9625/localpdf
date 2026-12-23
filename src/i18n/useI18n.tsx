import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { I18nContextValue, Locale, TranslationParams } from '../types/pdf';
import { translations } from './translations';

export const LOCALE_STORAGE_KEY = 'localpdf-locale';
const DEFAULT_LOCALE: Locale = 'ja';

function isValidLocale(value: unknown): value is Locale {
  return value === 'ja' || value === 'en';
}

function readStoredLocale(): Locale {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isValidLocale(stored)) {
        return stored;
      }
    }
  } catch {
    // Ignore storage access errors (e.g. restricted privacy mode)
  }
  return DEFAULT_LOCALE;
}

function writeStoredLocale(locale: Locale): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Resolve a translation key for a given locale with `{param}` interpolation
 * and graceful fallback (`locale` -> `'en'` -> `'ja'` -> `key`).
 */
export function translate(
  locale: Locale,
  key: string,
  params?: TranslationParams,
): string {
  const dict = translations[locale] ?? translations[DEFAULT_LOCALE];
  const raw =
    dict[key] ??
    translations.en[key] ??
    translations.ja[key] ??
    key;

  if (!params) {
    return raw;
  }

  return raw.replace(/\{(\w+)\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}

const defaultContextValue: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  toggleLocale: () => {},
  t: (key, params) => translate(DEFAULT_LOCALE, key, params),
};

const I18nContext = createContext<I18nContextValue>(defaultContextValue);

export interface I18nProviderProps {
  children: ReactNode;
  initialLocale?: Locale;
}

export function I18nProvider({ children, initialLocale }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    initialLocale && isValidLocale(initialLocale)
      ? initialLocale
      : readStoredLocale(),
  );

  const setLocale = useCallback((nextLocale: Locale) => {
    if (!isValidLocale(nextLocale)) {
      return;
    }
    setLocaleState(nextLocale);
    writeStoredLocale(nextLocale);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => {
      const next: Locale = prev === 'ja' ? 'en' : 'ja';
      writeStoredLocale(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const t = useCallback(
    (key: string, params?: TranslationParams) => translate(locale, key, params),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      t,
    }),
    [locale, setLocale, toggleLocale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
