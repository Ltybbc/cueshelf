import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AiErrorCode } from '../shared/schemas.js';
import {
  DICTIONARIES,
  SUPPORTED_LOCALES,
  en,
  es,
  formatAiError,
  formatDate,
  getColumnDisplayTitle,
  getNextLocale,
  interpolate,
  pluralize,
  resolveLocale,
  ru,
  translate,
  type PluralBaseKey,
  type TranslationKey,
} from '../web/src/i18n/core.js';

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{(\w+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe('i18n dictionaries', () => {
  const enKeys = (Object.keys(en) as TranslationKey[]).sort();

  it('has identical key sets across en, ru, and es', () => {
    const ruKeys = Object.keys(ru).sort();
    const esKeys = Object.keys(es).sort();

    assert.deepEqual(ruKeys, enKeys, 'ru keys must match en keys exactly');
    assert.deepEqual(esKeys, enKeys, 'es keys must match en keys exactly');
  });

  it('has zero empty or whitespace-only values', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const dict = DICTIONARIES[locale];
      for (const key of enKeys) {
        const value = dict[key];
        assert.equal(
          typeof value,
          'string',
          `${locale}:${key} must be a string`
        );
        if (key === 'bulk.addTagPrefix') {
          // Intentionally empty in RU/ES where noun stands without "Add " prefix
          continue;
        }
        assert.ok(
          value.trim().length > 0,
          `${locale}:${key} must not be empty`
        );
      }
    }
  });

  it('preserves identical {placeholders} across all three locales', () => {
    for (const key of enKeys) {
      const enPlaceholders = extractPlaceholders(en[key]);
      const ruPlaceholders = extractPlaceholders(ru[key]);
      const esPlaceholders = extractPlaceholders(es[key]);

      assert.deepEqual(
        ruPlaceholders,
        enPlaceholders,
        `Placeholder mismatch for ru:${key}`
      );
      assert.deepEqual(
        esPlaceholders,
        enPlaceholders,
        `Placeholder mismatch for es:${key}`
      );
    }
  });
});

