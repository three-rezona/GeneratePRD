/**
 * ============================================================
 * PRD Patch Loop · 数据契约 (v0.3 draft)
 * ============================================================
 *
 * 核心思路：
 *   - AI 不直接输出新 PRD，而是输出 PatchSet。
 *   - 用户 review Patch；accepted Patch 应用到 currentDocument。
 *   - 初始扫描和后续对话都统一建模为 ReviewIteration。
 *   - PRD 展示由 block tree 驱动，Patch 通过 blockId / sectionId /
 *     materialId 定位。
 *
 * 适用 MVP：
 *   - Lark / Markdown / HTML 导入为 PRDDocument
 *   - 初始扫描生成 PatchSet
 *   - 用户对话生成后续 PatchSet
 *   - accept / reject / discuss
 *   - 图片、会议纪要、评论等进入 Material Library
 *   - 后续预留 design patch / image-model / Figma MCP 执行口子
 *
 * 依赖：
 *   npm install zod
 *
 * ============================================================
 */

import { z } from 'zod';

// ============================================================
// 0. 共享原子类型
// ============================================================

export const SCHEMA_VERSION = '0.3' as const;

type ISODateString = string;
type MarkdownText = string;
type HTMLString = string;

const ZISODate = z.string().datetime({ offset: true });
const ZMarkdown = z.string();
const ZHTML = z.string();

// 允许沿用旧 blk-3-message@a7f3，也允许后续更灵活的 blk-xxx。
const ZBlockId = z.string().regex(/^blk-[a-z0-9-@]+$/i, {
  message: 'Block ID must start with blk-',
});

const ZSectionId = z.string().regex(/^sec-[a-z0-9-]+$/i, {
  message: 'Section ID must start with sec-',
});

const ZDocumentId = z.string().regex(/^doc-[a-z0-9-]+$/i, {
  message: 'Document ID must start with doc-',
});

const ZSessionId = z.string().regex(/^sess-[a-z0-9-]+$/i, {
  message: 'Session ID must start with sess-',
});

const ZIterationId = z.string().regex(/^it-[a-z0-9-]+$/i, {
  message: 'Iteration ID must start with it-',
});

const ZPatchSetId = z.string().regex(/^ps-[a-z0-9-]+$/i, {
  message: 'PatchSet ID must start with ps-',
});

const ZPatchId = z.string().regex(/^p-[a-z0-9-]+$/i, {
  message: 'Patch ID must start with p-',
});

const ZMaterialId = z.string().regex(/^mat-[a-z0-9-]+$/i, {
  message: 'Material ID must start with mat-',
});

const ZAnnotationId = z.string().regex(/^anno-[a-z0-9-]+$/i, {
  message: 'Annotation ID must start with anno-',
});

const ZMarkerId = z.string().regex(/^mk-[a-z0-9-]+$/i, {
  message: 'Marker ID must start with mk-',
});

const ZReviewActionId = z.string().regex(/^act-[a-z0-9-]+$/i, {
  message: 'ReviewAction ID must start with act-',
});

const ZDiscussionId = z.string().regex(/^disc-[a-z0-9-]+$/i, {
  message: 'Discussion ID must start with disc-',
});

const ZPriority = z.enum(['high', 'medium', 'low']);
export type Priority = z.infer<typeof ZPriority>;

const ZMvpStatus = z.enum(['in', 'out', 'in-with-changes', 'pending']);
export type MvpStatus = z.infer<typeof ZMvpStatus>;

const ZLifecycle = z.enum(['active', 'deleted', 'out', 'superseded']);
export type Lifecycle = z.infer<typeof ZLifecycle>;

const ZOrigin = z.enum(['original', 'imported', 'ai-added', 'user-added']);
export type Origin = z.infer<typeof ZOrigin>;

const ZTextRange = z
  .object({
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    /**
     * 可选的原文片段，用于校验 range 是否仍然命中。
     * Range 使用 JavaScript UTF-16 offset，即 string.slice(start, end)。
     * 如果校验失败，优先让模型修复 patch；仍失败则降级人工处理。
     */
    text: z.string().optional(),
  })
  .superRefine((range, ctx) => {
    if (range.end < range.start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: 'TextRange end must be greater than or equal to start',
      });
    }
  });
export type TextRange = z.infer<typeof ZTextRange>;

const ZBBox = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});
export type BBox = z.infer<typeof ZBBox>;

// ============================================================
// 1. Annotation — TBD / note / warning 等挂载信息
// ============================================================

const ZAnnotation = z.object({
  id: ZAnnotationId,
  type: z.enum(['tbd', 'note', 'warning', 'decision']),
  text: z.string(),
  priority: ZPriority.optional(),
  status: z.enum(['open', 'resolved', 'dismissed']).default('open'),
  sourcePatchId: ZPatchId.optional(),
  createdAt: ZISODate.optional(),
});
export type Annotation = z.infer<typeof ZAnnotation>;

