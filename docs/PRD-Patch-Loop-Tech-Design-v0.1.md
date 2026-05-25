# PRD Patch Loop · 技术设计 v0.1（补充完善版）

> 本文是高层技术设计，目标是把系统切成边界清晰的模块，明确每块用什么技术、承担什么职责、大致怎么做。  
> 下一步可以直接基于本文，逐模块细化到文件夹 / 文件级别。
>
> 本版依据 `Implementation Notes v0.3`、`Schema.ts v0.3 draft` 和审查结论补齐关键执行边界：`ReviewSession` 聚合、PatchSet 事务语义、稳定 ID、document target 落点、manual-review fallback、accept/reject/discuss 命令层。

---

## 0. 全局约定

| 项目 | 决策 |
|---|---|
| Schema 权威来源 | `PRD-Patch-Loop-Schema.ts`（Zod 驱动，v0.3） |
| Schema 版本 | `SCHEMA_VERSION = '0.3'` |
| 运行时目标 | Web 应用（浏览器），MVP 不做移动端 |
| 语言 | TypeScript（严格模式） |
| 主框架 | Next.js 14（App Router） |
| 样式 | Tailwind CSS |
| 包管理 | pnpm |
| 代码规范 | ESLint + Prettier，提交前 lint-staged |
| 核心聚合根 | `ReviewSession`，不是单独的 `PRDDocument` |
| Patch 执行边界 | session-aware apply：文档、材料、讨论、action 一起更新 |
| LLM 输出约束 | 只接受结构化 `PatchSet`，不接受整篇重写 PRD |
| 文档更新策略 | 状态化叠加，不物理删除原 block |

### 0.1 设计原则

- `Patch` 是第一性对象；聊天、材料、AI 输出都服务于 patch review。
- `ReviewSession` 是运行时一致性边界：`currentDocument`、`materials`、`patchSets`、`discussions`、`reviewActions` 必须一起校验和持久化。
- 所有用户操作都走命令层，命令层负责追加 `ReviewAction`，再更新 patch 状态和 session 派生状态。
- `Patch.status` 只保存当前状态；审计历史只从 `ReviewAction[]` 回放。
- LLM / parser / UI 都不直接改 `currentDocument`，只有 patch engine 可以应用 accepted patch。
- 所有自动 apply 都必须可幂等、可回放、可降级为人工处理。

---

## 1. 仓库结构（Monorepo 风格单仓）

```
prd-patch-loop/
├── apps/
│   └── web/                  # Next.js 主应用
├── packages/
│   ├── schema/               # Schema.ts + Zod + 校验/工厂函数（纯 TS，无框架依赖）
│   ├── parser/               # 各种格式 → PRDDocument 解析器
│   ├── patch-engine/         # session-aware apply / patch command 核心逻辑
│   └── llm-client/           # LLM 调用、context 组装、修复循环
├── pnpm-workspace.yaml
└── turbo.json                # Turborepo 构建缓存
```

**分包原则：**  
- `schema` / `patch-engine` 是纯逻辑，可在 Node 和浏览器侧复用，无框架依赖  
- `parser` 依赖 Node 生态（unified、mammoth 等），只在服务端跑  
- `llm-client` 只在服务端 API Route 里调用，密钥不下发浏览器  
- `apps/web` 消费所有 package，负责 UI 和路由

---

## 2. 模块一：Schema & 类型层（`packages/schema`）

### 职责
- 唯一的数据契约来源
- 提供所有 Zod schema、TypeScript 类型、工厂函数、ID 生成器、校验函数

### 技术
- `zod`（运行时校验）
- 纯 TypeScript，无任何框架依赖

### 核心文件（现已存在）
- `PRD-Patch-Loop-Schema.ts` → 移入 `packages/schema/src/index.ts`

### 关键职责边界
- 所有业务对象的类型在此定义，其他包只 import，不自己造类型
- `validatePatchBusinessRules`、`validatePatchSetRefs`、`validateReviewSessionHistoryRefs` 都在这里
- 新增 `validateDocumentUniqueness`：检查 sectionId / blockId / list item id 在单个 document 内唯一
- 新增 `validatePatchSetApplicationPlan`：检查一批待应用 patch 是否可在同一事务里执行
- **不包含** apply 逻辑、UI 逻辑、LLM 调用

### Schema 补齐点（实现前优先确认）

当前 `Schema.ts v0.3 draft` 已覆盖主要对象，但为了让设计类 patch、document-level patch 和 fallback patch 真正可落库，建议在正式拆包前做一次 v0.3.x 微补：

