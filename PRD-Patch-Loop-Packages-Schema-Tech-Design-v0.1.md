# PRD Patch Loop · packages/schema 详细技术设计 v0.1

> 本文依据 `PRD-Patch-Loop-Tech-Design-v0.1.md`、`PRD-Patch-Loop-Implementation-Notes-v0.3.md` 和 `PRD-Patch-Loop-Schema.ts` 编写。  
> 目标是把 `packages/schema` 从顶层草案拆成可实现、可测试、可被其他包稳定依赖的纯 TypeScript schema 包。

---

## 0. 结论摘要

`packages/schema` 是整个 PRD Patch Loop 的数据契约包，只负责：

- Zod schema 与 TypeScript 类型
- ID 生成与稳定性辅助函数
- 工厂函数
- 结构校验、引用校验、静态业务校验
- manual-review fallback patch 工厂

它不负责：

- 解析 Markdown / HTML / PDF
- apply patch 修改文档
- 调 LLM
- UI 状态管理
- 文件系统或数据库持久化

核心设计取舍：

| 项目 | 决策 |
|---|---|
| 包名 | `@prd-patch-loop/schema` |
| 数据 schema literal | 继续使用 `SCHEMA_VERSION = '0.3'`，本次为 v0.3.x 兼容性补齐 |
| 运行环境 | Browser + Node，纯 TS，无框架依赖 |
| 唯一运行时依赖 | `zod` |
| 公共入口 | `packages/schema/src/index.ts` |
| 校验返回 | MVP 继续返回 `string[]`，后续可升级为 typed `ValidationIssue[]` |
| document target 落点 | 在 `PRDDocument` 增加 `annotations?: Annotation[]`、`relatedMaterialIds?: MaterialId[]` |
| revision 检查 | schema 包只做静态检查；PatchSet 事务 revision 语义由 `patch-engine` 主导 |

---

## 1. 设计目标

### 1.1 功能目标

1. 将当前顶层 `PRD-Patch-Loop-Schema.ts` 拆入 `packages/schema/src`。
2. 保留现有 v0.3 数据模型：`PRDDocument`、`Patch`、`PatchSet`、`ReviewIteration`、`ReviewSession`、`Material`。
3. 补齐 document-level patch 的落点字段：
   - `PRDDocument.annotations?: Annotation[]`
   - `PRDDocument.relatedMaterialIds?: MaterialId[]`
4. 提供统一 parse / safeParse API。
5. 提供 bundle 级校验：
   - 文档内 sectionId / blockId / list item id 唯一
   - PatchSet 引用合法
   - Patch operation-target 矩阵合法
   - ReviewSession 历史引用合法
6. 提供稳定 ID 生成器和碰撞处理辅助函数。
7. 提供 `createManualReviewFallbackPatch`，保证坏 LLM 输出可降级为可校验 patch。

### 1.2 非目标

- 不实现 `applyPatchToSession`。
- 不实现 text range 重定位。
- 不实现 LLM repair prompt。
- 不实现 parser 的 block tree 生成逻辑。
- 不引入 Node-only API，例如 `fs`、`crypto.randomUUID` 强依赖。

---

## 2. 包结构

目标目录：

```text
packages/schema/
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── src/
    ├── index.ts
    ├── version.ts
    ├── primitives.ts
    ├── ids.ts
    ├── annotation.ts
    ├── document.ts
    ├── material.ts
    ├── patch.ts
    ├── review.ts
    ├── schemas.ts
    ├── parse.ts
    ├── validators.ts
    ├── factories.ts
    ├── fallback.ts
    └── __tests__/
        ├── document.test.ts
        ├── patch.test.ts
        ├── session.test.ts
        ├── ids.test.ts
        └── fallback.test.ts
```

### 2.1 文件职责

