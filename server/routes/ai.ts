import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  AiSummarizeRequestSchema,
  AiTagsRequestSchema,
  AiTestRequestSchema,
  AiTightenRequestSchema,
  AiVariablizeRequestSchema,
} from '../../shared/schemas.js';
import type { CueShelfRepo } from '../db/repo.js';
import {
  aiSuggestTags,
  aiSummarize,
  aiTighten,
  aiVariablize,
  testOllamaConnection,
  type OllamaDeps,
} from '../services/ollama.js';
import { zodValidationHook } from './errors.js';

export function createAiRoute(repo: CueShelfRepo, aiDeps: OllamaDeps = {}) {
  return new Hono()
    .post('/test', async (c) => {
      const rawText = await c.req.text();
      let overrideUrl: string | undefined;

      if (rawText.trim().length > 0) {
        const contentType = c.req.header('content-type') ?? '';
        if (!/^application\/(?:[\w.+-]+\+)?json\b/i.test(contentType)) {
          return c.json(
            { error: 'Content-Type must be application/json' },
            415
          );
        }

        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(rawText);
        } catch {
          return c.json({ error: 'Invalid JSON body' }, 400);
        }
        const validated = AiTestRequestSchema.safeParse(parsedJson);
        if (!validated.success) {
          return c.json(
            {
              error: 'Validation failed',
              issues: validated.error.issues,
            },
            400
          );
        }
        overrideUrl = validated.data?.ollama_url;
      }

      const result = await testOllamaConnection(repo, overrideUrl, aiDeps);
      return c.json(result, 200);
    })
    .post(
      '/tags',
      zValidator('json', AiTagsRequestSchema, zodValidationHook),
      async (c) => {
        const body = c.req.valid('json');
        const result = await aiSuggestTags(repo, body, aiDeps);
        return c.json(result, 200);
      }
    )
    .post(
      '/summarize',
      zValidator('json', AiSummarizeRequestSchema, zodValidationHook),
      async (c) => {
        const body = c.req.valid('json');
        const result = await aiSummarize(repo, body, aiDeps);
        return c.json(result, 200);
      }
    )
    .post(
      '/variablize',
      zValidator('json', AiVariablizeRequestSchema, zodValidationHook),
      async (c) => {
        const body = c.req.valid('json');
        const result = await aiVariablize(repo, body, aiDeps);
        return c.json(result, 200);
      }
    )
    .post(
      '/tighten',
      zValidator('json', AiTightenRequestSchema, zodValidationHook),
      async (c) => {
        const body = c.req.valid('json');
        const result = await aiTighten(repo, body, aiDeps);
        return c.json(result, 200);
      }
    );
}