| 问题 | 补齐方案 |
|---|---|
| `PatchTarget.kind = 'document'` 没有写入位置 | **已决策（方案 A）**：给 `PRDDocument` 增加 `annotations?: Annotation[]`、`relatedMaterialIds?: MaterialId[]`。document-level `mark-tbd` / `manual-review` 写入 `PRDDocument.annotations`；`link-material` 写入 `PRDDocument.relatedMaterialIds`。Clean export 时 open annotation 以"待确认事项"附录展示。 |
| blockId 可能重复 | 增加 document 级唯一性校验；ID 生成器碰撞时追加稳定 occurrence suffix |
| `manual-review` fallback 仍可能保留坏引用 | 增加 fallback factory，强制生成可校验的 document-level patch |
| PatchSet 顺序和事务语义未显式表达 | 应用时传入 `patchIds` 顺序，按 patchSet 内顺序执行；Schema 可暂不改，但 engine 必须保证顺序稳定 |
| material/design patch 会修改 `session.materials` | apply API 使用 `ReviewSession` 作为输入输出，而不是只处理 `PRDDocument` |

### 推荐导出接口

```typescript
export function parseReviewSession(data: unknown): ReviewSession;
export function validateReviewSessionBundle(session: ReviewSession): string[];
export function validateDocumentUniqueness(document: PRDDocument): string[];
export function validatePatchSetRefs(
  patchSet: PatchSet,
  document: PRDDocument,
  materials: Material[]
): string[];
export function validatePatchBusinessRules(patch: Patch, document: PRDDocument): string[];

export function createManualReviewFallbackPatch(input: {
  iterationId: string;
  reason: string;
  originalPayload?: unknown;
  evidenceText?: string;
}): Patch;
```

### 下一步细化要点
- `src/index.ts`：重新导出所有类型和 schema
- `src/validators.ts`：业务规则校验函数
- `src/factories.ts`：`createEmptyPRDDocument`、`createReviewSession` 等
- `src/ids.ts`：ID 生成器（`generateBlockId` 等）
- `src/fallback.ts`：`manual-review` 降级 patch 工厂

---

## 3. 模块二：解析管线（`packages/parser`）

### 职责
把各种原始格式（Markdown / Lark HTML / PDF 文字 / plain HTML）解析成标准 `PRDDocument` block tree。

### 技术

| 输入格式 | 工具 |
|---|---|
| Markdown | `unified` + `remark` + `remark-gfm` → MDAST → 遍历转 block |
| Lark 导出 HTML | `unified` + `rehype` → HAST → 遍历转 block |
| plain HTML | `rehype-parse` + `DOMPurify`（服务端用 `isomorphic-dompurify`）→ HAST → block |
| PDF | `pdfjs-dist`（文字层）→ plain text → 按段落转 paragraph block |
| Lark API 返回 | Lark docx block JSON → 直接 map 到 PRDBlock |

### 核心流程
```
原始输入
  → 格式检测（kind: 'markdown' | 'html' | 'pdf' | 'lark'）
  → 对应 Parser 转换为 MDAST / HAST / JSON
  → 统一的 Block Visitor（遍历树，生成带 blockId 的 PRDBlock[]）
  → 分章节（按 h2 / h3 切 section）
  → generateSectionId / generateBlockId 分配 ID
  → 组装 PRDDocument（含 source.rawMarkdown / rawHtml）
```

### blockId 稳定性策略

`blockId` 是 patch 定位的锚点，必须同时满足“稳定”和“唯一”。不能只用文本内容做 hash，因为同一章节里可能存在完全相同的段落、按钮文案或列表项。

优先级策略：

1. Lark / Figma / 外部系统有原生 block token 时，优先使用原生 token 生成 `blk-...`，并把原始 token 存入 `originalToken` 或 `sourceHtml` 可追溯字段。
2. Markdown / HTML 没有原生 token 时，使用稳定路径生成：`sectionNum + headingPath + blockKind + localOccurrence + normalizedContentHash`。
3. 如果同一 document 内发生 ID 碰撞，追加稳定 suffix：`-2`、`-3`，并在 `validateDocumentUniqueness` 中报出碰撞详情。
4. AI 新增 block 必须由 patch engine 分配 ID，格式建议为 `blk-${sectionNum}-${slug}@${patchHash}`，并写入 `sourcePatchId`。

示例：

```typescript
generateBlockId({
  sourceKind: 'markdown',
  sectionNum: 3,
  headingPath: ['交易流程', '异常状态'],
  blockKind: 'paragraph',
  localOccurrence: 7,
  textForSlug: '余额不足时提示用户充值',
  contentForHash: normalizedMarkdown,
});
```

稳定性边界：

- 同一份源文档重复导入，未改动的 block 应尽量得到同一 ID。
- 同一 section 内文本完全相同的 block 不能得到同一 ID。
- 用户 accept patch 后产生的新 block 不再依赖导入路径，而依赖 `sourcePatchId` 和 patch 内容。
- patch 定位绝不依赖 React key、DOM index 或渲染顺序。

