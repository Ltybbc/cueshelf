import { z } from 'zod';
import { isSafeUrl } from './url-sanitizer.js';

export const ItemTypeSchema = z.enum(['bookmark', 'prompt', 'note']);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const SortOptionSchema = z.enum(['position', 'updated', 'most_used']);
export type SortOption = z.infer<typeof SortOptionSchema>;

export const SafeUrlSchema = z
  .string()
  .trim()
  .refine((val) => isSafeUrl(val), {
    message: 'URL must be a valid http: or https: address',
  });

export const ColumnSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(120),
  position: z.number().int().min(0),
  color: z.string().trim().max(32).nullable(),
  collapsed: z.boolean(),
  created_at: z.string().min(1),
});
export type Column = z.infer<typeof ColumnSchema>;

export const CreateColumnInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  title: z.string().trim().min(1).max(120),
  color: z.string().trim().max(32).nullable().optional(),
  collapsed: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
export type CreateColumnInput = z.infer<typeof CreateColumnInputSchema>;

export const UpdateColumnInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  color: z.string().trim().max(32).nullable().optional(),
  collapsed: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
export type UpdateColumnInput = z.infer<typeof UpdateColumnInputSchema>;

export const DeleteColumnInputSchema = z.object({
  targetColumnId: z.string().trim().min(1),
});
export type DeleteColumnInput = z.infer<typeof DeleteColumnInputSchema>;

export const TagSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().max(32).nullable(),
  created_at: z.string().min(1),
});
export type Tag = z.infer<typeof TagSchema>;

export const CreateTagInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).max(64),
  color: z.string().trim().max(32).nullable().optional(),
});
export type CreateTagInput = z.infer<typeof CreateTagInputSchema>;

export const UpdateTagInputSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  color: z.string().trim().max(32).nullable().optional(),
});
export type UpdateTagInput = z.infer<typeof UpdateTagInputSchema>;

export const ItemSchema = z.object({
  id: z.string().min(1),
  type: ItemTypeSchema,
  title: z.string().trim().min(1).max(300),
  content: z.string(),
  url: z.string().nullable(),
  summary: z.string().nullable(),
  column_id: z.string().min(1),
  position: z.number().int().min(0),
  pinned: z.boolean(),
  use_count: z.number().int().min(0),
  last_used_at: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
  tags: z.array(TagSchema).default([]),
});
export type Item = z.infer<typeof ItemSchema>;

export const CreateItemInputSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    type: ItemTypeSchema,
    title: z.string().trim().min(1).max(300),
    content: z.string().default(''),
    url: SafeUrlSchema.nullable().optional(),
    summary: z.string().trim().max(2000).nullable().optional(),
    column_id: z.string().trim().min(1),
    position: z.number().int().min(0).optional(),
    pinned: z.boolean().optional(),
    tagIds: z.array(z.string().trim().min(1)).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'bookmark' && !data.url) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['url'],
        message: 'Bookmark items require a valid http: or https: URL',
      });
    }
  });
export type CreateItemInput = z.infer<typeof CreateItemInputSchema>;

export const UpdateItemInputSchema = z.object({
  type: ItemTypeSchema.optional(),
  title: z.string().trim().min(1).max(300).optional(),
  content: z.string().optional(),
  url: SafeUrlSchema.nullable().optional(),
  summary: z.string().trim().max(2000).nullable().optional(),
  column_id: z.string().trim().min(1).optional(),
  position: z.number().int().min(0).optional(),
  pinned: z.boolean().optional(),
  tagIds: z.array(z.string().trim().min(1)).optional(),
});
export type UpdateItemInput = z.infer<typeof UpdateItemInputSchema>;

export const ItemRevisionSchema = z.object({
  id: z.string().min(1),
  item_id: z.string().min(1),
  title: z.string(),
  content: z.string(),
  created_at: z.string().min(1),
});
export type ItemRevision = z.infer<typeof ItemRevisionSchema>;

export const BulkActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('move'),
    itemIds: z.array(z.string().trim().min(1)).min(1),
    targetColumnId: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal('add_tag'),
    itemIds: z.array(z.string().trim().min(1)).min(1),
    tagId: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal('delete'),
    itemIds: z.array(z.string().trim().min(1)).min(1),
  }),
]);
export type BulkAction = z.infer<typeof BulkActionSchema>;

export const ImportPayloadSchema = z.object({
  version: z.literal(1).default(1),
  columns: z.array(ColumnSchema).default([]),
  tags: z.array(TagSchema).default([]),
  items: z.array(ItemSchema).default([]),
});
export type ImportPayload = z.infer<typeof ImportPayloadSchema>;

export const ColumnWithCountSchema = ColumnSchema.extend({
  item_count: z.number().int().min(0),
});
export type ColumnWithCount = z.infer<typeof ColumnWithCountSchema>;

export const TagWithCountSchema = TagSchema.extend({
  item_count: z.number().int().min(0),
});
export type TagWithCount = z.infer<typeof TagWithCountSchema>;

