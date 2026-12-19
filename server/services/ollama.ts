import { z } from 'zod';
import {
  AiSummarizeDataSchema,
  AiTagsDataSchema,
  AiTightenDataSchema,
  AiVariablizeDataSchema,
  type AiActionName,
  type AiActionResult,
  type AiSummarizeData,
  type AiSummarizeRequest,
  type AiTagsData,
  type AiTagsRequest,
  type AiTestResult,
  type AiTightenData,
  type AiTightenRequest,
  type AiVariablizeData,
  type AiVariablizeRequest,
} from '../../shared/schemas.js';
import { DEFAULT_OLLAMA_URL, type CueShelfRepo } from '../db/repo.js';

const DEFAULT_GENERATE_TIMEOUT_MS = 10_000;
const DEFAULT_STATUS_TIMEOUT_MS = 1_500;

export interface OllamaDeps {
  fetchImpl?: typeof fetch;
  generateTimeoutMs?: number;
  statusTimeoutMs?: number;
}

const OllamaTagsResponseSchema = z.object({
  models: z
    .array(
      z.object({
        name: z.string(),
      })
    )
    .default([]),
});

const OllamaGenerateEnvelopeSchema = z.object({
  response: z.string(),
});

function resolveOllamaUrl(
  repo: CueShelfRepo,
  overrideUrl?: string
): { ok: true; url: string } | { ok: false; message: string } {
  const candidate =
    overrideUrl ??
    repo.getRawSetting('ollama_url') ??
    process.env['OLLAMA_BASE_URL'] ??
    DEFAULT_OLLAMA_URL;

  const trimmed = candidate.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: `Invalid Ollama URL: ${trimmed}` };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      message: `Unsupported Ollama URL protocol "${parsed.protocol}". Only http: and https: are allowed.`,
    };
  }

  return { ok: true, url: parsed.toString().replace(/\/+$/, '') };
}

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  if (fenced && fenced[1] !== undefined) {
    return fenced[1].trim();
  }
  return trimmed;
}

function classifyFetchError(err: unknown): {
  code: 'TIMEOUT' | 'OLLAMA_OFFLINE';
  message: string;
} {
  if (
    (err instanceof DOMException || err instanceof Error) &&
    (err.name === 'TimeoutError' || err.name === 'AbortError')
  ) {
    return {
      code: 'TIMEOUT',
      message: err.message || 'Ollama request timed out',
    };
  }
  return {
    code: 'OLLAMA_OFFLINE',
    message:
      err instanceof Error ? err.message : 'Unable to connect to Ollama',
  };
}

export async function testOllamaConnection(
  repo: CueShelfRepo,
  overrideUrl?: string,
  deps: OllamaDeps = {}
): Promise<AiTestResult> {
  const resolved = resolveOllamaUrl(repo, overrideUrl);
  if (!resolved.ok) {
    return {
      ok: false,
      code: 'HTTP_ERROR',
      message: resolved.message,
    };
  }

  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const timeoutMs = deps.statusTimeoutMs ?? DEFAULT_STATUS_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetchImpl(`${resolved.url}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const classified = classifyFetchError(err);
    return {
      ok: false,
      code: classified.code,
      message: classified.message,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      code: 'HTTP_ERROR',
      message: `Ollama returned HTTP ${response.status}`,
    };
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return {
      ok: false,
      code: 'BAD_OUTPUT',
      message: 'Ollama /api/tags returned invalid JSON',
    };
  }

  const parsed = OllamaTagsResponseSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      code: 'BAD_OUTPUT',
      message: 'Ollama /api/tags response did not match expected schema',
    };
  }

  return {
    ok: true,
    baseUrl: resolved.url,
    models: parsed.data.models.map((m) => m.name),
  };
}

async function runOllamaJsonAction<T>(
  repo: CueShelfRepo,
  action: AiActionName,
  prompt: string,
  schema: z.ZodType<T>,
  deps: OllamaDeps = {},
  postProcess?: (rawObj: unknown) => unknown
): Promise<AiActionResult<T>> {
  const settings = repo.getAppSettings();
  if (!settings.ai_enabled) {
    return {
      ok: false,
      code: 'AI_DISABLED',
      message: 'Local AI is disabled in settings',
    };
  }

  const resolved = resolveOllamaUrl(repo);
  if (!resolved.ok) {
    return {
      ok: false,
      code: 'HTTP_ERROR',
      message: resolved.message,
    };
  }

  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const timeoutMs = deps.generateTimeoutMs ?? DEFAULT_GENERATE_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetchImpl(`${resolved.url}/api/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: settings.ollama_model,
        prompt,
        stream: false,
        keep_alive: 0,
        format: 'json',
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const classified = classifyFetchError(err);
    return {
      ok: false,
      code: classified.code,
      message: classified.message,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      code: 'HTTP_ERROR',
      message: `Ollama returned HTTP ${response.status}`,
    };
  }

  let envelopeJson: unknown;
  try {
    envelopeJson = await response.json();
  } catch {
    return {
      ok: false,
      code: 'BAD_OUTPUT',
      message: 'Ollama /api/generate returned invalid JSON envelope',
    };
  }

  const envelope = OllamaGenerateEnvelopeSchema.safeParse(envelopeJson);
  if (!envelope.success) {
    return {
      ok: false,
      code: 'BAD_OUTPUT',
      message: 'Ollama /api/generate response missing "response" field',
    };
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(stripCodeFences(envelope.data.response));
  } catch {
    return {
      ok: false,
      code: 'BAD_OUTPUT',
      message: 'Model output was not valid JSON',
    };
  }

  const normalized = postProcess ? postProcess(parsedPayload) : parsedPayload;
  const validated = schema.safeParse(normalized);
  if (!validated.success) {
    return {
      ok: false,
      code: 'BAD_OUTPUT',
      message: 'Model JSON output failed schema validation',
    };
  }

  return {
    ok: true,
    action,
    model: settings.ollama_model,
    data: validated.data,
  };
}

