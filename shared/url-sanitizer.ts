const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'yclid',
  'mc_cid',
  'mc_eid',
  'si',
]);

export class UrlSanitizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UrlSanitizationError';
  }
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith('utm_') || TRACKING_PARAMS.has(lower);
}

/**
 * Validates that a URL uses http: or https: and strips common tracking query parameters.
 * Throws UrlSanitizationError on invalid or disallowed URLs.
 */
export function sanitizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new UrlSanitizationError('URL cannot be empty');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UrlSanitizationError(`Invalid URL: ${trimmed}`);
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new UrlSanitizationError(
      `Unsupported URL protocol "${parsed.protocol}". Only http: and https: are allowed.`
    );
  }

  for (const key of [...parsed.searchParams.keys()]) {
    if (isTrackingParam(key)) {
      parsed.searchParams.delete(key);
    }
  }

  return parsed.toString();
}

export function trySanitizeUrl(
  raw: string
): { ok: true; url: string } | { ok: false; error: string } {
  try {
    return { ok: true, url: sanitizeUrl(raw) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid URL',
    };
  }
}

export function isSafeUrl(raw: string): boolean {
  return trySanitizeUrl(raw).ok;
}
