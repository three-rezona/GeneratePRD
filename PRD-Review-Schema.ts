/**
 * ============================================================
 * PRD Review 工具 · 数据契约 (v0.2)
 * ============================================================
 *
 * 用途：定义 AI 输出和 UI 渲染之间的数据格式契约，
 *      保证 AI 生成的 JSON 能稳定 mount 到 UI 组件树上。
 *
 * 4 份 AI 产出（批量不可变 · 单点可改）+ 1 份用户状态（可变）：
 *   1. PRDDocument         — 结构化 PRD 内容树
 *   2. SectionChanges      — 段内变更集合（c1..cN）
 *   3. GlobalChanges       — 全局变更集合（g1..gN）
 *   4. DesignAnnotations   — 设计图标注
 *   5. ReviewState         — 用户操作产生的运行时状态（存 IndexedDB）
 *
 * v0.2 变更（详见 PRD-Review-Schema-CHANGELOG.md）：
 *   - 新增 ImageBlock：PRD 正文内嵌图片
 *   - Change 增加 origin / archivedReason / replacedBy / cascadePolicy
 *   - ChangeStatus 新增 'archived' 状态
 *   - SectionChanges 增加 retriageHistory 重新分诊历史
 *   - Affect 增加 promptStrategy 跨段波及提示策略
 *
 * 设计原则：
 *   - 关注点分离：5 份数据各自独立，通过 ID 互相引用，不嵌入
 *   - block ID 策略 C：路径 + 短哈希 (`blk-3-message@a7f3`)，
 *     既人类可读又稳定
 *   - PRD 原文保留 HTML 仅用于审计追溯，AI 处理基于 Markdown
 *   - 所有 schema 用 Zod 做 runtime 验证
 *   - AI 产物批量不可变 · 单点可改：4 个修改入口（单点讨论 /
 *     段内重新分诊 / 全局重新分诊 / 用户手动新增）
 *
 * 依赖：
 *   npm install zod
 *   npm install idb         (IndexedDB 包装，可选)
 *
 * ============================================================
 */

import { z } from 'zod';

// ============================================================
// 0. 共享原子类型
// ============================================================

type ISODateString = string; // "2026-05-21T08:30:00Z"
type MarkdownText = string; // GFM 子集；inline 用 **bold** / `code` / [link](url)
type HTMLString = string; // 原始 HTML，仅审计用

const ZISODate = z.string().datetime({ offset: true });
const ZMarkdown = z.string();
const ZHTML = z.string();

// 块 ID 格式：`blk-{sectionNum}-{slug}@{hash4}`
// 例：blk-3-message@a7f3
const BLOCK_ID_REGEX = /^blk-\d+(-[a-z0-9-]+)?@[a-z0-9]{4}$/;
const ZBlockId = z.string().regex(BLOCK_ID_REGEX, {
  message: 'Block ID must match pattern blk-{n}-{slug}@{hash4}',
});

// 段 ID 格式：`sec-{num}`
const SECTION_ID_REGEX = /^sec-\d+$/;
const ZSectionId = z.string().regex(SECTION_ID_REGEX);

// 变更 ID 格式：段内变更 `c{n}`，全局变更 `g{n}`
const ZChangeId = z.string().regex(/^c\d+$/);
const ZGlobalChangeId = z.string().regex(/^g\d+$/);
const ZAnyChangeId = z.union([ZChangeId, ZGlobalChangeId]);

// 设计标注 ID
const ZDesignAnnoId = z.string().regex(/^design-anno-[a-z0-9-]+$/);
const ZMarkerId = z.string().regex(/^M\d+$/);

// 优先级
const ZPriority = z.enum(['high', 'medium', 'low']);
type Priority = z.infer<typeof ZPriority>;

// MVP 状态
const ZMvpStatus = z.enum(['in', 'out', 'in-with-changes', 'pending']);
type MvpStatus = z.infer<typeof ZMvpStatus>;