### 下一步细化要点
- `src/detect.ts`：格式检测
- `src/md-parser.ts`：Markdown → PRDDocument
- `src/html-parser.ts`：HTML → PRDDocument
- `src/pdf-parser.ts`：PDF → PRDDocument（粗粒度）
- `src/lark-parser.ts`：Lark docx block → PRDDocument
- `src/block-visitor.ts`：公共 MDAST/HAST → PRDBlock 逻辑
- `src/section-splitter.ts`：按标题级别切 section

---

## 4. 模块三：Patch 执行引擎（`packages/patch-engine`）

### 职责
- `applyPatchToSession(session, patchId)` → 返回新 `ReviewSession`（immutable，不修改原对象）
- `applyPatchSetToSession(session, patchSetId, patchIds?)` → 在一个事务里批量应用 accepted patch
- `previewPatch(session, patchId)` → 生成 UI diff 所需的预览结果，不写入 session
- `planPatchSetApplication(session, patchSetId, patchIds?)` → 生成可执行计划，提前发现冲突
- 幂等保证：检查 `session.currentDocument.appliedPatchIds`
- base revision 检查：以 PatchSet 为事务单位检查，而不是每条 patch 独立硬比较
- 同步维护：`Patch.status`、`ReviewAction[]`、`currentDocument`、`materials`

### 技术
- 纯 TypeScript，immutable 更新（structuredClone 或 immer）
- `diff-match-patch`（text-block 级别 range patch 的辅助定位）
- 依赖 `packages/schema`

### 核心接口

```typescript
type ApplyMode = 'preview' | 'commit';

interface ApplyPatchOptions {
  actorId?: string;
  now?: string;
  mode?: ApplyMode;
}

interface ApplyResult {
  session: ReviewSession;
  appliedPatchIds: string[];
  skippedPatchIds: string[];
  manualReviewPatchIds: string[];
  errors: string[];
}

export function acceptPatch(
  session: ReviewSession,
  patchId: string,
  options?: ApplyPatchOptions
): ApplyResult;

export function rejectPatch(
  session: ReviewSession,
  patchId: string,
  options?: ApplyPatchOptions
): ReviewSession;

export function discussPatch(
  session: ReviewSession,
  patchId: string,
  message: string,
  options?: ApplyPatchOptions
): ReviewSession;

export function applyPatchSetToSession(
  session: ReviewSession,
  patchSetId: string,
  patchIds?: string[],
  options?: ApplyPatchOptions
): ApplyResult;
```

### PatchSet 事务与 revision 语义

`PatchSet.baseDocumentRevision` 表示生成这批 patch 时的文档基线。它不能被简单理解为“每条 patch apply 前都必须等于当前 revision”，否则同一 PatchSet 中第一条 patch 应用后，第二条 patch 会立刻过期。

推荐规则：

1. `planPatchSetApplication` 先检查 `patchSet.baseDocumentId === currentDocument.id`。
2. 如果 `currentDocument.revision === patchSet.baseDocumentRevision`，可以直接建立事务计划。
3. 如果 revision 不一致，但新增 revision 全部来自同一 PatchSet 已应用 patch，则允许继续应用剩余 patch，并对目标 block/range 做局部冲突检查。
4. 如果 revision 不一致且存在其他 PatchSet 或用户编辑导致的变更，进入 conflict 流程：能重定位则生成 `repair` iteration，不能重定位则降级为 `manual-review`。
5. `applyPatchSetToSession` 批量应用时只在事务结束后递增一次 `currentDocument.revision`。
6. 单条 `acceptPatch` 也通过 `applyPatchSetToSession(session, patchSetId, [patchId])` 执行，避免绕过事务规则。

MVP 可以用 `ReviewAction(type = 'apply')` 的顺序记录来判断某个 revision 之后的变更来源。后续如果需要更强一致性，可在 document 上增加 `revisionHistory`。

### apply 规则（对应 Implementation Notes §6）

| operation | 对 document 的修改 |
|---|---|
| insert | 在指定 block/section 前后插入新 block，`origin = 'ai-added'` |
| delete | 目标 block `lifecycle = 'deleted'` |
| replace | 旧 block `lifecycle = 'deleted'`，新 block `origin = 'ai-added'`，设 `replacesBlockId` |
| move | 从原位置移除，插入到目标位置，`origin` 不变 |
| mark-tbd | 向目标 block/section/document 的 `annotations` 追加 `{type: 'tbd', ...}` |
| mark-out | block → `lifecycle = 'out'`；section → `mvpStatus = 'out'` |
| link-material | 向 block/section/document 的 `relatedMaterialIds` 追加 materialId，同时更新 material 反向关联 |
| annotate-design | 向 `session.materials[].markers` 追加 `ImageMarker` |
| modify-design | 不真实改设计稿；更新 patch execution 记录，必要时创建 derived material |
| manual-review | 不自动改正文；生成 document/session-level annotation 或 manual review item |