// ============================================================
// 2. PRDDocument — 当前可 review / 可 patch 的结构化 PRD
// ============================================================

const ZBlockBase = z.object({
  id: ZBlockId,
  origin: ZOrigin.default('original'),
  lifecycle: ZLifecycle.default('active'),
  sourcePatchId: ZPatchId.optional(),
  replacesBlockId: ZBlockId.optional(),
  sourceHtml: ZHTML.optional(),
  annotations: z.array(ZAnnotation).optional(),
  relatedMaterialIds: z.array(ZMaterialId).optional(),
});

const ZHeadingBlock = ZBlockBase.extend({
  type: z.literal('heading'),
  level: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  text: ZMarkdown,
});

const ZParagraphBlock = ZBlockBase.extend({
  type: z.literal('paragraph'),
  text: ZMarkdown,
});

const ZListItem = z.object({
  id: ZBlockId.optional(),
  text: ZMarkdown,
  checked: z.boolean().optional(),
});

const ZListBlock = ZBlockBase.extend({
  type: z.literal('list'),
  ordered: z.boolean(),
  items: z.array(ZListItem),
});

const ZTableBlock = ZBlockBase.extend({
  type: z.literal('table'),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});

const ZImageBlock = ZBlockBase.extend({
  type: z.literal('image'),
  src: z.string(),
  alt: z.string().optional(),
  caption: z.string().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  source: z.enum(['lark-api', 'clipboard', 'upload', 'pdf-snapshot', 'external']).optional(),
  originalToken: z.string().optional(),
});

const ZCodeBlock = ZBlockBase.extend({
  type: z.literal('code'),
  language: z.string().optional(),
  text: z.string(),
});

const ZQuoteBlock = ZBlockBase.extend({
  type: z.literal('quote'),
  text: ZMarkdown,
  cite: z.string().optional(),
});

const ZDividerBlock = ZBlockBase.extend({
  type: z.literal('divider'),
});

const ZLinkBlock = ZBlockBase.extend({
  type: z.literal('link'),
  url: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  linkType: z.enum(['figma', 'lark', 'jira', 'external', 'unknown']).default('unknown'),
});

const ZAttachmentBlock = ZBlockBase.extend({
  type: z.literal('attachment'),
  fileName: z.string(),
  url: z.string().optional(),
  mimeType: z.string().optional(),
});

const ZPRDBlock = z.discriminatedUnion('type', [
  ZHeadingBlock,
  ZParagraphBlock,
  ZListBlock,
  ZTableBlock,
  ZImageBlock,
  ZCodeBlock,
  ZQuoteBlock,
  ZDividerBlock,
  ZLinkBlock,
  ZAttachmentBlock,
]);
export type PRDBlock = z.infer<typeof ZPRDBlock>;

const ZPRDSection = z.object({
  id: ZSectionId,
  num: z.number().int().positive(),
  title: z.string(),
  mvpStatus: ZMvpStatus.optional(),
  lifecycle: ZLifecycle.default('active'),
  blocks: z.array(ZPRDBlock),
  annotations: z.array(ZAnnotation).optional(),
  relatedMaterialIds: z.array(ZMaterialId).optional(),
});
export type PRDSection = z.infer<typeof ZPRDSection>;

const ZDocumentSource = z.object({
  kind: z.enum(['lark', 'markdown', 'html', 'pdf', 'manual', 'unknown']),
  url: z.string().optional(),
  title: z.string().optional(),
  importedAt: ZISODate.optional(),
  rawMarkdown: ZMarkdown.optional(),
  rawHtml: ZHTML.optional(),
});
export type DocumentSource = z.infer<typeof ZDocumentSource>;

const ZPRDDocument = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: ZDocumentId,
  title: z.string(),
  versionId: z.string(),
  revision: z.number().int().nonnegative().default(0),
  derivedFromDocumentId: ZDocumentId.optional(),
  source: ZDocumentSource.optional(),
  sections: z.array(ZPRDSection),
  appliedPatchIds: z.array(ZPatchId).default([]),
  createdAt: ZISODate.optional(),
  updatedAt: ZISODate.optional(),
});
export type PRDDocument = z.infer<typeof ZPRDDocument>;

// ============================================================
// 3. Material — 评论、会议纪要、图片、Figma link 等材料库
// ============================================================

const ZImageMarker = z.object({
  id: ZMarkerId,
  markerType: z.enum(['delete', 'add', 'modify', 'tbd', 'note']),
  label: z.string(),
  region: ZBBox.optional(),
  linkedPatchIds: z.array(ZPatchId).optional(),
});
export type ImageMarker = z.infer<typeof ZImageMarker>;