// ============================================================
// 1. PRDDocument — 结构化 PRD 内容
// ============================================================

/**
 * PRDDocument 是 AI 解析 PRD 后的结构化树。
 * UI 主区按这棵树渲染，变更通过 block.id 挂载。
 */
const ZPRDMeta = z.object({
  id: z.string(), // "rezo-coin-1.0"
  title: z.string(),
  version: z.string(),
  sourceUrl: z.string().url().optional(),
  sourceType: z.enum(['feishu', 'notion', 'gdoc', 'markdown', 'manual']).optional(),
  lastUpdated: ZISODate,
  authors: z.array(z.string()).optional(),
  /**
   * 辅助材料（B 类）的来源声明，用于追溯依据。
   * AI 解析时收集到的会议纪要、评论、口头描述等。
   */
  auxiliaryMaterials: z
    .array(
      z.object({
        type: z.enum(['meeting-note', 'comment', 'verbal', 'email', 'chat']),
        label: z.string(), // "5/9 会议纪要"
        sourceUrl: z.string().optional(),
        capturedAt: ZISODate.optional(),
      })
    )
    .optional(),
});
type PRDMeta = z.infer<typeof ZPRDMeta>;

// ---- PRDBlock 定义（discriminated union）----

const ZBaseBlock = z.object({
  id: ZBlockId,
  parentId: ZBlockId.optional(),
  /**
   * 副留底：原始 HTML 片段，仅用于审计/还原。
   * AI 不读取此字段，UI 渲染也不依赖此字段。
   */
  sourceHtml: ZHTML.optional(),
});

const ZParagraphBlock = ZBaseBlock.extend({
  type: z.literal('paragraph'),
  text: ZMarkdown,
});

const ZHeadingBlock = ZBaseBlock.extend({
  type: z.literal('heading'),
  level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  text: ZMarkdown,
});

// ListItem 是 ListBlock 的子单元，自身可以有子 blocks（嵌套列表 / 段落）
const ZListItem: z.ZodType<ListItem> = z.lazy(() =>
  ZBaseBlock.extend({
    text: ZMarkdown,
    children: z.array(ZPRDBlock).optional(),
  })
);

const ZListBlock = ZBaseBlock.extend({
  type: z.literal('list'),
  ordered: z.boolean(),
  items: z.array(ZListItem),
});

const ZTableBlock = ZBaseBlock.extend({
  type: z.literal('table'),
  headers: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});

const ZCodeBlock = ZBaseBlock.extend({
  type: z.literal('code'),
  language: z.string().optional(),
  text: z.string(),
});

const ZImageBlock = ZBaseBlock.extend({
  type: z.literal('image'),
  src: z.string(), // 图片 URL（CDN 或 data URI）
  alt: z.string(), // 文字描述（无障碍 + AI 推断变更时用作上下文）
  caption: z.string().optional(), // 图注
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  /**
   * 图片在 PRD 原文中的位置元信息
   * - embedded: true 表示图片直接 embed 进 PRD（如飞书云文档内嵌）
   * - embedded: false 表示是外链
   */
  sourceRef: z
    .object({
      page: z.number().int().positive().optional(),
      embedded: z.boolean(),
    })
    .optional(),
});

const ZPRDBlock: z.ZodType<PRDBlock> = z.lazy(() =>
  z.discriminatedUnion('type', [
    ZParagraphBlock,
    ZHeadingBlock,
    ZListBlock,
    ZTableBlock,
    ZCodeBlock,
    ZImageBlock,
  ])
);