apply 成功后：

- patch `status = accepted`
- 追加 `ReviewAction(type = 'accept')`
- 追加 `ReviewAction(type = 'apply')`
- `currentDocument.appliedPatchIds.push(patch.id)`
- 事务结束时 `currentDocument.revision += 1`
- `currentDocument.updatedAt = now`
- `session.updatedAt = now`

已应用 patch 再次 apply 时：

- 不重复修改 document/material
- 不重复递增 revision
- 可以追加一条 `ReviewAction(type = 'apply', note = 'skipped: already applied')`，也可以静默跳过；MVP 建议静默跳过并返回 `skippedPatchIds`

### text-block apply 规则

`text-block` patch 使用 `target.range` 定位，range 的计数单位必须是目标 block 文本的 JavaScript UTF-16 offset。

- `delete`：只删除 range 内文本；如果 `keepAsAnnotation = true`，额外生成 annotation。
- `replace`：要求 `operation.originalText === targetText.slice(start, end)`，再用 `newText` 替换。
- range 不命中：先尝试 `diff-match-patch` 基于 `range.text` 或 `originalText` 重定位；失败则生成 `manual-review` fallback。
- table cell 级 patch 不在 MVP 内；table 的 text-block apply 只允许整块 replace 或 manual-review。

### document target 落点

为避免 `PatchTarget.kind = 'document'` 无处写入，MVP 采用以下规则：

- 若 Schema 已补 `PRDDocument.annotations` / `relatedMaterialIds`，直接写入 document。
- 若 Schema 暂未补齐，document-level `mark-tbd` / `manual-review` 写入 `session.discussions` 或一个由 UI 展示的 `manualReviewQueue` 派生视图，不写入 block。
- document-level `link-material` 只更新 material 的 `status = 'linked'` 和全局关联说明，不强行挂到某个 section。

### 冲突处理

应用前做四层校验：

1. 结构校验：`parseReviewSession` / `parsePatchSet`
2. 引用校验：block / section / material / evidence 是否存在
3. 业务校验：operation-target 矩阵、range 命中、base revision 事务检查
4. 计划校验：同一事务内 patch 是否修改同一 block/range 并产生冲突

失败处理：

- 可重定位：生成 `repair` iteration，让模型基于最新 `currentDocument` 产出替代 patch。
- 不可重定位：调用 `createManualReviewFallbackPatch`，保留原始失败原因和原始 payload。
- 已应用：跳过，不重复写文档。

### Clean Export 规则

Clean Markdown 导出时：

- 过滤 `lifecycle = deleted | out | superseded` 的 block
- 过滤 `mvpStatus = out` 或 `lifecycle = out` 的 section
- 默认不导出 open TBD / warning annotation，除非用户选择“带待办导出”
- 图片 block 保留 Markdown 图片语法；无法导出的 material 用链接或附件清单兜底
- document-level open annotation 在导出页以“待确认事项”附录展示，默认不混入正文

### 下一步细化要点
- `src/apply.ts`：核心 applyPatch 函数
- `src/apply-operations.ts`：每种 operation 的具体实现（分函数）
- `src/conflict.ts`：base revision 不匹配时的重定位逻辑
- `src/immutable.ts`：深拷贝/immer 工具包装
- `src/commands.ts`：accept / reject / discuss / undo / redo 命令
- `src/planner.ts`：PatchSet 事务计划与冲突检测
- `src/manual-review.ts`：fallback patch 生成与降级
- `src/export-clean.ts`：Clean Markdown 导出

---

## 5. 模块四：LLM 客户端（`packages/llm-client`）

### 职责
- 组装 LLM 上下文（system prompt + 文档 + 材料 + 历史摘要 + 用户意图）
- 调用 LLM Provider（MVP 默认 Claude）
- 解析输出（JSON → PatchSet）
- Repair 循环（Zod 失败 / 业务校验失败 → 最多重试 2 次）
- 降级：最终失败的 patch 归一化为可校验的 `manual-review` fallback

### 技术
- `@anthropic-ai/sdk`
- `zod`（校验 LLM 输出）
- 依赖 `packages/schema`、`packages/patch-engine`

### 上下文组装顺序（对应 Implementation Notes §4）
```
1. System instructions（角色 + 输出规则）
2. PatchSet JSON schema 说明
3. Original PRD block tree（稳定前缀，可缓存）
4. Materials（稳定，可缓存）
5. Current PRD block tree（变化）
6. Applied decision summary（变化）
7. Open patches / unresolved TBD（变化）
8. User intent（本轮输入）
9. Output format requirements（JSON only, no prose）
```