const ZMaterialType = z.enum([
  'prd-source',
  'comment',
  'meeting-note',
  'chat-note',
  'verbal-note',
  'design-image',
  'figma-link',
  'pdf',
  'uploaded-file',
  'external-link',
]);
export type MaterialType = z.infer<typeof ZMaterialType>;

const ZMaterialStatus = z.enum(['unlinked', 'linked', 'ignored', 'needs-user-label']);
export type MaterialStatus = z.infer<typeof ZMaterialStatus>;

const ZMaterial = z.object({
  id: ZMaterialId,
  type: ZMaterialType,
  title: z.string(),
  status: ZMaterialStatus.default('unlinked'),
  text: z.string().optional(),
  url: z.string().optional(),
  imageUrl: z.string().optional(),
  fileName: z.string().optional(),
  mimeType: z.string().optional(),
  derivedFromMaterialId: ZMaterialId.optional(),
  sourceMeta: z
    .object({
      larkToken: z.string().optional(),
      figmaNodeId: z.string().optional(),
      capturedAt: ZISODate.optional(),
      addedBy: z.string().optional(),
    })
    .optional(),
  relatedSectionIds: z.array(ZSectionId).optional(),
  relatedBlockIds: z.array(ZBlockId).optional(),
  markers: z.array(ZImageMarker).optional(),
  annotations: z.array(ZAnnotation).optional(),
  createdAt: ZISODate.optional(),
  updatedAt: ZISODate.optional(),
});
export type Material = z.infer<typeof ZMaterial>;

const ZMaterialRequest = z.object({
  id: z.string().regex(/^mr-[a-z0-9-]+$/i),
  requestedType: z.enum(['design-image', 'figma-link', 'comment', 'meeting-note', 'prd-info', 'other']),
  reason: z.string(),
  priority: ZPriority.default('medium'),
  relatedSectionId: ZSectionId.optional(),
  relatedBlockId: ZBlockId.optional(),
  status: z.enum(['open', 'fulfilled', 'dismissed']).default('open'),
  fulfilledByMaterialId: ZMaterialId.optional(),
});
export type MaterialRequest = z.infer<typeof ZMaterialRequest>;

// ============================================================
// 4. Evidence / Affect — Patch 的依据和波及范围
// ============================================================

const ZEvidence = z.object({
  sourceType: z.enum(['prd', 'material', 'user', 'ai', 'decision', 'image']),
  source: z.string(),
  text: z.string().optional(),
  materialId: ZMaterialId.optional(),
  blockId: ZBlockId.optional(),
  sectionId: ZSectionId.optional(),
  patchId: ZPatchId.optional(),
  range: ZTextRange.optional(),
});
export type Evidence = z.infer<typeof ZEvidence>;

const ZAffect = z.object({
  ref: z.string(),
  refType: z.enum(['section', 'block', 'material', 'design', 'tracking', 'external']).optional(),
  refId: z.string().optional(),
  detail: z.string(),
  promptStrategy: z.enum(['pre-emptive', 'on-arrival', 'both']).default('on-arrival'),
});
export type Affect = z.infer<typeof ZAffect>;

// ============================================================
// 5. PatchTarget — Patch 可以改文字、章节、材料、设计区域
// ============================================================

const ZPatchTarget = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text-block'),
    blockId: ZBlockId,
    range: ZTextRange.optional(),
  }),
  z.object({
    kind: z.literal('block'),
    blockId: ZBlockId,
  }),
  z.object({
    kind: z.literal('section'),
    sectionId: ZSectionId,
  }),
  z.object({
    kind: z.literal('document'),
  }),
  z.object({
    kind: z.literal('material'),
    materialId: ZMaterialId,
  }),
  z.object({
    kind: z.literal('design-region'),
    materialId: ZMaterialId,
    region: ZBBox.optional(),
    figmaNodeId: z.string().optional(),
  }),
]);
export type PatchTarget = z.infer<typeof ZPatchTarget>;

// ============================================================
// 6. PatchOperation — 真正怎么改
// ============================================================

const ZPatchExecution = z.object({
  provider: z.enum(['manual', 'figma-mcp', 'image-model', 'codegen']),
  status: z.enum(['not-ready', 'ready', 'running', 'succeeded', 'failed']).default('not-ready'),
  resultMaterialId: ZMaterialId.optional(),
  error: z.string().optional(),
});
export type PatchExecution = z.infer<typeof ZPatchExecution>;

const ZInsertOperation = z.object({
  type: z.literal('insert'),
  position: z.enum(['before', 'after', 'inside', 'end-of-section']),
  content: z.union([ZMarkdown, ZPRDBlock, z.array(ZPRDBlock)]),
});

const ZDeleteOperation = z.object({
  type: z.literal('delete'),
  originalText: z.string().optional(),
  keepAsAnnotation: z.boolean().default(false),
});