// 这些 type 必须显式声明，因为 Zod 的 lazy 递归推导不出
interface BaseBlock {
  id: string;
  parentId?: string;
  sourceHtml?: HTMLString;
}
interface ParagraphBlock extends BaseBlock {
  type: 'paragraph';
  text: MarkdownText;
}
interface HeadingBlock extends BaseBlock {
  type: 'heading';
  level: 2 | 3 | 4;
  text: MarkdownText;
}
interface ListItem extends BaseBlock {
  text: MarkdownText;
  children?: PRDBlock[];
}
interface ListBlock extends BaseBlock {
  type: 'list';
  ordered: boolean;
  items: ListItem[];
}
interface TableBlock extends BaseBlock {
  type: 'table';
  headers: string[];
  rows: string[][];
}
interface CodeBlock extends BaseBlock {
  type: 'code';
  language?: string;
  text: string;
}
interface ImageBlock extends BaseBlock {
  type: 'image';
  src: string;
  alt: string;
  caption?: string;
  width?: number;
  height?: number;
  sourceRef?: { page?: number; embedded: boolean };
}
export type PRDBlock =
  | ParagraphBlock
  | HeadingBlock
  | ListBlock
  | TableBlock
  | CodeBlock
  | ImageBlock;

const ZPRDSection = z.object({
  id: ZSectionId,
  num: z.number().int().positive(),
  title: z.string(),
  blocks: z.array(ZPRDBlock),
  mvpStatus: ZMvpStatus.optional(),
  /**
   * 原 PRD 中的字符范围（可选），用于"跳回原文"功能。
   */
  prdRange: z
    .object({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative(),
    })
    .optional(),
});
type PRDSection = z.infer<typeof ZPRDSection>;

const ZPRDDocument = z.object({
  schemaVersion: z.literal('0.1'),
  meta: ZPRDMeta,
  sections: z.array(ZPRDSection),
});
export type PRDDocument = z.infer<typeof ZPRDDocument>;

// ============================================================
// 2. Quote & Affect（被 changes 复用）
// ============================================================

const ZQuoteSourceType = z.enum(['user', 'comment', 'meeting', 'prd', 'ai']);
const ZQuote = z.object({
  source: z.string(), // "PRD 评论 · Neo Yin · 5/12 16:13"
  sourceType: ZQuoteSourceType,
  text: z.string(), // 原文（一字不改）
  /**
   * 原文如果有富格式，可保留 HTML 片段用于渲染。
   * 同 PRD block 的 sourceHtml，不影响 AI 处理。
   */
  sourceHtml: ZHTML.optional(),
  link: z.string().url().optional(), // 跳回原始来源
});
export type Quote = z.infer<typeof ZQuote>;

const ZAffectRefType = z.enum(['section', 'block', 'design', 'tracking', 'external']);
const ZAffectPromptStrategy = z.enum(['pre-emptive', 'on-arrival', 'both']);
const ZAffect = z.object({
  ref: z.string(), // 人类可读："设计图·打赏面板"
  refType: ZAffectRefType.optional(),
  refId: z.string().optional(), // 指向具体 sectionId/blockId/designAnnoId
  detail: z.string(), // "Message 输入区域 (M1)"
  /**
   * 提示策略：什么时候提醒用户"这个变更可能影响 ref"
   * - pre-emptive: 用户 accept 当前 change 时立即弹"可能影响 X"
   * - on-arrival: 用户到达被波及的段时才弹"由于已决定 Y，这里建议 Z"
   * - both: 双重提示（前置 + 到达时）
   * 缺省时由 UI 默认为 'on-arrival'
   */
  promptStrategy: ZAffectPromptStrategy.optional(),
});
export type Affect = z.infer<typeof ZAffect>;

// ============================================================
// 3. Change — 段内变更
// ============================================================

const ZChangeType = z.enum(['delete', 'add', 'modify', 'move', 'tbd']);
export type ChangeType = z.infer<typeof ZChangeType>;

// ---- Payload 按 type 区分 ----

const ZDeletePayload = z.object({ type: z.literal('delete') });

const ZAddPayload = z.object({
  type: z.literal('add'),
  content: z.union([ZPRDBlock, z.string()]), // 块或 markdown
});

const ZModifyPayload = z.object({
  type: z.literal('modify'),
  oldContent: ZMarkdown,
  newContent: ZMarkdown,
});

