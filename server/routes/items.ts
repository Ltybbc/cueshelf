import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  BulkActionSchema,
  CreateItemInputSchema,
  ItemTypeSchema,
  SortOptionSchema,
  UpdateItemInputSchema,
} from '../../shared/schemas.js';
import type { CueShelfRepo } from '../db/repo.js';
import { zodValidationHook } from './errors.js';

const ItemsQueryParamsSchema = z.object({
  q: z.string().optional(),
  type: ItemTypeSchema.optional(),
  columnId: z.string().trim().min(1).optional(),
  sort: SortOptionSchema.default('position'),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  tagIds: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((val) => {
      if (val === undefined) {
        return undefined;
      }
      const parts = Array.isArray(val) ? val : val.split(',');
      const cleaned = parts.map((s) => s.trim()).filter((s) => s.length > 0);
      return cleaned.length > 0 ? cleaned : undefined;
    }),
});

export function createItemsRoute(repo: CueShelfRepo) {
  return new Hono()
    .get(
      '/',
      zValidator('query', ItemsQueryParamsSchema, zodValidationHook),
      (c) => {
        const query = c.req.valid('query');
        const items = repo.searchItems(query);
        return c.json({ items }, 200);
      }
    )
    .post(
      '/',
      zValidator('json', CreateItemInputSchema, zodValidationHook),
      (c) => {
        const body = c.req.valid('json');
        const item = repo.createItem(body);
        return c.json({ item }, 201);
      }
    )
    .post(
      '/bulk',
      zValidator('json', BulkActionSchema, zodValidationHook),
      (c) => {
        const body = c.req.valid('json');
        const result = repo.executeBulkAction(body);
        return c.json({ result }, 200);
      }
    )
    .patch(
      '/:id',
      zValidator('json', UpdateItemInputSchema, zodValidationHook),
      (c) => {
        const id = c.req.param('id');
        if (!id) {
          return c.json({ error: 'Missing id' }, 400);
        }
        const body = c.req.valid('json');
        const item = repo.updateItem(id, body);
        return c.json({ item }, 200);
      }
    )
    .delete('/:id', (c) => {
      const id = c.req.param('id');
      const deleted = repo.deleteItem(id);
      if (!deleted) {
        return c.json({ error: `Item not found: ${id}` }, 404);
      }
      return c.json({ deleted: true }, 200);
    })
    .post('/:id/use', (c) => {
      const id = c.req.param('id');
      const item = repo.trackUsage(id);
      return c.json({ item }, 200);
    })
    .get('/:id/revisions', (c) => {
      const id = c.req.param('id');
      const existing = repo.getItem(id);
      if (!existing) {
        return c.json({ error: `Item not found: ${id}` }, 404);
      }
      const revisions = repo.listRevisions(id);
      return c.json({ revisions }, 200);
    })
    .post('/:id/revisions/:revId/restore', (c) => {
      const id = c.req.param('id');
      const revId = c.req.param('revId');
      const item = repo.restoreRevision(id, revId);
      return c.json({ item }, 200);
    });
}