const ZReplaceOperation = z.object({
  type: z.literal('replace'),
  originalText: z.string(),
  newText: z.string(),
  replacementBlock: ZPRDBlock.optional(),
});

const ZMoveOperation = z.object({
  type: z.literal('move'),
  to: z.object({
    sectionId: ZSectionId.optional(),
    blockId: ZBlockId.optional(),
    position: z.enum(['before', 'after', 'inside', 'end-of-section']),
  }),
});

const ZMarkTbdOperation = z.object({
  type: z.literal('mark-tbd'),
  question: z.string(),
  priority: ZPriority.default('medium'),
  options: z.array(z.string()).optional(),
});

const ZMarkOutOperation = z.object({
  type: z.literal('mark-out'),
  scope: z.enum(['block', 'section']),
  reason: z.string(),
});

const ZLinkMaterialOperation = z.object({
  type: z.literal('link-material'),
  materialId: ZMaterialId,
  relation: z.enum(['supports', 'conflicts', 'illustrates', 'needs-review', 'source']),
});

const ZAnnotateDesignOperation = z.object({
  type: z.literal('annotate-design'),
  marker: ZImageMarker,
});

const ZModifyDesignOperation = z.object({
  type: z.literal('modify-design'),
  intent: z.string(),
  changeKind: z.enum([
    'remove-element',
    'add-element',
    'change-copy',
    'change-layout',
    'change-state',
    'change-style',
    'prototype-image',
  ]),
  before: z
    .object({
      text: z.string().optional(),
      imageUrl: z.string().optional(),
      figmaNodeId: z.string().optional(),
    })
    .optional(),
  after: z
    .object({
      text: z.string().optional(),
      imageUrl: z.string().optional(),
      description: z.string().optional(),
    })
    .optional(),
  execution: ZPatchExecution.optional(),
});

const ZManualReviewOperation = z.object({
  type: z.literal('manual-review'),
  note: z.string(),
  suggestedAction: z.string().optional(),
});

const ZPatchOperation = z.discriminatedUnion('type', [
  ZInsertOperation,
  ZDeleteOperation,
  ZReplaceOperation,
  ZMoveOperation,
  ZMarkTbdOperation,
  ZMarkOutOperation,
  ZLinkMaterialOperation,
  ZAnnotateDesignOperation,
  ZModifyDesignOperation,
  ZManualReviewOperation,
]);
export type PatchOperation = z.infer<typeof ZPatchOperation>;

// ============================================================
// 7. Patch / PatchSet — AI 推荐的最小可审阅单元
// ============================================================

const ZPatchType = z.enum([
  'insert',
  'delete',
  'replace',
  'move',
  'mark-tbd',
  'mark-out',
  'link-material',
  'annotate-design',
  'modify-design',
  'manual-review',
]);
export type PatchType = z.infer<typeof ZPatchType>;

const ZPatchStatus = z.enum(['pending', 'accepted', 'rejected', 'superseded']);
export type PatchStatus = z.infer<typeof ZPatchStatus>;

const ZPatch = z
  .object({
    id: ZPatchId,
    iterationId: ZIterationId,
    type: ZPatchType,
    target: ZPatchTarget,
    title: z.string().max(80),
    reason: z.string(),
    operation: ZPatchOperation,
    evidence: z.array(ZEvidence).min(1, {
      message: 'Patch must include at least one evidence item',
    }),
    affects: z.array(ZAffect).optional(),
    confidence: z.number().min(0).max(1).optional(),
    status: ZPatchStatus.default('pending'),
    supersedesPatchIds: z.array(ZPatchId).optional(),
    replacedByPatchIds: z.array(ZPatchId).optional(),
    createdAt: ZISODate.optional(),
  })
  .superRefine((patch, ctx) => {
    if (patch.type !== patch.operation.type) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['operation', 'type'],
        message: `Patch type (${patch.type}) must match operation.type (${patch.operation.type})`,
      });
    }
  });
export type Patch = z.infer<typeof ZPatch>;

const ZPatchSet = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: ZPatchSetId,
  iterationId: ZIterationId,
  baseDocumentId: ZDocumentId,
  baseDocumentRevision: z.number().int().nonnegative(),
  summary: z.string(),
  patches: z.array(ZPatch),
  materialRequests: z.array(ZMaterialRequest).optional(),
  generatedAt: ZISODate.optional(),
  model: z.string().optional(),
});
export type PatchSet = z.infer<typeof ZPatchSet>;

// ============================================================
// 8. PatchDiscussion / ReviewAction — discuss 与操作审计
// ============================================================