### Repair 循环
```
LLM 输出 JSON
  → parsePatchSet (Zod)      失败 → repair prompt #1 → 再 parse
  → validatePatchSetRefs / validatePatchBusinessRules  失败 → repair prompt #2 → 再 parse
  → 仍失败 → normalizeInvalidPatchToManualReview
  → 返回 PatchSet
```

### manual-review fallback 规范

校验失败时不能简单把 `operation.type` 改成 `manual-review`，因为原 patch 可能仍保留坏的 blockId、materialId、evidence 或 type/operation 不一致。降级必须生成一个全新的、可校验的 patch：

```typescript
function normalizeInvalidPatchToManualReview(input: {
  patchSet: PatchSet;
  invalidPatchPayload: unknown;
  validationErrors: string[];
  fallbackIndex: number;
}): Patch {
  return {
    id: generatePatchId(input.patchSet.iterationId, 'manual-review', input.fallbackIndex),
    iterationId: input.patchSet.iterationId,
    type: 'manual-review',
    target: { kind: 'document' },
    title: '需要人工确认的修改建议',
    reason: input.validationErrors.join('\n'),
    operation: {
      type: 'manual-review',
      note: 'AI 输出未通过结构或业务校验，已保留为人工审查项。',
      suggestedAction: '查看原始建议、重新生成或手动编辑 PRD。',
    },
    evidence: [
      {
        sourceType: 'ai',
        source: 'llm-validation-fallback',
        text: JSON.stringify(input.invalidPatchPayload).slice(0, 4000),
      },
    ],
    status: 'pending',
  };
}
```

fallback 原则：

- `target` 使用 `{ kind: 'document' }`，避免引用不存在的 block/material。
- `type` 和 `operation.type` 必须一致。
- `evidence` 使用不带外键的 `sourceType = 'ai'`，避免二次校验失败。
- 原始错误和原始 payload 进入 `reason` / `evidence.text`，便于人工追溯。
- fallback patch 仍属于原 `PatchSet`，`iterationId` 不变。

### 模型选择与抽象

MVP 先以一个服务端 LLM provider 封装调用，避免 UI 和业务层绑定具体厂商：

```typescript
interface LLMProvider {
  generatePatchSet(input: LLMContext): Promise<unknown>;
}
```

默认实现可以使用 `@anthropic-ai/sdk`。如果后续切换 OpenAI、企业网关或本地模型，只替换 provider，不改变 parser / patch-engine / UI。

### Streaming 策略
- MVP 用非流式 API（等全部输出后一次性 parse）
- 后续可切 stream，前端用 SSE 展示进度

### 下一步细化要点
- `src/context-builder.ts`：组装 LLM 上下文
- `src/prompts/`：system prompt、schema description、repair prompt 模板
- `src/client.ts`：封装 Anthropic SDK 调用
- `src/repair.ts`：重试 / 降级循环
- `src/fallback.ts`：normalizeInvalidPatchToManualReview
- `src/serializer.ts`：PRDDocument → LLM 可读文本（block tree 序列化）

---

## 6. 模块五：Web 应用（`apps/web`）

### 技术
- Next.js 14 App Router
- Tailwind CSS
- Zustand（客户端状态）
- `jsdiff` / `diff-match-patch`（前端 diff 展示）
- `DOMPurify`（HTML 渲染安全）

### 路由结构
```
app/
├── page.tsx                  # 首页：新建 session / 打开已有 session
├── session/
│   └── [sessionId]/
│       └── page.tsx          # 主 Review 界面
└── api/
    ├── session/
    │   └── route.ts          # 创建 session、保存 session
    ├── parse/
    │   └── route.ts          # 调 parser，返回 PRDDocument
    ├── patch-command/
    │   └── route.ts          # accept/reject/discuss/undo/redo，返回新 session
    ├── materials/
    │   └── route.ts          # 上传 / 粘贴材料
    └── iterate/
        └── route.ts          # 调 llm-client，返回 PatchSet（SSE or JSON）
```

### 客户端状态（Zustand store）
```typescript
interface ReviewStore {
  session: ReviewSession;

  // 派生视图
  currentDocument: PRDDocument;
  pendingPatches: Patch[];
  selectedPatchId?: string;

  // 命令层：内部调用 patch-engine，并持久化整个 session
  acceptPatch: (patchId: string) => Promise<void>;
  rejectPatch: (patchId: string) => Promise<void>;
  discussPatch: (patchId: string, message: string) => Promise<void>;
  requestPatchRewrite: (patchId: string, instruction: string) => Promise<void>;
  undoAction: () => Promise<void>;
  redoAction: () => Promise<void>;

  // 迭代
  submitUserIntent: (intent: string, materialIds?: string[]) => Promise<void>;

  // 材料
  addMaterial: (material: Material) => Promise<void>;
}
```