const ZMovePayload = z.object({
  type: z.literal('move'),
  toPosition: z.object({
    sectionId: ZSectionId,
    afterBlockId: ZBlockId.optional(), // 移动到哪个 block 之后
    asNewBlock: z.boolean(), // 是新建一个 block 还是合并进现有 block
  }),
});

const ZTbdPayload = z.object({
  type: z.literal('tbd'),
  question: z.string().optional(), // 待澄清的问题描述
  options: z.array(z.string()).optional(), // 可选答案（用户选一个 → AI 重新生成 change）
});

const ZChangePayload = z.discriminatedUnion('type', [
  ZDeletePayload,
  ZAddPayload,
  ZModifyPayload,
  ZMovePayload,
  ZTbdPayload,
]);
export type ChangePayload = z.infer<typeof ZChangePayload>;

// ---- target ----

const ZTargetPosition = z.enum(['before', 'after', 'replace', 'inside']);
const ZChangeTarget = z.object({
  blockId: ZBlockId, // 目标 block
  position: ZTargetPosition.optional(), // add 用 before/after/inside
});

// ---- Change ----

const ZChangeOrigin = z.enum(['ai-initial', 'ai-regenerated', 'user-added']);
const ZCascadePolicy = z.enum(['silent', 'prompt', 'auto-undo']);

const ZChange = z.object({
  id: ZChangeId,
  sectionId: ZSectionId,
  type: ZChangeType,
  priority: ZPriority,
  label: z.string().max(40), // 简短定位标识，"留言段"
  target: ZChangeTarget,
  payload: ZChangePayload,
  quotes: z.array(ZQuote).min(1, {
    message: '每个 change 必须至少有 1 条原文依据',
  }),
  affects: z.array(ZAffect).optional(),
  dependsOn: ZChangeId.optional(), // 跨变更依赖

  /**
   * 变更生命周期相关字段（v0.2+）
   */
  /** 变更来源：AI 首次产出 / AI 重新分诊 / 用户手动新增 */
  origin: ZChangeOrigin.default('ai-initial'),
  /** 当 status='archived' 时，记录归档原因（如"用户重新分诊，拆分为更细粒度"） */
  archivedReason: z.string().optional(),
  /** 当被重新分诊替换时，记录新生成的 change ID 列表，便于追溯 */
  replacedBy: z.array(ZChangeId).optional(),
  /**
   * 依赖关系的连带处理策略
   * - silent: 不做任何提示
   * - prompt: dependsOn 的 change 状态变化时，弹窗询问是否连带
   * - auto-undo: 自动连带 undo（强依赖）
   * 缺省时由 UI 默认为 'prompt'
   */
  cascadePolicy: ZCascadePolicy.optional(),
});
export type Change = z.infer<typeof ZChange>;

/**
 * 重新分诊的历史记录
 * 每次用户对某段做"重新分诊"操作（拆得更细、合并、调整策略）时，新增一条
 */
const ZRetriageRecord = z.object({
  id: z.string(),
  timestamp: ZISODate,
  userInstruction: z.string(), // 用户给 AI 的指令，如"拆得太粗了，按 UI 元素粒度拆"
  archivedChangeIds: z.array(ZChangeId), // 被归档的旧 change IDs
  newChangeIds: z.array(ZChangeId), // 新生成的 change IDs
});
export type RetriageRecord = z.infer<typeof ZRetriageRecord>;

const ZSectionChanges = z.object({
  schemaVersion: z.literal('0.1'),
  prdId: z.string(),
  sectionId: ZSectionId,
  generatedAt: ZISODate,
  changes: z.array(ZChange),
  /**
   * 重新分诊历史（v0.2+）。被归档的 change 仍保留在 changes 数组中
   * （status='archived'），通过这个数组可以查询"谁被谁替换了"
   */
  retriageHistory: z.array(ZRetriageRecord).optional(),
});
export type SectionChanges = z.infer<typeof ZSectionChanges>;