const ZPatchDiscussion = z.object({
  id: ZDiscussionId,
  patchId: ZPatchId,
  iterationId: ZIterationId.optional(),
  role: z.enum(['user', 'assistant', 'system']).default('user'),
  authorId: z.string().optional(),
  message: z.string(),
  status: z.enum(['open', 'resolved', 'dismissed']).default('open'),
  resolvedByActionId: ZReviewActionId.optional(),
  createdAt: ZISODate.optional(),
});
export type PatchDiscussion = z.infer<typeof ZPatchDiscussion>;

const ZReviewActionType = z.enum([
  'accept',
  'reject',
  'discuss',
  'undo',
  'redo',
  'supersede',
  'apply',
  'repair-request',
]);
export type ReviewActionType = z.infer<typeof ZReviewActionType>;

const ZReviewAction = z
  .object({
    id: ZReviewActionId,
    type: ZReviewActionType,
    patchId: ZPatchId.optional(),
    patchIds: z.array(ZPatchId).optional(),
    iterationId: ZIterationId.optional(),
    previousStatus: ZPatchStatus.optional(),
    nextStatus: ZPatchStatus.optional(),
    discussionId: ZDiscussionId.optional(),
    note: z.string().optional(),
    actorId: z.string().optional(),
    createdAt: ZISODate.optional(),
  })
  .superRefine((action, ctx) => {
    const hasPatchRef = Boolean(action.patchId || action.patchIds?.length);

    if (['accept', 'reject', 'supersede', 'apply', 'repair-request'].includes(action.type) && !hasPatchRef) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['patchId'],
        message: `${action.type} action must reference at least one patch`,
      });
    }

    if (action.type === 'discuss' && !action.discussionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discussionId'],
        message: 'Discuss action must reference a PatchDiscussion',
      });
    }
  });
export type ReviewAction = z.infer<typeof ZReviewAction>;

// ============================================================
// 9. ReviewIteration / ReviewSession — 多轮 patch loop
// ============================================================

const ZIterationSource = z.enum([
  'initial-scan',
  'user-chat',
  'material-added',
  'retriage',
  'repair',
]);
export type IterationSource = z.infer<typeof ZIterationSource>;

const ZIterationStatus = z.enum([
  'planning',
  'ready-for-review',
  'partially-applied',
  'applied',
  'discarded',
  'failed',
]);
export type IterationStatus = z.infer<typeof ZIterationStatus>;

const ZReviewIteration = z.object({
  id: ZIterationId,
  sessionId: ZSessionId,
  source: ZIterationSource,
  userIntent: z.string(),
  aiUnderstanding: z.string().optional(),
  baseDocumentId: ZDocumentId,
  baseDocumentRevision: z.number().int().nonnegative(),
  patchSetId: ZPatchSetId.optional(),
  materialIds: z.array(ZMaterialId).optional(),
  parentIterationId: ZIterationId.optional(),
  repairOfIterationId: ZIterationId.optional(),
  repairAttempt: z.number().int().nonnegative().optional(),
  status: ZIterationStatus.default('planning'),
  createdAt: ZISODate.optional(),
});
export type ReviewIteration = z.infer<typeof ZReviewIteration>;

const ZReviewSessionStatus = z.enum(['active', 'completed', 'archived']);
export type ReviewSessionStatus = z.infer<typeof ZReviewSessionStatus>;

const ZReviewSession = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: ZSessionId,
  title: z.string(),
  status: ZReviewSessionStatus.default('active'),
  originalDocument: ZPRDDocument,
  currentDocument: ZPRDDocument,
  materials: z.array(ZMaterial).default([]),
  iterations: z.array(ZReviewIteration).default([]),
  patchSets: z.array(ZPatchSet).default([]),
  discussions: z.array(ZPatchDiscussion).default([]),
  reviewActions: z.array(ZReviewAction).default([]),
  createdAt: ZISODate.optional(),
  updatedAt: ZISODate.optional(),
  reviewerId: z.string().optional(),
});
export type ReviewSession = z.infer<typeof ZReviewSession>;

// ============================================================
// 10. 导出所有 Zod schemas
// ============================================================

export const Schemas = {
  Annotation: ZAnnotation,
  PRDBlock: ZPRDBlock,
  PRDSection: ZPRDSection,
  PRDDocument: ZPRDDocument,
  Material: ZMaterial,
  MaterialRequest: ZMaterialRequest,
  Evidence: ZEvidence,
  Affect: ZAffect,
  PatchTarget: ZPatchTarget,
  PatchOperation: ZPatchOperation,
  Patch: ZPatch,
  PatchSet: ZPatchSet,
  PatchDiscussion: ZPatchDiscussion,
  ReviewAction: ZReviewAction,
  ReviewIteration: ZReviewIteration,
  ReviewSession: ZReviewSession,
};

// ============================================================
// 11. Parse helpers
// ============================================================

export function parsePRDDocument(data: unknown): PRDDocument {
  return ZPRDDocument.parse(data);
}

