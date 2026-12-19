import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import { UrlSanitizationError } from '../../shared/url-sanitizer.js';

export function zodValidationHook<T>(
  result: { success: true; data: T } | { success: false; error: ZodError },
  c: Context
): Response | undefined {
  if (!result.success) {
    return c.json(
      {
        error: 'Validation failed',
        issues: result.error.issues,
      },
      400
    );
  }
  return undefined;
}

export function handleAppError(err: Error, c: Context): Response {
  if (err instanceof HTTPException) {
    const fallback = err.status === 403 ? 'Forbidden' : 'Request failed';
    return c.json({ error: err.message || fallback }, err.status);
  }

  if (err instanceof ZodError) {
    return c.json(
      {
        error: 'Validation failed',
        issues: err.issues,
      },
      400
    );
  }

  if (err instanceof UrlSanitizationError) {
    return c.json({ error: err.message }, 400);
  }

  const msg = err.message;
  if (/UNIQUE constraint failed/i.test(msg)) {
    return c.json({ error: 'Resource already exists' }, 409);
  }

  if (/not found/i.test(msg)) {
    return c.json({ error: msg }, 404);
  }

  if (
    /cannot delete|must be different|require a valid|cannot replace/i.test(msg)
  ) {
    return c.json({ error: msg }, 400);
  }

  return c.json({ error: 'Internal server error' }, 500);
}