// ============================================================
// 4. GlobalChange — 全局变更（整章 OUT / 新增章节 / 跨段）
// ============================================================

const ZGlobalScope = z.enum(['section-out', 'new-section', 'cross-section']);
export type GlobalScope = z.infer<typeof ZGlobalScope>;

const ZSectionOutTarget = z.object({
  kind: z.literal('section'),
  sectionId: ZSectionId,
  sectionNum: z.number().int().positive(),
  sectionTitle: z.string(),
});

const ZNewSectionTarget = z.object({
  kind: z.literal('new-section'),
  suggestedAfter: z.number().int().positive().optional(),
  suggestedTitle: z.string(),
  suggestedBlocks: z.array(ZPRDBlock).optional(),
});

const ZCrossSectionTarget = z.object({
  kind: z.literal('cross'),
  affectedSections: z.array(ZSectionId),
});

const ZGlobalTarget = z.discriminatedUnion('kind', [
  ZSectionOutTarget,
  ZNewSectionTarget,
  ZCrossSectionTarget,
]);

const ZGlobalChange = z.object({
  id: ZGlobalChangeId,
  scope: ZGlobalScope,
  type: ZChangeType,
  priority: ZPriority,
  label: z.string().max(60),
  target: ZGlobalTarget,
  payload: ZChangePayload,
  quotes: z.array(ZQuote).min(1),
  affects: z.array(ZAffect).optional(),
  dependsOn: ZGlobalChangeId.optional(),
});
export type GlobalChange = z.infer<typeof ZGlobalChange>;

const ZGlobalChanges = z.object({
  schemaVersion: z.literal('0.1'),
  prdId: z.string(),
  generatedAt: ZISODate,
  changes: z.array(ZGlobalChange),
});
export type GlobalChanges = z.infer<typeof ZGlobalChanges>;

// ============================================================
// 5. DesignAnnotation — 设计图标注
// ============================================================

const ZDesignRef = z.object({
  type: z.enum(['figma', 'image', 'sketch']),
  url: z.string().optional(), // Figma 链接 / 图片 URL
  nodeId: z.string().optional(), // Figma node-id
  imageUrl: z.string().optional(), // 缓存的截图 URL
  width: z.number().positive(), // 原图尺寸（坐标系基准）
  height: z.number().positive(),
});

const ZDesignMarker = z.object({
  id: ZMarkerId,
  type: ZChangeType,
  linkedChangeIds: z.array(ZAnyChangeId).min(1, {
    message: '每个 marker 必须至少关联 1 个 change',
  }),
  bbox: z.object({
    x: z.number(),
    y: z.number(),
    w: z.number().positive(),
    h: z.number().positive(),
  }),
  source: z.enum(['ai', 'user-adjusted']),
  label: z.string().optional(),
  layerName: z.string().optional(), // Figma layer name（如可获取）
});

const ZDesignAnnotation = z.object({
  id: ZDesignAnnoId,
  /**
   * 关联到 PRD 中的位置（可选）。
   * 比如某张打赏面板设计图关联到第 3 节·作者打赏。
   */
  relatedSectionIds: z.array(ZSectionId).optional(),
  designRef: ZDesignRef,
  markers: z.array(ZDesignMarker),
});
export type DesignAnnotation = z.infer<typeof ZDesignAnnotation>;

const ZDesignAnnotations = z.object({
  schemaVersion: z.literal('0.1'),
  prdId: z.string(),
  generatedAt: ZISODate,
  annotations: z.array(ZDesignAnnotation),
});
export type DesignAnnotations = z.infer<typeof ZDesignAnnotations>;

// ============================================================
// 6. ReviewState — 用户操作产生的运行时状态（IndexedDB 存储）
// ============================================================

/**
 * 变更状态
 * - pending: 待处理
 * - accepted: 已采纳
 * - rejected: 已拒绝
 * - archived: 已归档（被重新分诊替换的旧 change，不删除，留作历史，UI 默认隐藏）
 */
