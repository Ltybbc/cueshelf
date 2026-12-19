import type { en } from './locales/en.js';

export type Locale = 'en' | 'ru' | 'es';
export type TranslationKey = keyof typeof en;
export type Dictionary = Record<TranslationKey, string>;
export type TranslationParams = Record<string, string | number>;

export type PluralBaseKey = {
  [K in TranslationKey]: K extends `${infer Base}.one` ? Base : never;
}[TranslationKey];

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'ru', 'es'] as const;
export const LOCALE_STORAGE_KEY = 'cueshelf:locale';