| 文件 | 职责 | 主要导出 |
|---|---|---|
| `version.ts` | schema 版本常量 | `SCHEMA_VERSION` |
| `primitives.ts` | ID、ISO date、range、bbox、基础 enum | `ZBlockId`、`ZTextRange`、`Priority` 等 |
| `ids.ts` | slug、hash、ID 生成、唯一化辅助 | `generateBlockId`、`makeUniqueId` |
| `annotation.ts` | `Annotation` schema | `ZAnnotation`、`Annotation` |
| `document.ts` | `PRDDocument`、section、block schema | `ZPRDDocument`、`PRDBlock` |
| `material.ts` | `Material`、`ImageMarker`、`MaterialRequest` | `ZMaterial`、`Material` |
| `patch.ts` | `Evidence`、`PatchTarget`、`PatchOperation`、`PatchSet` | `ZPatch`、`ZPatchSet` |
| `review.ts` | `PatchDiscussion`、`ReviewAction`、`ReviewIteration`、`ReviewSession` | `ZReviewSession` |
| `schemas.ts` | 聚合所有 Zod schema | `Schemas` |
| `parse.ts` | parse / safeParse helper | `parseReviewSession` 等 |
| `validators.ts` | 静态业务校验与 bundle 校验 | `validateReviewSessionBundle` 等 |
| `factories.ts` | 正常对象工厂 | `createEmptyPRDDocument`、`createReviewSession` |
| `fallback.ts` | fallback patch 工厂 | `createManualReviewFallbackPatch` |
| `index.ts` | 公共出口 | 统一 re-export |

---

## 3. package 配置

### 3.1 `package.json`

```json
{
  "name": "@prd-patch-loop/schema",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "test": "vitest run",
    "typecheck": "tsc -p tsconfig.json --noEmit"
  },
  "dependencies": {
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "typescript": "^5.0.0",
    "vitest": "^1.0.0"
  }
}
```

说明：

- MVP 使用 `tsc` 输出 declaration 和 JS，避免额外 bundler。
- 如果后续 monorepo 引入统一构建工具，可再替换为 `tsup` 或 Turborepo pipeline。
- `private: true`，先作为内部包，不对 npm 发布。

### 3.2 `tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "declaration": true,
    "outDir": "dist",
    "rootDir": "src",
    "skipLibCheck": true
  },
  "include": ["src"]
}
```

---

## 4. Schema 拆分设计

### 4.1 依赖方向

```text
version
  ↓
primitives
  ↓
annotation
  ↓
document ──→ ids
material        ↓
    └──────→ patch ───→ review

schemas / parse / validators / factories / fallback
  import 上面的领域文件