const ZChangeStatus = z.enum(['pending', 'accepted', 'rejected', 'archived']);
export type ChangeStatus = z.infer<typeof ZChangeStatus>;

/**
 * 评审快照：history stack 中保存的状态快照
 */
const ZStateSnapshot = z.object({
  changeStatuses: z.record(ZAnyChangeId, ZChangeStatus),
});
export type StateSnapshot = z.infer<typeof ZStateSnapshot>;

/**
 * 讨论记录：用户对某 change 持续提问 + AI 重新生成的历史
 */
const ZDiscussion = z.object({
  id: z.string(),
  changeId: ZAnyChangeId,
  userInput: z.string(),
  aiResponse: z
    .object({
      newPayload: ZChangePayload.optional(),
      newQuotes: z.array(ZQuote).optional(),
      message: z.string().optional(), // AI 的文字回复
    })
    .optional(),
  timestamp: ZISODate,
});
export type Discussion = z.infer<typeof ZDiscussion>;

const ZReviewState = z.object({
  schemaVersion: z.literal('0.1'),
  prdId: z.string(),
  // 当前各变更的状态
  changeStatuses: z.record(ZAnyChangeId, ZChangeStatus),
  // history（撤销/重做）
  past: z.array(ZStateSnapshot).max(50), // 上限 50 步
  future: z.array(ZStateSnapshot).max(50),
  // 视图状态
  mode: z.enum(['section', 'global']),
  activeSectionId: ZSectionId.optional(),
  activeChangeId: ZAnyChangeId.optional(),
  // 讨论历史（按 change id 分组）
  discussions: z.record(ZAnyChangeId, z.array(ZDiscussion)),
  // 元数据
  lastSavedAt: ZISODate,
  reviewerId: z.string().optional(),
});
export type ReviewState = z.infer<typeof ZReviewState>;

// ============================================================
// 7. 导出所有 Zod schemas（用于 runtime validation）
// ============================================================

export const Schemas = {
  PRDDocument: ZPRDDocument,
  PRDBlock: ZPRDBlock,
  PRDSection: ZPRDSection,
  Change: ZChange,
  SectionChanges: ZSectionChanges,
  GlobalChange: ZGlobalChange,
  GlobalChanges: ZGlobalChanges,
  DesignAnnotation: ZDesignAnnotation,
  DesignAnnotations: ZDesignAnnotations,
  ReviewState: ZReviewState,
  Quote: ZQuote,
  Affect: ZAffect,
  Discussion: ZDiscussion,
};

// ============================================================
// 8. Validation helpers
// ============================================================

/**
 * 安全解析：成功返回数据，失败抛出带格式化错误的异常。
 * 适合在数据入口（如 AI 输出、IndexedDB 读取）调用。
 */
export function parsePRDDocument(data: unknown): PRDDocument {
  return ZPRDDocument.parse(data);
}
export function parseSectionChanges(data: unknown): SectionChanges {
  return ZSectionChanges.parse(data);
}
export function parseGlobalChanges(data: unknown): GlobalChanges {
  return ZGlobalChanges.parse(data);
}
export function parseDesignAnnotations(data: unknown): DesignAnnotations {
  return ZDesignAnnotations.parse(data);
}
export function parseReviewState(data: unknown): ReviewState {
  return ZReviewState.parse(data);
}

/**
 * 软解析：返回 success/error 对象，不抛异常。
 * 适合容错处理（如 AI 输出可能格式错乱时的 fallback）。
 */
export function safeParsePRDDocument(data: unknown) {
  return ZPRDDocument.safeParse(data);
}
// 其他 safeParse 类似，按需添加

// ============================================================
// 9. ID 生成器（block ID 策略 C：路径 + 短哈希）
// ============================================================

/**
 * 生成 4 字符短哈希（基于内容，不依赖外部库）。
 * 同样的内容总是产生同样的 hash，保证 block ID 跨次解析稳定。
 */
function shortHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) + h) ^ input.charCodeAt(i);
  }
  // 转 base36 取前 4 位
  return (h >>> 0).toString(36).padStart(6, '0').slice(0, 4);
}

/**
 * slug 化：从内容生成人类可读的 slug
 * "留言（可选）" → "message"  (英文优先)
 * "Default text" → "default-text"
 */
function slugify(text: string, fallback = 'block'): string {
  // 提取英文/数字部分
  const ascii = text
    .toLowerCase()
    .replace(/[^\x20-\x7e]/g, ' ') // 非 ASCII 替换为空格（中文会被替换）
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return ascii || fallback;
}

/**
 * 生成 block ID（策略 C）
 *
 * @example
 *   generateBlockId(3, '留言（可选）', '默认文案...')
 *   // → "blk-3-message@a7f3"
 *   generateBlockId(3, '', '一些纯中文内容')
 *   // → "blk-3-block@b9e2"
 */
export function generateBlockId(
  sectionNum: number,
  textForSlug: string,
  contentForHash: string
): string {
  const slug = slugify(textForSlug);
  const hash = shortHash(`${sectionNum}-${slug}-${contentForHash}`);
  return slug ? `blk-${sectionNum}-${slug}@${hash}` : `blk-${sectionNum}@${hash}`;
}

/**
 * 生成 section ID
 */
export function generateSectionId(num: number): string {
  return `sec-${num}`;
}

// ============================================================
// 10. IndexedDB Storage Interface
// ============================================================

/**
 * ReviewState 存储接口。
 * 实现可以基于 idb 库（推荐）或原生 IndexedDB API。
 *
 * @example
 *   const store = createIndexedDBStore();
 *   await store.save('rezo-coin-1.0', currentReviewState);
 *   const loaded = await store.load('rezo-coin-1.0');
 */
export interface ReviewStateStore {
  /** 加载某 PRD 的评审状态，不存在返回 null */
  load(prdId: string): Promise<ReviewState | null>;

  /** 保存评审状态（覆盖式） */
  save(prdId: string, state: ReviewState): Promise<void>;

  /** 删除某 PRD 的评审状态 */
  delete(prdId: string): Promise<void>;

  /** 列出所有已保存的 PRD ID（用于"最近评审"列表） */
  list(): Promise<Array<{ prdId: string; lastSavedAt: string }>>;

  /** 清空（重置工具） */
  clear(): Promise<void>;
}

/**
 * 基于 idb 库的实现（需要 `npm install idb`）
 *
 * @example
 *   import { createIndexedDBStore } from './PRD-Review-Schema';
 *   const store = createIndexedDBStore();
 *
 *   // 保存
 *   await store.save(prdId, state);
 *   // 加载
 *   const restored = await store.load(prdId);
 */
export function createIndexedDBStore(dbName = 'prd-review'): ReviewStateStore {
  const STORE_NAME = 'review-states';
  const VERSION = 1;

  async function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, VERSION);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
      req.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'prdId' });
        }
      };
    });
  }

  async function txReq<T>(
    mode: IDBTransactionMode,
    fn: (store: IDBObjectStore) => IDBRequest<T>
  ): Promise<T> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  return {
    async load(prdId: string): Promise<ReviewState | null> {
      const raw = await txReq('readonly', (s) => s.get(prdId));
      if (!raw) return null;
      // 软解析：如果格式有问题，返回 null 让上层重置
      const result = ZReviewState.safeParse(raw);
      return result.success ? result.data : null;
    },

    async save(prdId: string, state: ReviewState): Promise<void> {
      // 校验一遍再存
      const validated = ZReviewState.parse(state);
      await txReq('readwrite', (s) =>
        s.put({ ...validated, prdId, lastSavedAt: new Date().toISOString() })
      );
    },

    async delete(prdId: string): Promise<void> {
      await txReq('readwrite', (s) => s.delete(prdId));
    },

    async list(): Promise<Array<{ prdId: string; lastSavedAt: string }>> {
      const all = await txReq('readonly', (s) => s.getAll());
      return (all as ReviewState[]).map((s) => ({
        prdId: s.prdId,
        lastSavedAt: s.lastSavedAt,
      }));
    },

    async clear(): Promise<void> {
      await txReq('readwrite', (s) => s.clear());
    },
  };
}