describe('i18n core helpers', () => {
  it('interpolates placeholders in a single pass', () => {
    assert.equal(
      interpolate('Hello, {name} ({count})', { name: 'CueShelf', count: 3 }),
      'Hello, CueShelf (3)'
    );
    // Single-pass safety: a value containing {other} must NOT be expanded
    assert.equal(
      interpolate('Copied "{title}" with {other}', {
        title: '{other}',
        other: 'SECRET',
      }),
      'Copied "{other}" with SECRET'
    );
    // Missing params are left intact
    assert.equal(interpolate('Value: {missing}', {}), 'Value: {missing}');
  });

  it('translates keys in en, ru, and es', () => {
    assert.equal(
      translate('en', 'toast.copiedItem', { title: 'Demo' }),
      'Copied "Demo"'
    );
    assert.equal(
      translate('ru', 'toast.copiedItem', { title: 'Демо' }),
      'Скопировано: «Демо»'
    );
    assert.equal(
      translate('es', 'toast.copiedItem', { title: 'Demo' }),
      'Copiado: «Demo»'
    );
  });

  it('pluralizes Russian forms accurately (0, 1, 2, 4, 5, 11, 21, 22)', () => {
    const cardCases: Array<[number, string]> = [
      [0, '0 карточек'],
      [1, '1 карточка'],
      [2, '2 карточки'],
      [4, '4 карточки'],
      [5, '5 карточек'],
      [11, '11 карточек'],
      [21, '21 карточка'],
      [22, '22 карточки'],
    ];
    for (const [n, expected] of cardCases) {
      assert.equal(pluralize('ru', 'plural.card', n), expected);
    }

    const revisionCases: Array<[number, string]> = [
      [1, '1 ревизия'],
      [2, '2 ревизии'],
      [5, '5 ревизий'],
      [11, '11 ревизий'],
      [21, '21 ревизия'],
    ];
    for (const [n, expected] of revisionCases) {
      assert.equal(pluralize('ru', 'plural.revision', n), expected);
    }

    const dupCases: Array<[number, string]> = [
      [1, '1 дубль'],
      [2, '2 дубля'],
      [5, '5 дублей'],
      [11, '11 дублей'],
      [21, '21 дубль'],
    ];
    for (const [n, expected] of dupCases) {
      assert.equal(pluralize('ru', 'plural.duplicate', n), expected);
    }

    const selectedCases: Array<[number, string]> = [
      [1, '1 выбрана'],
      [2, '2 выбраны'],
      [5, '5 выбрано'],
      [11, '11 выбрано'],
      [21, '21 выбрана'],
    ];
    for (const [n, expected] of selectedCases) {
      assert.equal(pluralize('ru', 'plural.selected', n), expected);
    }
  });

  it('pluralizes English and Spanish one/other forms', () => {
    const bases: Array<[PluralBaseKey, string, string, string, string]> = [
      ['plural.card', '1 card', '2 cards', '1 tarjeta', '2 tarjetas'],
      [
        'plural.bookmark',
        '1 bookmark',
        '5 bookmarks',
        '1 marcador',
        '5 marcadores',
      ],
    ];
    for (const [base, enOne, enMany, esOne, esMany] of bases) {
      assert.equal(pluralize('en', base, 1), enOne);
      assert.equal(pluralize('en', base, 2), base === 'plural.card' ? enMany : '2 bookmarks');
      assert.equal(pluralize('en', base, 5), base === 'plural.bookmark' ? enMany : '5 cards');
      assert.equal(pluralize('es', base, 1), esOne);
      assert.equal(pluralize('es', base, 2), base === 'plural.card' ? esMany : '2 marcadores');
      assert.equal(pluralize('es', base, 5), base === 'plural.bookmark' ? esMany : '5 tarjetas');
    }
  });

  it('resolves locales and cycles cleanly', () => {
    assert.equal(resolveLocale('ru'), 'ru');
    assert.equal(resolveLocale('ru-RU'), 'ru');
    assert.equal(resolveLocale('es'), 'es');
    assert.equal(resolveLocale('es-MX'), 'es');
    assert.equal(resolveLocale('en-US'), 'en');
    assert.equal(resolveLocale('fr-FR'), 'en');
    assert.equal(resolveLocale(undefined), 'en');
    assert.equal(resolveLocale(null), 'en');

    assert.equal(getNextLocale('en'), 'ru');
    assert.equal(getNextLocale('ru'), 'es');
    assert.equal(getNextLocale('es'), 'en');
  });

  it('formats dates and falls back safely on invalid ISO strings', () => {
    const iso = '2026-05-15T14:30:00.000Z';
    assert.ok(formatDate('en', iso).length > 0);
    assert.ok(formatDate('ru', iso).length > 0);
    assert.ok(formatDate('es', iso).length > 0);
    assert.equal(formatDate('en', 'not-a-date'), 'not-a-date');
  });

  it('translates all Ollama AI error codes in every locale', () => {
    const codes: AiErrorCode[] = [
      'AI_DISABLED',
      'OLLAMA_OFFLINE',
      'TIMEOUT',
      'BAD_OUTPUT',
      'HTTP_ERROR',
    ];
    for (const locale of SUPPORTED_LOCALES) {
      for (const code of codes) {
        const msg = formatAiError(locale, code);
        assert.ok(msg.trim().length > 0, `Missing AI error for ${locale}:${code}`);
      }
      assert.ok(formatAiError(locale, 'HTTP_ERROR', '502 Bad Gateway').includes('502 Bad Gateway'));
    }
  });

  it('localizes the 4 default column titles and preserves custom names', () => {
    assert.equal(getColumnDisplayTitle('Inbox', 'en'), 'Inbox');
    assert.equal(getColumnDisplayTitle('Active', 'en'), 'Active');
    assert.equal(getColumnDisplayTitle('Reference', 'en'), 'Reference');
    assert.equal(getColumnDisplayTitle('Archive', 'en'), 'Archive');

    assert.equal(getColumnDisplayTitle('Inbox', 'ru'), 'Входящие');
    assert.equal(getColumnDisplayTitle('Active', 'ru'), 'Активные');
    assert.equal(getColumnDisplayTitle('Reference', 'ru'), 'Справочник');
    assert.equal(getColumnDisplayTitle('Archive', 'ru'), 'Архив');

    assert.equal(getColumnDisplayTitle('Inbox', 'es'), 'Bandeja');
    assert.equal(getColumnDisplayTitle('Active', 'es'), 'Activas');
    assert.equal(getColumnDisplayTitle('Reference', 'es'), 'Referencia');
    assert.equal(getColumnDisplayTitle('Archive', 'es'), 'Archivo');

    // User-renamed or non-exact titles must remain untouched
    assert.equal(getColumnDisplayTitle('My Ideas', 'ru'), 'My Ideas');
    assert.equal(getColumnDisplayTitle('inbox', 'ru'), 'inbox');
    assert.equal(getColumnDisplayTitle('Inbox ', 'es'), 'Inbox ');
    assert.equal(getColumnDisplayTitle('toString', 'en'), 'toString');
  });
});