```

说明：

- `ids.ts` 依赖 `document.ts`，因为 `GenerateBlockIdInput.blockKind` 使用 `PRDBlock['type']`，所以 ids 在 document 之后。
- `document.ts` 不 import `patch.ts`，只 import `ZPatchId` 这类 primitive ID schema。
- `material.ts` 不 import `patch.ts`，`ImageMarker.linkedPatchIds` 只依赖 `ZPatchId`。
- `patch.ts` 可以 import `ZPRDBlock`（from document）和 `ZImageMarker`（from material）。
- `review.ts` 可以 import document、material、patch。
- `ids.ts` 只被 patch 层和上层包（parser、patch-engine）使用，不被 annotation 或 primitives 反向引用。

依赖单向流动，不出现循环 import。

### 4.2 `primitives.ts`

保留当前 ID 前缀规则，但让 block ID 正则兼容当前草案和后续稳定路径格式。

```typescript
export const ZBlockId = z.string().regex(/^blk-[a-z0-9-@]+$/i);
export const ZSectionId = z.string().regex(/^sec-[a-z0-9-]+$/i);
export const ZDocumentId = z.string().regex(/^doc-[a-z0-9-]+$/i);
export const ZSessionId = z.string().regex(/^sess-[a-z0-9-]+$/i);
export const ZIterationId = z.string().regex(/^it-[a-z0-9-]+$/i);
export const ZPatchSetId = z.string().regex(/^ps-[a-z0-9-]+$/i);
export const ZPatchId = z.string().regex(/^p-[a-z0-9-]+$/i);
export const ZMaterialId = z.string().regex(/^mat-[a-z0-9-]+$/i);
export const ZAnnotationId = z.string().regex(/^anno-[a-z0-9-]+$/i);
```

推荐新增类型别名：

```typescript
export type BlockId = z.infer<typeof ZBlockId>;
export type SectionId = z.infer<typeof ZSectionId>;
export type DocumentId = z.infer<typeof ZDocumentId>;
export type SessionId = z.infer<typeof ZSessionId>;
export type IterationId = z.infer<typeof ZIterationId>;
export type PatchSetId = z.infer<typeof ZPatchSetId>;
export type PatchId = z.infer<typeof ZPatchId>;
export type MaterialId = z.infer<typeof ZMaterialId>;
export type AnnotationId = z.infer<typeof ZAnnotationId>;
```

MVP 不使用 branded type，避免跨包传参时类型摩擦过大。

### 4.3 `document.ts`

在当前 `ZPRDDocument` 基础上补齐 document-level 字段：

```typescript
export const ZPRDDocument = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: ZDocumentId,
  title: z.string(),
  versionId: z.string(),
  revision: z.number().int().nonnegative().default(0),
  derivedFromDocumentId: ZDocumentId.optional(),
  source: ZDocumentSource.optional(),
  sections: z.array(ZPRDSection),
  annotations: z.array(ZAnnotation).optional(),
  relatedMaterialIds: z.array(ZMaterialId).optional(),
  appliedPatchIds: z.array(ZPatchId).default([]),
  createdAt: ZISODate.optional(),
  updatedAt: ZISODate.optional()
});
```

字段语义：

| 字段 | 写入来源 | Clean export 行为 |
|---|---|---|
| `annotations` | document-level `mark-tbd` / `manual-review` | open annotation 默认进入“待确认事项”附录 |
| `relatedMaterialIds` | document-level `link-material` | 默认进入材料清单，不混入正文 |

block / section 上已有的 `annotations`、`relatedMaterialIds` 保持不变。

### 4.4 `patch.ts`

继续使用 `Patch.type === Patch.operation.type` 的约束：

```typescript
export const ZPatch = z
  .object({
    id: ZPatchId,
    iterationId: ZIterationId,
    type: ZPatchType,
    target: ZPatchTarget,
    title: z.string().max(80),
    reason: z.string(),
    operation: ZPatchOperation,
    evidence: z.array(ZEvidence).min(1),
    affects: z.array(ZAffect).optional(),
    confidence: z.number().min(0).max(1).optional(),
    status: ZPatchStatus.default('pending'),
    supersedesPatchIds: z.array(ZPatchId).optional(),
    replacedByPatchIds: z.array(ZPatchId).optional(),
    createdAt: ZISODate.optional()
  })
  .superRefine((patch, ctx) => {
    if (patch.type !== patch.operation.type) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['operation', 'type'],
        message: `Patch type (${patch.type}) must match operation.type (${patch.operation.type})`
      });
    }
  });
```

`manual-review` fallback 不能复用无效 patch 的 target 或 evidence 外键，必须生成全新 document-level patch。

### 4.5 `review.ts`

`ReviewSession` 仍是聚合根：

```typescript
export const ZReviewSession = z.object({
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
  reviewerId: z.string().optional()
});
```

schema 包校验 session 内部引用，但不判断某条 action 应该如何回放。回放属于 `patch-engine`。

---

## 5. 公共导出设计

`index.ts` 只做 re-export，不写业务逻辑：

```typescript
export * from './version';
export * from './primitives';
export * from './ids';
export * from './annotation';
export * from './document';
export * from './material';
export * from './patch';
export * from './review';
export * from './schemas';
export * from './parse';
export * from './validators';
export * from './factories';
export * from './fallback';
```

其他包只从根入口 import：

```typescript
import {
  type ReviewSession,
  parseReviewSession,
  validateReviewSessionBundle,
  createManualReviewFallbackPatch
} from '@prd-patch-loop/schema';
```

不推荐其他包从 `@prd-patch-loop/schema/src/...` 深路径 import。

---

## 6. Parse API

`parse.ts` 保留当前草案的 parse helper，并补齐 safeParse：

```typescript
export function parsePRDDocument(data: unknown): PRDDocument;
export function parsePatch(data: unknown): Patch;
export function parsePatchSet(data: unknown): PatchSet;
export function parsePatchDiscussion(data: unknown): PatchDiscussion;
export function parseReviewAction(data: unknown): ReviewAction;
export function parseReviewIteration(data: unknown): ReviewIteration;
export function parseReviewSession(data: unknown): ReviewSession;

