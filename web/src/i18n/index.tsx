import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AiErrorCode } from '../../../shared/schemas.js';
import {
  LOCALE_STORAGE_KEY,
  formatAiError as formatAiErrorCore,
  formatDate as formatDateCore,
  getColumnDisplayTitle,
  getNextLocale,
  isLocale,
  pluralize as pluralizeCore,
  resolveLocale,
  translate,
  type Locale,
  type PluralBaseKey,
  type TranslationKey,
  type TranslationParams,
} from './core.js';

export type { Locale, PluralBaseKey, TranslationKey, TranslationParams };
export { SUPPORTED_LOCALES } from './core.js';

export interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  cycleLocale: () => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
  plural: (
    baseKey: PluralBaseKey,
    count: number,
    params?: TranslationParams
  ) => string;
  formatDate: (iso: string, options?: Intl.DateTimeFormatOptions) => string;
  formatAiError: (code: AiErrorCode, fallback?: string) => string;
  columnTitle: (title: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') {
    return 'en';
  }
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage access errors
  }
  const navLang =
    typeof navigator !== 'undefined'
      ? (navigator.languages?.[0] ?? navigator.language)
      : undefined;
  return resolveLocale(navLang);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage access errors
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const cycleLocale = useCallback(() => {
    setLocaleState((prev) => getNextLocale(prev));
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) =>
      translate(locale, key, params),
    [locale]
  );

  const plural = useCallback(
    (baseKey: PluralBaseKey, count: number, params?: TranslationParams) =>
      pluralizeCore(locale, baseKey, count, params),
    [locale]
  );

  const formatDate = useCallback(
    (iso: string, options?: Intl.DateTimeFormatOptions) =>
      formatDateCore(locale, iso, options),
    [locale]
  );

  const formatAiError = useCallback(
    (code: AiErrorCode, fallback?: string) =>
      formatAiErrorCore(locale, code, fallback),
    [locale]
  );

  const columnTitle = useCallback(
    (title: string) => getColumnDisplayTitle(title, locale),
    [locale]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      cycleLocale,
      t,
      plural,
      formatDate,
      formatAiError,
      columnTitle,
    }),
    [
      locale,
      setLocale,
      cycleLocale,
      t,
      plural,
      formatDate,
      formatAiError,
      columnTitle,
    ]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