### 命令层规则

所有 review 操作都必须走命令函数，不允许组件直接改 `patch.status` 或 `currentDocument`。

| 命令 | 状态变化 | 文档/材料变化 | 历史记录 |
|---|---|---|---|
| acceptPatch | patch: pending → accepted | 调 `applyPatchSetToSession`，成功后更新 document/material | `ReviewAction(accept)` + `ReviewAction(apply)` |
| rejectPatch | patch: pending → rejected | 不修改 document/material | `ReviewAction(reject)` |
| discussPatch | patch 保持 pending | 不修改 document/material | 新增 `PatchDiscussion` + `ReviewAction(discuss)` |
| requestPatchRewrite | 旧 patch 可标 superseded 或保持 pending | 创建 retriage/repair iteration | `ReviewAction(repair-request)` |
| undoAction | 回放上一条可撤销 action | 按 action 类型反向回放或重建 session | `ReviewAction(undo)` |
| redoAction | 重做上一条 undo | 重新执行命令 | `ReviewAction(redo)` |

MVP 的 undo/redo 可以先限制在 patch 状态层：accept/reject/discuss 可撤销；已应用 document 的 accept 撤销通过“从 base replay accepted patches”实现，避免手写反向 patch。

### 派生选择器

Zustand store 不重复存容易漂移的数据，优先通过 selector 从 `session` 派生：

- `selectAllPatches(session)`
- `selectPatchById(session, patchId)`
- `selectPendingPatches(session)`
- `selectPatchesForBlock(session, blockId)`
- `selectDiscussionsForPatch(session, patchId)`
- `selectManualReviewItems(session)`
- `selectSectionProgress(session)`

### 三栏 UI 布局

```
┌─────────────────────────────────────────────────────┐
│  顶栏：文档标题 / 迭代状态 / 导出按钮               │
├──────────┬───────────────────────┬──────────────────┤
│          │                       │                  │
│  左栏    │      中栏             │   右栏           │
│  Section │      PRD Renderer     │   Patch Cards    │
│  导航    │      + Diff 高亮      │   (accept/reject)│
│  进度    │                       │                  │
│          │                       │                  │
├──────────┴───────────────────────┴──────────────────┤
│  底栏：对话输入框 + 材料上传                         │
└─────────────────────────────────────────────────────┘
```

### 关键 UI 组件树

```
<ReviewPage>
  ├── <SectionNav />              左栏：章节列表 + patch 状态指示
  ├── <PRDRenderer />             中栏：block 渲染 + patch 高亮 overlay
  │   ├── <BlockRenderer />       每个 block 的渲染（含 lifecycle 状态）
  │   └── <DiffBlock />           replace/delete/insert 的 diff 展示
  ├── <PatchPanel />              右栏：patch 卡片列表
  │   ├── <PatchCard />           单条 patch：标题/原因/evidence/操作
  │   └── <DiscussionThread />    discuss 展开后的对话
  └── <ChatBar />                 底栏：输入框 + 材料上传
      └── <MaterialUploader />
```

### 下一步细化要点
- `app/session/[sessionId]/page.tsx`：页面入口
- `components/prd/`：BlockRenderer、DiffBlock、PRDRenderer
- `components/patch/`：PatchCard、PatchPanel、DiscussionThread
- `components/nav/`：SectionNav
- `components/chat/`：ChatBar、MaterialUploader
- `store/review-store.ts`：Zustand store 定义
- `store/selectors.ts`：patch / discussion / section progress 派生选择器
- `lib/commands/client.ts`：调用 patch-command API
- `hooks/`：usePatchCommands、usePatchFilter 等

---

## 7. 模块六：持久化层

### MVP 策略（本地优先）
- `ReviewSession` 全量序列化为 JSON，是唯一持久化对象
- 服务端文件系统作为权威存储：`data/sessions/<sessionId>.json`
- `localStorage` 只做最近打开 session、草稿输入和轻量缓存，不作为权威状态
- Next.js API Route 提供读写接口
- 每次保存前运行 `parseReviewSession` + `validateReviewSessionHistoryRefs`

### 一致性与并发

MVP 不做多人协作，但仍需要避免单用户多标签页覆盖：

- session 保存时带 `updatedAt` 或 `etag`。
- PATCH 请求必须携带客户端看到的 `updatedAt`。
- 如果服务端 session 已更新，返回 409，并让前端重新加载。
- patch command API 在服务端读取最新 session、执行命令、校验、写回，前端不直接提交局部 diff。

### API 形态