export function safeParsePRDDocument(data: unknown): SafeParseReturnType<unknown, PRDDocument>;
export function safeParsePatchSet(data: unknown): SafeParseReturnType<unknown, PatchSet>;
export function safeParseReviewSession(data: unknown): SafeParseReturnType<unknown, ReviewSession>;
```

使用边界：

- API Route 入参：优先 `safeParse...`，便于返回 400。
- 内部信任边界：可以用 `parse...`，失败直接抛出。
- LLM 输出：先 JSON parse，再 `safeParsePatchSet`，失败进入 repair。

---

## 7. ID 设计

### 7.1 生成策略

`ids.ts` 提供稳定、可复现、无外部依赖的 ID 生成。

```typescript
export interface GenerateBlockIdInput {
  sourceKind: 'lark' | 'markdown' | 'html' | 'pdf' | 'manual' | 'patch';
  sectionNum: number;
  headingPath?: string[];
  blockKind: PRDBlock['type'] | 'list-item';
  localOccurrence: number;
  textForSlug: string;
  contentForHash: string;
  nativeToken?: string;
  sourcePatchId?: PatchId;
}

export function generateBlockId(input: GenerateBlockIdInput): BlockId;
export function generateSectionId(num: number, title?: string): SectionId;
export function generateDocumentId(title: string): DocumentId;
export function generatePatchId(iterationId: IterationId, label: string, index: number): PatchId;
export function generateAnnotationId(seed: string): AnnotationId;
```

规则：

1. 有 `nativeToken` 时优先用外部原生 token 派生 ID。
2. 没有 token 时使用 `sectionNum + headingPath + blockKind + localOccurrence + normalized content hash`。
3. AI 新增 block 使用 `sourcePatchId + contentForHash` 派生，避免依赖导入路径。
4. `localOccurrence` 必须由 parser / patch-engine 传入，schema 包不扫描原文生成 occurrence。

### 7.2 唯一化辅助

```typescript
export function makeUniqueId(
  preferredId: string,
  usedIds: ReadonlySet<string>
): string;
```

类型说明：返回值是 `string` 而非泛型 `T`，因为追加 `-2`/`-3` 后的字符串不再满足 `T` 的 literal 约束。调用方拿到结果后可自行用 `ZBlockId.parse(...)` 等做运行时校验。

行为：

- 如果 `preferredId` 未出现，原样返回。
- 如果已出现，追加稳定 suffix：`-2`、`-3`。
- 只负责生成候选 ID，不修改 document。

`validateDocumentUniqueness` 负责发现重复，`parser` / `patch-engine` 负责在生成时调用 `makeUniqueId`。

---

## 8. Validator 设计

### 8.1 校验分层

| 层级 | 函数 | 解决的问题 |
|---|---|---|
| 结构校验 | `parse...` | 数据形状、enum、必填字段、基础 regex |
| 文档唯一性 | `validateDocumentUniqueness` | sectionId / blockId / list item id 重复 |
| Patch 引用校验 | `validatePatchSetRefs` | target / evidence / affect / material request 引用不存在 |
| Patch 业务校验 | `validatePatchBusinessRules` | operation-target 矩阵、text range、originalText |
| Session 历史校验 | `validateReviewSessionHistoryRefs` | action / discussion / marker / supersede 引用不存在 |
| Bundle 校验 | `validateReviewSessionBundle` | 聚合以上所有校验 |
| 应用计划静态校验 | `validatePatchSetApplicationPlan` | 同一批 patch 的顺序、重复、明显冲突 |

### 8.2 `validateDocumentUniqueness`

```typescript
export function validateDocumentUniqueness(document: PRDDocument): string[];
```

检查：

- `sections[].id` 不能重复。
- `sections[].blocks[].id` 不能重复。
- `list.items[].id` 如果存在，也进入同一个 block id namespace。
- block id 和 list item id 不能互相撞。
- 可选检查：`appliedPatchIds` 不重复。
- 可选检查：同一 document / section / block 的 `relatedMaterialIds` 不重复。

错误文案要带路径，便于 UI 或测试定位：

```text
Document doc-abc contains duplicate block id blk-1-flow@a7f3 at sections[0].blocks[2] and sections[1].blocks[0]
```

### 8.3 `collectDocumentRefs`

```typescript
export interface DocumentRefs {
  sectionIds: Set<SectionId>;
  blockIds: Set<BlockId>;
  blockIdToText: Map<BlockId, string | undefined>;
  blockIdToPath: Map<BlockId, string>;
}