export function parsePatch(data: unknown): Patch {
  return ZPatch.parse(data);
}

export function parsePatchSet(data: unknown): PatchSet {
  return ZPatchSet.parse(data);
}

export function parsePatchDiscussion(data: unknown): PatchDiscussion {
  return ZPatchDiscussion.parse(data);
}

export function parseReviewAction(data: unknown): ReviewAction {
  return ZReviewAction.parse(data);
}

export function parseReviewIteration(data: unknown): ReviewIteration {
  return ZReviewIteration.parse(data);
}

export function parseReviewSession(data: unknown): ReviewSession {
  return ZReviewSession.parse(data);
}

export function safeParsePatchSet(data: unknown) {
  return ZPatchSet.safeParse(data);
}

// ============================================================
// 12. Bundle / reference validation helpers
// ============================================================

export function collectDocumentRefs(document: PRDDocument) {
  const sectionIds = new Set<string>();
  const blockIds = new Set<string>();

  for (const section of document.sections) {
    sectionIds.add(section.id);
    for (const block of section.blocks) {
      blockIds.add(block.id);
      if (block.type === 'list') {
        for (const item of block.items) {
          if (item.id) blockIds.add(item.id);
        }
      }
    }
  }

  return { sectionIds, blockIds };
}

function getBlockText(block: PRDBlock): string | undefined {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'code':
    case 'quote':
      return block.text;
    case 'list':
      return block.items.map((item) => item.text).join('\n');
    case 'table':
      return [block.headers, ...block.rows].map((row) => row.join('\t')).join('\n');
    case 'image':
      return [block.alt, block.caption].filter(Boolean).join('\n');
    case 'link':
      return [block.title, block.description, block.url].filter(Boolean).join('\n');
    case 'attachment':
      return block.fileName;
    case 'divider':
      return undefined;
  }
}

function getTextByBlockId(document: PRDDocument, blockId: string): string | undefined {
  for (const section of document.sections) {
    for (const block of section.blocks) {
      if (block.id === blockId) return getBlockText(block);
      if (block.type === 'list') {
        const item = block.items.find((candidate) => candidate.id === blockId);
        if (item) return item.text;
      }
    }
  }

  return undefined;
}

export function validatePatchBusinessRules(patch: Patch, document: PRDDocument): string[] {
  const errors: string[] = [];
  const targetKind = patch.target.kind;
  const op = patch.operation;
  const prefix = `Patch ${patch.id}`;

  if (targetKind === 'text-block') {
    const text = getTextByBlockId(document, patch.target.blockId);
    const range = patch.target.range;

    if (text === undefined) {
      errors.push(`${prefix} uses text-block target on a non-text block: ${patch.target.blockId}`);
    }

    if ((op.type === 'delete' || op.type === 'replace') && !range) {
      errors.push(`${prefix} ${op.type} on text-block must include target.range`);
    }

    if (text !== undefined && range) {
      if (range.end > text.length) {
        errors.push(`${prefix} range exceeds target text length: ${patch.target.blockId}`);
      } else {
        const actual = text.slice(range.start, range.end);
        if (range.text !== undefined && range.text !== actual) {
          errors.push(`${prefix} range.text does not match target text slice`);
        }
        if (op.type === 'replace' && op.originalText !== actual) {
          errors.push(`${prefix} replace.originalText does not match target text slice`);
        }
      }
    }
  }

  switch (op.type) {
    case 'insert':
      if (targetKind === 'block' && !['before', 'after'].includes(op.position)) {
        errors.push(`${prefix} insert on block only supports before/after`);
      } else if (targetKind === 'section' && !['inside', 'end-of-section'].includes(op.position)) {
        errors.push(`${prefix} insert on section only supports inside/end-of-section`);
      } else if (!['block', 'section'].includes(targetKind)) {
        errors.push(`${prefix} insert target must be block or section`);
      }
      break;
    case 'delete':
    case 'replace':
      if (!['block', 'text-block'].includes(targetKind)) {
        errors.push(`${prefix} ${op.type} target must be block or text-block`);
      }
      break;
    case 'move':
      if (targetKind !== 'block') {
        errors.push(`${prefix} move target must be block`);
      }
      if (!op.to.sectionId && !op.to.blockId) {
        errors.push(`${prefix} move must include operation.to.sectionId or operation.to.blockId`);
      }
      break;
    case 'mark-tbd':
      if (!['block', 'text-block', 'section', 'document'].includes(targetKind)) {
        errors.push(`${prefix} mark-tbd target must be block, text-block, section, or document`);
      }
      break;
    case 'mark-out':
      if (!['block', 'section'].includes(targetKind)) {
        errors.push(`${prefix} mark-out target must be block or section`);
      }
      if ((targetKind === 'block' || targetKind === 'section') && op.scope !== targetKind) {
        errors.push(`${prefix} mark-out scope must match target kind`);
      }
      break;
    case 'link-material':
      if (!['block', 'section', 'document'].includes(targetKind)) {
        errors.push(`${prefix} link-material target must be block, section, or document`);
      }
      break;
    case 'annotate-design':
    case 'modify-design':
      if (!['material', 'design-region'].includes(targetKind)) {
        errors.push(`${prefix} ${op.type} target must be material or design-region`);
      }
      break;
    case 'manual-review':
      break;
  }

  return errors;
}

