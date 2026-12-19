import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { UpdateSettingsInputSchema } from '../../shared/schemas.js';
import type { CueShelfRepo } from '../db/repo.js';
import { zodValidationHook } from './errors.js';

export function createSettingsRoute(repo: CueShelfRepo) {
  return new Hono()
    .get('/', (c) => {
      return c.json({ settings: repo.getAppSettings() }, 200);
    })
    .patch(
      '/',
      zValidator('json', UpdateSettingsInputSchema, zodValidationHook),
      (c) => {
        const body = c.req.valid('json');
        const settings = repo.updateAppSettings(body);
        return c.json({ settings }, 200);
      }
    );
}
