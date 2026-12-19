import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  CreateColumnInputSchema,
  DeleteColumnInputSchema,
  UpdateColumnInputSchema,
} from '../../shared/schemas.js';
import type { CueShelfRepo } from '../db/repo.js';
import { zodValidationHook } from './errors.js';

export function createColumnsRoute(repo: CueShelfRepo) {
  return new Hono()
    .get('/', (c) => {
      return c.json({ columns: repo.listColumnsWithCounts() }, 200);
    })
    .post(
      '/',
      zValidator('json', CreateColumnInputSchema, zodValidationHook),
      (c) => {
        const body = c.req.valid('json');
        const column = repo.createColumn(body);
        return c.json({ column }, 201);
      }
    )
    .patch(
      '/:id',
      zValidator('json', UpdateColumnInputSchema, zodValidationHook),
      (c) => {
        const id = c.req.param('id');
        if (!id) {
          return c.json({ error: 'Missing id' }, 400);
        }
        const body = c.req.valid('json');
        const column = repo.updateColumn(id, body);
        return c.json({ column }, 200);
      }
    )
    .delete(
      '/:id',
      zValidator('query', DeleteColumnInputSchema, zodValidationHook),
      (c) => {
        const id = c.req.param('id');
        if (!id) {
          return c.json({ error: 'Missing id' }, 400);
        }
        const { targetColumnId } = c.req.valid('query');
        const result = repo.deleteColumn(id, targetColumnId);
        return c.json(result, 200);
      }
    );
}
