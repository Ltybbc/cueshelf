import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  CreateTagInputSchema,
  UpdateTagInputSchema,
} from '../../shared/schemas.js';
import type { CueShelfRepo } from '../db/repo.js';
import { zodValidationHook } from './errors.js';

export function createTagsRoute(repo: CueShelfRepo) {
  return new Hono()
    .get('/', (c) => {
      return c.json({ tags: repo.listTagsWithCounts() }, 200);
    })
    .post(
      '/',
      zValidator('json', CreateTagInputSchema, zodValidationHook),
      (c) => {
        const body = c.req.valid('json');
        const tag = repo.createTag(body);
        return c.json({ tag }, 201);
      }
    )
    .patch(
      '/:id',
      zValidator('json', UpdateTagInputSchema, zodValidationHook),
      (c) => {
        const id = c.req.param('id');
        if (!id) {
          return c.json({ error: 'Missing id' }, 400);
        }
        const body = c.req.valid('json');
        const tag = repo.updateTag(id, body);
        return c.json({ tag }, 200);
      }
    )
    .delete('/:id', (c) => {
      const id = c.req.param('id');
      const deleted = repo.deleteTag(id);
      if (!deleted) {
        return c.json({ error: `Tag not found: ${id}` }, 404);
      }
      return c.json({ deleted: true }, 200);
    });
}