export function collectDocumentRefs(document: PRDDocument): DocumentRefs;
```

用途：

- `validatePatchSetRefs`
- `validatePatchBusinessRules`
- `patch-engine` 查 target 前的静态辅助
- UI selector 查 patch 与 block 的关联

### 8.4 `validatePatchBusinessRules`

```typescript
export function validatePatchBusinessRules(
  patch: Patch,
  document: PRDDocument
): string[];
```

operation-target 矩阵：

| operation | 允许 target | 关键要求 |
|---|---|---|
| `insert` | `block` / `section` | block 只允许 before/after；section 只允许 inside/end-of-section |
| `delete` | `block` / `text-block` | text-block 必须有 `target.range` |
| `replace` | `block` / `text-block` | text-block 校验 `originalText`；block 建议有 `replacementBlock` 或 `newText` |
| `move` | `block` | `operation.to.sectionId` 或 `operation.to.blockId` 至少一个 |
| `mark-tbd` | `block` / `text-block` / `section` / `document` | 生成 annotation，不改正文 |
| `mark-out` | `block` / `section` | `operation.scope` 必须和 target kind 一致 |
| `link-material` | `block` / `section` / `document` | `operation.materialId` 必须存在，由 refs 校验 |
| `annotate-design` | `material` / `design-region` | marker 写入 material |
| `modify-design` | `material` / `design-region` | 只记录建议与 execution |
| `manual-review` | 任意 target | 不自动 apply |

text-block range 规则：

- range 使用 JavaScript UTF-16 offset。
- `range.end <= targetText.length`。
- 如果有 `range.text`，必须等于 `targetText.slice(start, end)`。
- `replace.originalText` 必须等于同一 slice。
- `delete.originalText` 如果存在，也必须等于同一 slice。

### 8.5 `validatePatchSetRefs`

```typescript
export interface PatchSetRefValidationOptions {
  revisionMode?: 'exact' | 'not-newer' | 'skip';
}

export function validatePatchSetRefs(
  patchSet: PatchSet,
  document: PRDDocument,
  materials?: Material[],
  options?: PatchSetRefValidationOptions
): string[];
```

默认 `revisionMode = 'exact'`，用于 LLM 刚生成 PatchSet 后的校验。

`patch-engine` 应用历史 PatchSet 时可以传 `revisionMode = 'skip'`，因为同一 PatchSet 已部分应用后，`currentDocument.revision` 可能已经变化，事务语义不能被 schema 包的引用校验误伤。

检查：

- `patchSet.baseDocumentId === document.id`。
- revision 按 `revisionMode` 处理：
  - `exact`：必须相等。
  - `not-newer`：`patchSet.baseDocumentRevision <= document.revision`。
  - `skip`：不检查 revision。
- PatchSet 内 patch id 不重复。
- Patch 的 `iterationId` 和 PatchSet 一致。
- target 引用的 block / section / material 存在。
- `operation.link-material.materialId` 存在。
- `operation.modify-design.execution.resultMaterialId` 如果存在必须有效。
- evidence 的 block / section / material 引用存在。
- affect 中 refType 为 block / section / material 时，refId 存在。
- materialRequests 的 related / fulfilled 引用存在。
- 每条 patch 再调用 `validatePatchBusinessRules`。

### 8.6 `validateReviewSessionHistoryRefs`

```typescript
export function validateReviewSessionHistoryRefs(session: ReviewSession): string[];
```

检查：

- discussion id 不重复。
- discussion.patchId 存在。
- discussion.iterationId 如果存在，必须有效。
- reviewAction.patchId / patchIds / discussionId / iterationId 都有效。
- patch.supersedesPatchIds / replacedByPatchIds 指向已知 patch。
- reviewIteration.patchSetId 如果存在，必须有效。
- patchSet.iterationId 必须指向已知 iteration。
- material.markers[].linkedPatchIds 指向已知 patch。
- material.relatedSectionIds / relatedBlockIds 指向 currentDocument 中存在的 section / block。

注意：

- 不要求历史 PatchSet 的 `baseDocumentRevision` 等于当前 revision。
- 不要求 rejected / superseded patch 一定没有 apply action，这类状态机一致性由 patch-engine 命令层测试保证。

### 8.7 `validateReviewSessionBundle`

```typescript
export function validateReviewSessionBundle(session: ReviewSession): string[];
```

组合流程：

```text
validateDocumentUniqueness(originalDocument)
validateDocumentUniqueness(currentDocument)
for each patchSet:
  validatePatchSetRefs(patchSet, currentDocument, materials, { revisionMode: 'skip' })