export function validatePatchSetRefs(
  patchSet: PatchSet,
  document: PRDDocument,
  materials: Material[] = []
): string[] {
  const errors: string[] = [];
  const { sectionIds, blockIds } = collectDocumentRefs(document);
  const materialIds = new Set(materials.map((m) => m.id));
  const patchIds = new Set<string>();

  if (patchSet.baseDocumentId !== document.id) {
    errors.push(`PatchSet ${patchSet.id} baseDocumentId does not match document: ${patchSet.baseDocumentId}`);
  }

  if (patchSet.baseDocumentRevision !== document.revision) {
    errors.push(
      `PatchSet ${patchSet.id} baseDocumentRevision does not match document revision: ${patchSet.baseDocumentRevision}`
    );
  }

  for (const patch of patchSet.patches) {
    if (patchIds.has(patch.id)) {
      errors.push(`PatchSet ${patchSet.id} contains duplicate patch id: ${patch.id}`);
    }
    patchIds.add(patch.id);

    if (patch.iterationId !== patchSet.iterationId) {
      errors.push(`Patch ${patch.id} iterationId does not match PatchSet ${patchSet.id}`);
    }
  }

  for (const patch of patchSet.patches) {
    switch (patch.target.kind) {
      case 'text-block':
      case 'block':
        if (!blockIds.has(patch.target.blockId)) {
          errors.push(`Patch ${patch.id} references unknown block: ${patch.target.blockId}`);
        }
        break;
      case 'section':
        if (!sectionIds.has(patch.target.sectionId)) {
          errors.push(`Patch ${patch.id} references unknown section: ${patch.target.sectionId}`);
        }
        break;
      case 'material':
      case 'design-region':
        if (!materialIds.has(patch.target.materialId)) {
          errors.push(`Patch ${patch.id} references unknown material: ${patch.target.materialId}`);
        }
        break;
      case 'document':
        break;
    }

    if (patch.operation.type === 'link-material') {
      if (!materialIds.has(patch.operation.materialId)) {
        errors.push(`Patch ${patch.id} links unknown material: ${patch.operation.materialId}`);
      }
    }

    if (patch.operation.type === 'modify-design' && patch.operation.execution?.resultMaterialId) {
      if (!materialIds.has(patch.operation.execution.resultMaterialId)) {
        errors.push(`Patch ${patch.id} modify-design result references unknown material`);
      }
    }

    if (patch.operation.type === 'annotate-design') {
      for (const linkedPatchId of patch.operation.marker.linkedPatchIds ?? []) {
        if (!patchIds.has(linkedPatchId)) {
          errors.push(`Patch ${patch.id} marker links unknown patch: ${linkedPatchId}`);
        }
      }
    }

    for (const evidence of patch.evidence) {
      if (evidence.blockId && !blockIds.has(evidence.blockId)) {
        errors.push(`Patch ${patch.id} evidence references unknown block: ${evidence.blockId}`);
      }
      if (evidence.sectionId && !sectionIds.has(evidence.sectionId)) {
        errors.push(`Patch ${patch.id} evidence references unknown section: ${evidence.sectionId}`);
      }
      if (evidence.materialId && !materialIds.has(evidence.materialId)) {
        errors.push(`Patch ${patch.id} evidence references unknown material: ${evidence.materialId}`);
      }
    }

    for (const affect of patch.affects ?? []) {
      if (affect.refType === 'block' && affect.refId && !blockIds.has(affect.refId)) {
        errors.push(`Patch ${patch.id} affect references unknown block: ${affect.refId}`);
      }
      if (affect.refType === 'section' && affect.refId && !sectionIds.has(affect.refId)) {
        errors.push(`Patch ${patch.id} affect references unknown section: ${affect.refId}`);
      }
      if (affect.refType === 'material' && affect.refId && !materialIds.has(affect.refId)) {
        errors.push(`Patch ${patch.id} affect references unknown material: ${affect.refId}`);
      }
    }

    errors.push(...validatePatchBusinessRules(patch, document));
  }

  for (const request of patchSet.materialRequests ?? []) {
    if (request.relatedSectionId && !sectionIds.has(request.relatedSectionId)) {
      errors.push(`MaterialRequest ${request.id} references unknown section: ${request.relatedSectionId}`);
    }
    if (request.relatedBlockId && !blockIds.has(request.relatedBlockId)) {
      errors.push(`MaterialRequest ${request.id} references unknown block: ${request.relatedBlockId}`);
    }
    if (request.fulfilledByMaterialId && !materialIds.has(request.fulfilledByMaterialId)) {
      errors.push(`MaterialRequest ${request.id} fulfilledByMaterialId references unknown material`);
    }
  }

  return errors;
}