export const AppSettingsSchema = z.object({
  ai_enabled: z.boolean(),
  ollama_url: SafeUrlSchema,
  ollama_model: z.string().trim().min(1).max(120),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const UpdateSettingsInputSchema = z.object({
  ai_enabled: z.boolean().optional(),
  ollama_url: SafeUrlSchema.optional(),
  ollama_model: z.string().trim().min(1).max(120).optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsInputSchema>;

export const ExportPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string().min(1).optional(),
  columns: z.array(ColumnSchema),
  tags: z.array(TagSchema).default([]),
  items: z.array(ItemSchema).default([]),
  revisions: z.array(ItemRevisionSchema).default([]),
  settings: z.record(z.string(), z.string()).optional(),
});
export type ExportPayload = z.infer<typeof ExportPayloadSchema>;

export const JsonImportModeSchema = z.enum(['merge', 'replace']);
export type JsonImportMode = z.infer<typeof JsonImportModeSchema>;

export const JsonImportRequestSchema = z.object({
  mode: JsonImportModeSchema.default('merge'),
  data: ExportPayloadSchema,
});
export type JsonImportRequest = z.infer<typeof JsonImportRequestSchema>;

export const JsonImportResultSchema = z.object({
  mode: JsonImportModeSchema,
  importedColumns: z.number().int().min(0),
  importedTags: z.number().int().min(0),
  importedItems: z.number().int().min(0),
  skippedItems: z.number().int().min(0),
});
export type JsonImportResult = z.infer<typeof JsonImportResultSchema>;

export const NetscapePreviewRequestSchema = z.object({
  html: z.string().min(1),
});
export type NetscapePreviewRequest = z.infer<typeof NetscapePreviewRequestSchema>;

export const NetscapeImportRequestSchema = z.object({
  html: z.string().min(1),
  columnId: z.string().trim().min(1),
});
export type NetscapeImportRequest = z.infer<typeof NetscapeImportRequestSchema>;

export const NetscapePreviewItemSchema = z.object({
  title: z.string(),
  url: z.string(),
  tags: z.array(z.string()),
  isDuplicate: z.boolean(),
  addDate: z.string().nullable().optional(),
});
export type NetscapePreviewItem = z.infer<typeof NetscapePreviewItemSchema>;

export const NetscapePreviewResultSchema = z.object({
  totalFound: z.number().int().min(0),
  validCount: z.number().int().min(0),
  duplicateCount: z.number().int().min(0),
  skippedInvalid: z.number().int().min(0),
  items: z.array(NetscapePreviewItemSchema),
});
export type NetscapePreviewResult = z.infer<typeof NetscapePreviewResultSchema>;

export const NetscapeImportResultSchema = z.object({
  totalFound: z.number().int().min(0),
  importedCount: z.number().int().min(0),
  duplicateCount: z.number().int().min(0),
  skippedInvalid: z.number().int().min(0),
  createdTags: z.number().int().min(0),
});
export type NetscapeImportResult = z.infer<typeof NetscapeImportResultSchema>;

export const AiErrorCodeSchema = z.enum([
  'AI_DISABLED',
  'OLLAMA_OFFLINE',
  'TIMEOUT',
  'BAD_OUTPUT',
  'HTTP_ERROR',
]);
export type AiErrorCode = z.infer<typeof AiErrorCodeSchema>;

export const AiActionNameSchema = z.enum([
  'tags',
  'summarize',
  'variablize',
  'tighten',
]);
export type AiActionName = z.infer<typeof AiActionNameSchema>;

export const AiTagsDataSchema = z.object({
  tags: z.array(z.string().trim().min(1).max(64)).min(2).max(5),
});
export type AiTagsData = z.infer<typeof AiTagsDataSchema>;

export const AiSummarizeDataSchema = z.object({
  summary: z.string().trim().min(1).max(1000),
});
export type AiSummarizeData = z.infer<typeof AiSummarizeDataSchema>;

export const AiVariablizeDataSchema = z.object({
  content: z.string().trim().min(1),
  variables: z.array(z.string().trim().min(1).max(64)),
});
export type AiVariablizeData = z.infer<typeof AiVariablizeDataSchema>;

export const AiTightenDataSchema = z.object({
  content: z.string().trim().min(1),
});
export type AiTightenData = z.infer<typeof AiTightenDataSchema>;

export type AiActionResult<T = unknown> =
  | {
      ok: true;
      action: AiActionName;
      model: string;
      data: T;
    }
  | {
      ok: false;
      code: AiErrorCode;
      message: string;
    };

export type AiTestResult =
  | {
      ok: true;
      baseUrl: string;
      models: string[];
    }
  | {
      ok: false;
      code: AiErrorCode;
      message: string;
    };

export const AiTestRequestSchema = z
  .object({
    ollama_url: SafeUrlSchema.optional(),
  })
  .optional();
export type AiTestRequest = z.infer<typeof AiTestRequestSchema>;

export const AiTagsRequestSchema = z.object({
  title: z.string().trim().min(1).max(300),
  content: z.string().default(''),
  url: z.string().nullable().optional(),
});
export type AiTagsRequest = z.infer<typeof AiTagsRequestSchema>;

export const AiSummarizeRequestSchema = z.object({
  title: z.string().trim().min(1).max(300),
  content: z.string().default(''),
  url: z.string().nullable().optional(),
});
export type AiSummarizeRequest = z.infer<typeof AiSummarizeRequestSchema>;

export const AiVariablizeRequestSchema = z.object({
  content: z.string().trim().min(1),
  title: z.string().trim().max(300).optional(),
});
export type AiVariablizeRequest = z.infer<typeof AiVariablizeRequestSchema>;

export const AiTightenRequestSchema = z.object({
  content: z.string().trim().min(1),
  title: z.string().trim().max(300).optional(),
});
export type AiTightenRequest = z.infer<typeof AiTightenRequestSchema>;

export const SearchQuerySchema = z.object({
  q: z.string().optional(),
  type: ItemTypeSchema.optional(),
  tagIds: z.array(z.string().trim().min(1)).optional(),
  columnId: z.string().trim().min(1).optional(),
  sort: SortOptionSchema.default('position'),
  limit: z.number().int().min(1).max(500).optional(),
  offset: z.number().int().min(0).optional(),
});
export type SearchQuery = z.input<typeof SearchQuerySchema>;