export async function aiSuggestTags(
  repo: CueShelfRepo,
  input: AiTagsRequest,
  deps: OllamaDeps = {}
): Promise<AiActionResult<AiTagsData>> {
  const prompt = [
    'Generate 2 to 5 short tags (1-2 words each) for the following saved item.',
    'Return strictly a JSON object with shape: {"tags": ["tag1", "tag2"]}.',
    `Title: ${input.title}`,
    input.url ? `URL: ${input.url}` : '',
    input.content ? `Content: ${input.content.slice(0, 2000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return runOllamaJsonAction(
    repo,
    'tags',
    prompt,
    AiTagsDataSchema,
    deps,
    (raw) => {
      if (typeof raw !== 'object' || raw === null || !('tags' in raw)) {
        return raw;
      }
      const rawTags = (raw as { tags?: unknown }).tags;
      if (!Array.isArray(rawTags)) {
        return raw;
      }
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const item of rawTags) {
        if (typeof item !== 'string') {
          continue;
        }
        const trimmed = item.trim().slice(0, 64);
        if (!trimmed) {
          continue;
        }
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          cleaned.push(trimmed);
        }
        if (cleaned.length >= 5) {
          break;
        }
      }
      return { tags: cleaned };
    }
  );
}

export async function aiSummarize(
  repo: CueShelfRepo,
  input: AiSummarizeRequest,
  deps: OllamaDeps = {}
): Promise<AiActionResult<AiSummarizeData>> {
  const prompt = [
    'Summarize the following item concisely in 1 to 2 sentences.',
    'Return strictly a JSON object with shape: {"summary": "..."}.',
    `Title: ${input.title}`,
    input.url ? `URL: ${input.url}` : '',
    input.content ? `Content: ${input.content.slice(0, 3000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return runOllamaJsonAction(
    repo,
    'summarize',
    prompt,
    AiSummarizeDataSchema,
    deps
  );
}

export async function aiVariablize(
  repo: CueShelfRepo,
  input: AiVariablizeRequest,
  deps: OllamaDeps = {}
): Promise<AiActionResult<AiVariablizeData>> {
  const prompt = [
    'Convert hardcoded values in this prompt into reusable {{variable_name}} placeholders.',
    'Return strictly a JSON object with shape: {"content": "...", "variables": ["variable_name"]}.',
    input.title ? `Title: ${input.title}` : '',
    `Prompt:\n${input.content.slice(0, 4000)}`,
  ]
    .filter(Boolean)
    .join('\n');

  return runOllamaJsonAction(
    repo,
    'variablize',
    prompt,
    AiVariablizeDataSchema,
    deps
  );
}

export async function aiTighten(
  repo: CueShelfRepo,
  input: AiTightenRequest,
  deps: OllamaDeps = {}
): Promise<AiActionResult<AiTightenData>> {
  const prompt = [
    'Tighten and clarify the wording of this prompt/note while preserving its intent and any {{variables}}.',
    'Return strictly a JSON object with shape: {"content": "..."}.',
    input.title ? `Title: ${input.title}` : '',
    `Text:\n${input.content.slice(0, 4000)}`,
  ]
    .filter(Boolean)
    .join('\n');

  return runOllamaJsonAction(repo, 'tighten', prompt, AiTightenDataSchema, deps);
}