export function validateReviewSessionHistoryRefs(session: ReviewSession): string[] {
  const errors: string[] = [];
  const patchIds = new Set<string>();
  const discussionIds = new Set<string>();
  const iterationIds = new Set(session.iterations.map((iteration) => iteration.id));

  for (const patchSet of session.patchSets) {
    for (const patch of patchSet.patches) {
      patchIds.add(patch.id);
    }
  }

  for (const discussion of session.discussions) {
    if (discussionIds.has(discussion.id)) {
      errors.push(`ReviewSession ${session.id} contains duplicate discussion id: ${discussion.id}`);
    }
    discussionIds.add(discussion.id);

    if (!patchIds.has(discussion.patchId)) {
      errors.push(`Discussion ${discussion.id} references unknown patch: ${discussion.patchId}`);
    }
    if (discussion.iterationId && !iterationIds.has(discussion.iterationId)) {
      errors.push(`Discussion ${discussion.id} references unknown iteration: ${discussion.iterationId}`);
    }
  }

  for (const action of session.reviewActions) {
    if (action.discussionId && !discussionIds.has(action.discussionId)) {
      errors.push(`ReviewAction ${action.id} references unknown discussion: ${action.discussionId}`);
    }
    if (action.iterationId && !iterationIds.has(action.iterationId)) {
      errors.push(`ReviewAction ${action.id} references unknown iteration: ${action.iterationId}`);
    }
    if (action.patchId && !patchIds.has(action.patchId)) {
      errors.push(`ReviewAction ${action.id} references unknown patch: ${action.patchId}`);
    }
    for (const patchId of action.patchIds ?? []) {
      if (!patchIds.has(patchId)) {
        errors.push(`ReviewAction ${action.id} references unknown patch: ${patchId}`);
      }
    }
  }

  for (const material of session.materials) {
    for (const marker of material.markers ?? []) {
      for (const patchId of marker.linkedPatchIds ?? []) {
        if (!patchIds.has(patchId)) {
          errors.push(`Material ${material.id} marker ${marker.id} references unknown patch: ${patchId}`);
        }
      }
    }
  }

  return errors;
}

// ============================================================
// 13. ID helpers
// ============================================================

function shortHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h) ^ input.charCodeAt(i);
  }
  return (h >>> 0).toString(36).padStart(6, '0').slice(0, 4);
}

function slugify(text: string, fallback = 'item'): string {
  const ascii = text
    .toLowerCase()
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return ascii || fallback;
}

export function generateDocumentId(title: string): string {
  return `doc-${slugify(title, 'prd')}-${shortHash(title)}`;
}

export function generateSectionId(num: number): string {
  return `sec-${num}`;
}

export function generateBlockId(
  sectionNum: number,
  textForSlug: string,
  contentForHash: string
): string {
  const slug = slugify(textForSlug, 'block');
  const hash = shortHash(`${sectionNum}-${slug}-${contentForHash}`);
  return `blk-${sectionNum}-${slug}@${hash}`;
}

export function generatePatchId(iterationId: string, title: string, index: number): string {
  return `p-${slugify(iterationId.replace(/^it-/, ''), 'it')}-${index}-${shortHash(title)}`;
}

// ============================================================
// 14. Empty factories
// ============================================================

export function createEmptyPRDDocument(title: string): PRDDocument {
  const now = new Date().toISOString();
  const id = generateDocumentId(title);
  return {
    schemaVersion: SCHEMA_VERSION,
    id,
    title,
    versionId: 'v0',
    revision: 0,
    sections: [],
    appliedPatchIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createReviewSession(title: string, originalDocument: PRDDocument): ReviewSession {
  const now = new Date().toISOString();
  const currentDocument: PRDDocument = {
    ...originalDocument,
    id: `${originalDocument.id}-current`,
    derivedFromDocumentId: originalDocument.id,
    versionId: 'current-v0',
    revision: 0,
    appliedPatchIds: [],
    updatedAt: now,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    id: `sess-${slugify(title, 'session')}-${shortHash(`${title}-${now}`)}`,
    title,
    status: 'active',
    originalDocument,
    currentDocument,
    materials: [],
    iterations: [],
    patchSets: [],
    discussions: [],
    reviewActions: [],
    createdAt: now,
    updatedAt: now,
  };
}

// ============================================================
// 文件结束
// ============================================================