// ============================================================
// 11. 集成入口：一次性加载所有 AI 产出
// ============================================================

/**
 * 完整数据包：AI 产出的 4 份文档 + 用户的 1 份状态
 */
export interface ReviewBundle {
  prd: PRDDocument;
  sectionChanges: SectionChanges[]; // 按段一个 SectionChanges 文件
  globalChanges: GlobalChanges;
  designAnnotations: DesignAnnotations;
  reviewState: ReviewState;
}

/**
 * 校验整个 bundle 的内部一致性：
 * - changes 引用的 blockId 必须在 PRD 中存在
 * - changes 的 dependsOn 必须指向同 bundle 内的另一个 change
 * - design markers 的 linkedChangeIds 必须指向已存在的 change
 *
 * 返回错误列表（空数组表示全通过）
 */
export function validateBundle(bundle: ReviewBundle): string[] {
  const errors: string[] = [];

  // 收集所有 block IDs
  const allBlockIds = new Set<string>();
  const walkBlocks = (blocks: PRDBlock[]) => {
    for (const b of blocks) {
      allBlockIds.add(b.id);
      if (b.type === 'list') {
        for (const item of b.items) {
          allBlockIds.add(item.id);
          if (item.children) walkBlocks(item.children);
        }
      }
    }
  };
  bundle.prd.sections.forEach((s) => walkBlocks(s.blocks));

  // 收集所有 change IDs
  const allChangeIds = new Set<string>();
  bundle.sectionChanges.forEach((sc) =>
    sc.changes.forEach((c) => allChangeIds.add(c.id))
  );
  bundle.globalChanges.changes.forEach((g) => allChangeIds.add(g.id));

  // 校验段内 changes
  for (const sc of bundle.sectionChanges) {
    for (const c of sc.changes) {
      if (!allBlockIds.has(c.target.blockId)) {
        errors.push(
          `Change ${c.id} references unknown block: ${c.target.blockId}`
        );
      }
      if (c.dependsOn && !allChangeIds.has(c.dependsOn)) {
        errors.push(
          `Change ${c.id} depends on unknown change: ${c.dependsOn}`
        );
      }
    }
  }

  // 校验全局 changes
  for (const g of bundle.globalChanges.changes) {
    if (g.target.kind === 'section') {
      const exists = bundle.prd.sections.some(
        (s) => s.id === g.target.kind && s.id === (g.target as { sectionId: string }).sectionId
      );
      const sectionId = (g.target as { sectionId: string }).sectionId;
      if (!bundle.prd.sections.some((s) => s.id === sectionId)) {
        errors.push(
          `GlobalChange ${g.id} references unknown section: ${sectionId}`
        );
      }
    }
  }

  // 校验 design markers
  for (const anno of bundle.designAnnotations.annotations) {
    for (const m of anno.markers) {
      for (const cid of m.linkedChangeIds) {
        if (!allChangeIds.has(cid)) {
          errors.push(
            `DesignMarker ${anno.id}/${m.id} links to unknown change: ${cid}`
          );
        }
      }
    }
  }

  return errors;
}

// ============================================================
// 12. 空状态工厂（新建评审时用）
// ============================================================

export function createEmptyReviewState(prdId: string): ReviewState {
  return {
    schemaVersion: '0.1',
    prdId,
    changeStatuses: {},
    past: [],
    future: [],
    mode: 'section',
    discussions: {},
    lastSavedAt: new Date().toISOString(),
  };
}

// ============================================================
// 文件结束
// ============================================================