validateReviewSessionHistoryRefs(session)
```

特殊处理：

- 历史 PatchSet 的 target block 可能因为 accepted replace/delete 在 currentDocument 中 lifecycle 变化，但 block 仍应保留在状态化叠加树里，所以引用仍可校验。
- 如果未来做物理压缩或 clean snapshot，需要先生成迁移记录，否则 bundle 校验会发现历史 patch target 丢失。

### 8.8 `validatePatchSetApplicationPlan`

```typescript
export interface PatchSetApplicationPlanInput {
  patchSet: PatchSet;
  document: PRDDocument;
  materials?: Material[];
  patchIds?: PatchId[];
  appliedPatchIds?: PatchId[];
}

export function validatePatchSetApplicationPlan(
  input: PatchSetApplicationPlanInput
): string[];
```

职责：

- 检查传入的 `patchIds` 都属于该 PatchSet。
- 检查 `patchIds` 没有重复。
- 检查执行顺序按 PatchSet 内原始顺序稳定化。
- 跳过 `appliedPatchIds` 中已应用 patch。
- 检查未应用 patch 的静态 refs 和 business rules。
- 检查同一批 patch 的明显冲突。

明显冲突 MVP 规则：

- 同一个 block 上同时有 `delete` 和 `replace`，冲突。
- 同一个 text-block range 有重叠的 `delete` / `replace`，冲突。
- 同一个 block 同时被 `move` 和 `delete`，冲突。
- 同一个 section 同时 `mark-out` 且有 insert 到该 section，警告或冲突由 patch-engine 策略决定；schema MVP 可返回 warning 文案。

这个函数只返回问题，不生成 apply plan 对象，不修改 session。

---

## 9. Factory 设计

### 9.1 `createEmptyPRDDocument`

```typescript
export function createEmptyPRDDocument(
  title: string,
  options?: {
    now?: string;
    documentId?: DocumentId;
    source?: DocumentSource;
  }
): PRDDocument;
```

默认：

- `revision = 0`
- `versionId = 'v0'`
- `sections = []`
- `appliedPatchIds = []`
- `annotations = []`
- `relatedMaterialIds = []`

### 9.2 `createReviewSession`

```typescript
export function createReviewSession(
  title: string,
  originalDocument: PRDDocument,
  options?: {
    now?: string;
    sessionId?: SessionId;
    reviewerId?: string;
    materials?: Material[];
  }
): ReviewSession;
```

默认行为：

- `originalDocument` 原样保留。
- `currentDocument` 从 original 派生：
  - `id = ${originalDocument.id}-current`
  - `derivedFromDocumentId = originalDocument.id`
  - `versionId = 'current-v0'`
  - `revision = 0`
  - `appliedPatchIds = []`
- session 初始化空 iterations / patchSets / discussions / reviewActions。

### 9.3 其他工厂

推荐在 `factories.ts` 中补充：

```typescript
export function createAnnotation(input: {
  text: string;
  type?: Annotation['type'];
  priority?: Priority;
  sourcePatchId?: PatchId;
  now?: string;
}): Annotation;

