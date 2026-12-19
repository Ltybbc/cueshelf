import { ApiError } from '../api/client.js';
import type { TranslationKey, TranslationParams } from './types.js';

export function getErrorMessage(
  err: unknown,
  fallbackKey: TranslationKey,
  t: (key: TranslationKey, params?: TranslationParams) => string
): string {
  if (err instanceof ApiError && err.isFallbackStatus) {
    return t('error.requestFailed', { status: err.status });
  }
  if (err instanceof TypeError) {
    return t('error.network');
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return t(fallbackKey);
}