```typescript
// GET /api/session?sessionId=sess-xxx
type GetSessionResponse = ReviewSession;

// POST /api/session
interface CreateSessionRequest {
  title: string;
  document: PRDDocument;
  materials?: Material[];
}

// POST /api/patch-command
type PatchCommandRequest =
  | { type: 'accept'; sessionId: string; patchId: string; expectedUpdatedAt?: string }
  | { type: 'reject'; sessionId: string; patchId: string; expectedUpdatedAt?: string }
  | { type: 'discuss'; sessionId: string; patchId: string; message: string; expectedUpdatedAt?: string }
  | { type: 'repair-request'; sessionId: string; patchId: string; instruction: string; expectedUpdatedAt?: string }
  | { type: 'undo'; sessionId: string; expectedUpdatedAt?: string }
  | { type: 'redo'; sessionId: string; expectedUpdatedAt?: string };
```

### 后续扩展（不在 MVP 范围）
- 接 Postgres（Prisma ORM）
- 接 Lark 写回 API

### 下一步细化要点
- `lib/storage/local.ts`：localStorage 轻量缓存包装
- `lib/storage/server.ts`：服务端 JSON 文件读写
- `api/session/route.ts`：GET / POST / PATCH
- `api/patch-command/route.ts`：命令式更新 session

---

## 8. 模块七：材料库（Material Library）

### 职责
- 接收上传 / 粘贴的文件（图片、PDF、文字）
- 转为 `Material` 对象，加入 `session.materials`
- 图片上传后生成可访问 URL
- AI 可读取 material 内容（文字 / 图片 token）作为 evidence 来源

### 技术
- 图片上传：Next.js API Route + 本地 `public/uploads/` 或云存储（MVP 用本地）
- 图片展示：`<img>` / `next/image`
- 图片标注（markers）：自定义 SVG overlay（BBox 覆盖）
- 文字材料：直接存 `material.text`

### 与 patch-engine 的关系

材料库不是独立附件列表，必须参与 patch apply：

- `link-material` accept 后，同时更新目标 block/section/document 的关联和 material 的 `status = 'linked'`。
- `annotate-design` accept 后，把 `operation.marker` 写入对应 material 的 `markers`，并补 `linkedPatchIds`。
- `modify-design` accept 后，只记录设计修改决策；如果后续由 image model 生成原型图，则创建新 material，并通过 `derivedFromMaterialId` 指回原图。
- reject design patch 不删除 material，只更新 patch status。
- material 被删除或 ignored 时，不物理删除历史引用；UI 以 warning 展示孤儿引用。

### 上传与安全

- 限制文件大小和 MIME 类型，MVP 先支持 PNG / JPEG / WebP / PDF / text。
- 上传文件名必须重新生成，不能信任用户原文件名作为路径。
- 本地文件只暴露静态 URL，不把绝对路径写入 `Material.url`。
- 图片 OCR / 读图摘要可以作为 `material.text` 的派生内容，但原图仍以 `imageUrl` 为准。

### 下一步细化要点
- `api/materials/route.ts`：上传接口
- `lib/materials/upload.ts`：文件处理
- `components/materials/MaterialCard.tsx`
- `components/materials/ImageAnnotator.tsx`（BBox marker 叠加层）
- `lib/materials/links.ts`：block/section/document 与 material 的双向关联辅助函数

---

## 9. 数据流总览

```
用户上传 PRD（MD / HTML / PDF / Lark）
  └─→ [parse API]
        └─→ parser 解析 → PRDDocument
              └─→ createReviewSession → ReviewSession
                    └─→ 存入持久化层
                          └─→ 前端加载 session

用户发出 intent（对话框输入）
  └─→ [iterate API]
        └─→ llm-client 组装 context
              └─→ LLM Provider 调用
                    └─→ JSON 输出 → parsePatchSet
                          └─→ validatePatchSetRefs / BusinessRules
                                └─→ [repair 最多 2 次]
                                      └─→ fallback 无效 patch 为 manual-review
                                            └─→ 新增 ReviewIteration + PatchSet
                                                  └─→ session 校验并持久化
                                                        └─→ 前端展示 PatchCard

用户 accept patch
  └─→ [前端 command]
        └─→ POST /api/patch-command { type: 'accept', patchId }
              └─→ 服务端读取最新 ReviewSession
                    └─→ patch-engine: acceptPatch → applyPatchSetToSession
                          └─→ 更新 Patch.status / currentDocument / materials
                                └─→ 新增 ReviewAction(accept + apply)
                                      └─→ validateReviewSessionBundle
                                            └─→ 保存完整 session
                                                  └─→ 前端用新 session 刷新 UI

用户 discuss patch
  └─→ [前端 command]
        └─→ POST /api/patch-command { type: 'discuss', patchId, message }
              └─→ 新增 PatchDiscussion + ReviewAction(discuss)
                    └─→ patch 保持 pending
                          └─→ 如用户要求重写，另发 repair-request 创建新 iteration
```