export function createReviewIteration(input: {
  sessionId: SessionId;
  source: IterationSource;
  userIntent: string;
  baseDocumentId: DocumentId;
  baseDocumentRevision: number;
  materialIds?: MaterialId[];
  parentIterationId?: IterationId;
  repairOfIterationId?: IterationId;
  repairAttempt?: number;
  now?: string;
}): ReviewIteration;
```

这些工厂只构建合法对象，不写入 session。

---

## 10. Fallback 设计

### 10.1 `createManualReviewFallbackPatch`

```typescript
export function createManualReviewFallbackPatch(input: {
  iterationId: IterationId;
  reason: string;
  originalPayload?: unknown;
  evidenceText?: string;
  fallbackIndex?: number;
  now?: string;
}): Patch;
```

输出必须满足：

```typescript
{
  type: 'manual-review',
  target: { kind: 'document' },
  operation: {
    type: 'manual-review',
    note: 'AI 输出未通过结构或业务校验，已保留为人工审查项。',
    suggestedAction: '查看原始建议、重新生成或手动编辑 PRD。'
  },
  evidence: [
    {
      sourceType: 'ai',
      source: 'llm-validation-fallback',
      text: '...'
    }
  ],
  status: 'pending'
}
```

关键原则：

- 不继承原 patch 的 target。
- 不继承原 patch 的 materialId / blockId / sectionId。
- 不生成需要二次外键校验的 evidence。
- `reason` 保存校验错误。
- `originalPayload` 只进入 evidence text，并截断到 `MAX_FALLBACK_EVIDENCE_TEXT_LENGTH`（常量定义在 `fallback.ts` 顶部，默认 4000 字符）。
- `iterationId` 保持原 PatchSet iteration，便于追溯。

```typescript
// fallback.ts 顶部
const MAX_FALLBACK_EVIDENCE_TEXT_LENGTH = 4000;
```

### 10.2 与 llm-client 的关系

`llm-client` 可以在 repair 失败后调用：

```typescript
const fallbackPatch = createManualReviewFallbackPatch({
  iterationId: patchSet.iterationId,
  reason: validationErrors.join('\n'),
  originalPayload: invalidPatchPayload,
  fallbackIndex
});
```

schema 包不负责把 fallback patch 塞回 PatchSet；这由 `llm-client` 的 normalize 流程完成。

---

## 11. Schemas 聚合

`schemas.ts` 保留一个聚合对象，兼容当前草案使用方式：

```typescript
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
  ReviewSession: ZReviewSession
} as const;
```

外部如果需要向 LLM 输出 schema 描述，优先使用专门 serializer，不直接把 `Schemas.PatchSet` stringify。

---

## 12. 测试设计

### 12.1 `document.test.ts`

必须覆盖：

- 合法 `PRDDocument` parse 成功。
- 顶层 `annotations` / `relatedMaterialIds` parse 成功。
- 重复 sectionId 报错。
- 重复 blockId 报错。
- list item id 与 block id 碰撞报错。
- `collectDocumentRefs` 能收集 list item id。

### 12.2 `patch.test.ts`

必须覆盖：

- `Patch.type` 和 `operation.type` 不一致时报错。
- `insert` target=document 报业务错误。
- `replace` text-block 缺 range 报错。
- `replace.originalText` 与 range slice 不一致时报错。
- `link-material` 引用不存在 material 报错。
- `annotate-design` target=block 报错。
- `manual-review` document target 可通过校验。

### 12.3 `session.test.ts`

必须覆盖：

- 合法 ReviewSession bundle 通过。
- discussion 指向不存在 patch 报错。
- reviewAction 指向不存在 discussion 报错。
- patchSet.iterationId 不存在报错。
- 历史 PatchSet base revision 小于 current revision 时，bundle 不因为 revision 不等而报错。
- material marker linkedPatchIds 不存在时报错。

### 12.4 `ids.test.ts`

必须覆盖：

- 同一输入重复生成相同 blockId。
- 相同文本但 localOccurrence 不同，生成不同 blockId。
- `makeUniqueId` 对重复 ID 追加 `-2`、`-3`。
- 中文标题 slug fallback 不产生空 ID。

### 12.5 `fallback.test.ts`

必须覆盖：

- fallback patch 本身通过 `parsePatch`。
- fallback patch 通过 `validatePatchBusinessRules`。
- fallback patch 不包含坏 blockId / materialId。
- originalPayload 被截断到 `MAX_FALLBACK_EVIDENCE_TEXT_LENGTH`，不无限写入 evidence。

### 12.6 `application-plan.test.ts`

必须覆盖：

- 同一 block 同时有 `delete` + `replace` → 返回冲突错误。
- text-block 两条 patch 的 range 重叠 → 返回冲突错误。
- 同一 block 同时有 `move` + `delete` → 返回冲突错误。
- `appliedPatchIds` 中已存在的 patch 被跳过，不报错，出现在 skipped 列表。
- 传入 patchId 不属于该 PatchSet → 返回错误。
- 传入空 patchIds → 无错误，plan 为空。
- section 同时 `mark-out` 且有 `insert` 指向该 section → 返回 warning（不阻断，由 patch-engine 决策）。

---

## 13. 迁移步骤

从当前顶层草案迁移到 package：

1. 创建 `packages/schema` 包骨架。
2. 将 `PRD-Patch-Loop-Schema.ts` 按领域拆入 `src/*`。
3. 保持 `SCHEMA_VERSION = '0.3'`。
4. 给 `PRDDocument` 增加 optional document-level 字段。
5. 将当前 parse helpers 移入 `parse.ts`。
6. 将当前 validators 移入 `validators.ts`，并补：
   - `validateDocumentUniqueness`
   - `validateReviewSessionBundle`
   - `validatePatchSetApplicationPlan`
   - `validatePatchSetRefs` 的 `revisionMode`
7. 将当前 ID helpers 移入 `ids.ts`，升级 `generateBlockId(input)`。
8. 将 `createEmptyPRDDocument`、`createReviewSession` 移入 `factories.ts`。
9. 新增 `fallback.ts`。
10. 补 tests。
11. 可选：顶层 `PRD-Patch-Loop-Schema.ts` 改为临时 re-export 或归档，避免出现两个权威 schema。

---

## 14. 验收标准

完成 `packages/schema` 后，应满足：

- `pnpm --filter @prd-patch-loop/schema typecheck` 通过。
- `pnpm --filter @prd-patch-loop/schema test` 通过。
- 其他包只从 `@prd-patch-loop/schema` import 类型和函数。
- `ReviewSession` 可以作为唯一持久化对象 parse 和 bundle 校验。
- document-level `mark-tbd` / `manual-review` / `link-material` 有明确落点。
- invalid LLM patch 可以通过 `createManualReviewFallbackPatch` 降级为合法 patch。
- 重复 blockId / sectionId / list item id 能被校验发现。
- 历史 PatchSet 不会因为 current document revision 变化而被 bundle 校验误判为坏数据。

---

## 15. 后续扩展预留

暂不实现，但设计上保留空间：

- `ValidationIssue[]` 替代 `string[]`，包含 `code`、`severity`、`path`。
- 数据迁移器：`migrateReviewSession(data, targetVersion)`。
- JSON Schema 导出：用于 LLM output schema 或 API 文档。
- 更严格的 ID branded type。
- revision history：从 `ReviewAction[]` 升级为 document-level `revisionHistory[]`。
- material orphan reference 策略：ignored / deleted material 的历史引用展示为 warning。

---

## 16. 推荐实现顺序

1. 先落包骨架与 `index.ts` 出口。
2. 拆 `primitives.ts`、`document.ts`、`material.ts`、`patch.ts`、`review.ts`，确保 parse 与现有草案等价。
3. 补 `PRDDocument.annotations` / `relatedMaterialIds`。
4. 落 `parse.ts`、`schemas.ts`。
5. 落 `validators.ts`，先覆盖现有校验，再补唯一性和 bundle。
6. 落 `ids.ts`，补稳定 ID 测试。
7. 落 `factories.ts`、`fallback.ts`。
8. 补全测试。
9. 再让 `parser`、`patch-engine`、`llm-client` 依赖该包。

---

*文档版本：v0.1 · 面向 `packages/schema` 文件级实现*
