import type { AiErrorCode } from '../../../shared/schemas.js';
import { en } from './locales/en.js';
import { es } from './locales/es.js';
import { ru } from './locales/ru.js';
import {
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type Dictionary,
  type Locale,
  type PluralBaseKey,
  type TranslationKey,
  type TranslationParams,
} from './types.js';

export {
  en,
  es,
  ru,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type Dictionary,
  type Locale,
  type PluralBaseKey,
  type TranslationKey,
  type TranslationParams,
};

export const DICTIONARIES: Record<Locale, Dictionary> = {
  en,
  ru,
  es,
};

const pluralRulesCache = new Map<Locale, Intl.PluralRules>();

function getPluralRules(locale: Locale): Intl.PluralRules {
  let cached = pluralRulesCache.get(locale);
  if (!cached) {
    cached = new Intl.PluralRules(locale);
    pluralRulesCache.set(locale, cached);
  }
  return cached;
}

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'ru' || value === 'es';
}

export function resolveLocale(raw: string | null | undefined): Locale {
  if (!raw) {
    return 'en';
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'ru' || normalized.startsWith('ru-')) {
    return 'ru';
  }
  if (normalized === 'es' || normalized.startsWith('es-')) {
    return 'es';
  }
  if (normalized === 'en' || normalized.startsWith('en-')) {
    return 'en';
  }
  return 'en';
}

export function getNextLocale(current: Locale): Locale {
  const idx = SUPPORTED_LOCALES.indexOf(current);
  return SUPPORTED_LOCALES[(idx + 1) % SUPPORTED_LOCALES.length] ?? 'en';
}

/**
 * Single-pass placeholder substitution ({name}).
 * Values containing `{...}` are never re-interpolated.
 */
export function interpolate(
  template: string,
  params?: TranslationParams
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name]);
    }
    return match;
  });
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
  const template = dict[key];
  return interpolate(template, params);
}

export function pluralize(
  locale: Locale,
  baseKey: PluralBaseKey,
  count: number,
  params?: TranslationParams
): string {
  const category = getPluralRules(locale).select(count);
  const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
  const categoryKey = `${baseKey}.${category}` as TranslationKey;
  const fallbackKey = `${baseKey}.other` as TranslationKey;
  const template = dict[categoryKey] ?? dict[fallbackKey];
  return interpolate(template, { count, ...params });
}

export function formatDate(
  locale: Locale,
  iso: string,
  options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat(locale, options).format(date);
}

export function formatAiError(
  locale: Locale,
  code: AiErrorCode,
  fallback?: string
): string {
  switch (code) {
    case 'AI_DISABLED':
      return translate(locale, 'ai.error.AI_DISABLED');
    case 'OLLAMA_OFFLINE':
      return translate(locale, 'ai.error.OLLAMA_OFFLINE');
    case 'TIMEOUT':
      return translate(locale, 'ai.error.TIMEOUT');
    case 'BAD_OUTPUT':
      return translate(locale, 'ai.error.BAD_OUTPUT');
    case 'HTTP_ERROR': {
      const trimmed = fallback?.trim() ?? '';
      return trimmed.length > 0
        ? translate(locale, 'ai.error.HTTP_ERROR_DETAIL', { message: trimmed })
        : translate(locale, 'ai.error.HTTP_ERROR');
    }
  }
}

const DEFAULT_COLUMN_KEYS: Record<string, TranslationKey> = {
  Inbox: 'column.default.Inbox',
  Active: 'column.default.Active',
  Reference: 'column.default.Reference',
  Archive: 'column.default.Archive',
};

export function getColumnDisplayTitle(title: string, locale: Locale): string {
  const key = Object.prototype.hasOwnProperty.call(DEFAULT_COLUMN_KEYS, title)
    ? DEFAULT_COLUMN_KEYS[title]
    : undefined;
  return key ? translate(locale, key) : title;
}