### 状态一致性检查点

- iterate API 返回前：PatchSet 必须通过结构、引用、业务校验；失败 patch 必须 fallback。
- patch-command API 写回前：整个 ReviewSession 必须通过 bundle 校验。
- UI 渲染前：selector 只从 session 派生，不维护第二份 patch 状态。
- Clean export 前：从 `session.currentDocument` 生成，不从 patch cards 反推。

---

## 10. 各模块依赖关系

```
schema ──────────────────────────────────┐
   ↓                                     │
parser          patch-engine             │
   ↓                ↓                   │
   └────────────────┘                   │
             ↓                          │
         llm-client ←───────────────────┘
             ↓
          apps/web
        (api routes)
             ↓
          apps/web
        (React UI)
```

- `schema`：无依赖，所有包的基础
- `parser`：依赖 `schema`
- `patch-engine`：依赖 `schema`
- `llm-client`：依赖 `schema` + `patch-engine`（校验）
- `apps/web`：依赖所有，但 `parser` / `llm-client` 只在 API Routes 侧调用

---

## 11. 非功能性要求（MVP 边界）

| 项目 | MVP 方案 |
|---|---|
| 性能 | 全量 PRD context 给 LLM，PRD 过大（>50k token）时截断 + 警告 |
| 安全 | DOMPurify 净化 HTML 输入；LLM 输出不直接 innerHTML |
| 错误处理 | Patch 校验失败 → 生成可校验 manual-review fallback；LLM 超时 → 报错提示重试 |
| 数据一致性 | 所有写操作以 ReviewSession 为单位校验和持久化 |
| 幂等性 | `appliedPatchIds` + ReviewAction apply 记录防止重复应用 |
| 测试 | schema / patch-engine / command layer 的单元测试（vitest）；关键数据流加集成测试 |
| 国际化 | 暂不做，界面中文为主 |
| 多人协作 | 不在 MVP 范围 |

### 最小测试清单

- schema：合法/非法 PatchSet、重复 blockId、坏 evidence/material 引用、manual-review fallback。
- parser：Markdown 重复段落不产生重复 blockId；同源重复导入 ID 稳定。
- patch-engine：insert/delete/replace/move/mark-tbd/mark-out/link-material 的 apply 和幂等。
- patch-engine：同一 PatchSet 连续 accept 多条 patch 不因 revision 自相冲突。
- patch-engine：text-block range 不命中时进入 repair/fallback。
- material：annotate-design accept 后 marker 写入 material。
- command layer：accept/reject/discuss/undo/redo 都追加正确 ReviewAction。
- export：deleted/out/superseded block 被过滤，open TBD 按配置导出。

---

## 12. 下一步细化计划

每个模块可以独立产出一份「文件级技术设计」，内容包括：
- 文件夹结构（含所有文件名）
- 每个文件的职责、主要导出函数/类型
- 关键接口定义（函数签名）
- 依赖关系图

**建议细化顺序：**

1. `packages/schema` — 拆文件、补 document target 落点、唯一性校验、fallback factory。
2. `packages/parser` — Markdown parser 优先，先证明 blockId 稳定且唯一。
3. `packages/patch-engine` — session-aware apply、PatchSet 事务、幂等、undo（只撤 patch status）、Clean export。
4. `apps/web` API Routes 骨架 — session / patch-command / parse 先接真实逻辑；**iterate 此阶段用 mock**：返回一个硬编码的合法 PatchSet，让前端数据流可以跑通，不依赖真实 LLM。
5. `apps/web` store + selectors — 只存 session，所有视图从 selector 派生。接 mock iterate，验证 accept → apply → UI 更新完整跑通。
6. `apps/web` UI 组件 — PRDRenderer + PatchCard + DiscussionThread。UI 完成后，mock iterate 已经能给出完整的端到端体验。
7. `packages/llm-client` — LLM 集成、context 组装、repair 循环、manual-review fallback。完成后把第4步的 mock iterate 替换为真实 LLM 调用，一行改动。
8. 材料库 + 图片上传 + ImageAnnotator。
9. 补关键集成测试：parse → iterate mock → accept → export；再接真实 LLM 的 smoke test。

> **mock iterate 的形态**：返回一个合法 `PatchSet`，包含 insert / replace / mark-tbd 各一条，覆盖常见操作类型。这样步骤 4-6 的开发和测试完全不需要等 LLM 就绪。

---

*文档版本：v0.1 补充完善版 · 依据 Schema v0.3、Implementation Notes v0.3 和审查结论编写*
