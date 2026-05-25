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
| 校验返回 | 一般 validator 返回 `string[]`；`buildPatchSetApplicationPlan` 返回结构化 `ApplicationPlan`（包含 executable/skipped/conflicting/invalid 桶 + `ApplicationPlanIssue[]`）。后续整体可升级为 typed `ValidationIssue[]`。 |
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
        ├── fixtures/
        │   ├── document.ts
        │   ├── patch-set.ts
        │   └── review-session.ts
        ├── helpers.ts
        ├── document.test.ts
        ├── patch.test.ts
        ├── session.test.ts
        ├── ids.test.ts
        ├── fallback.test.ts
        ├── application-plan.test.ts
        ├── factories.test.ts
        ├── parse.test.ts
        └── smoke.test.ts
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

下图箭头表示 "depends on"（A → B 即 A import 自 B）：

```text
version       ← (无依赖)
primitives    ← version
annotation    ← primitives
document      ← primitives, annotation
material      ← primitives, annotation
ids           ← primitives, document          (使用 PRDBlock['type'])
patch         ← primitives, document, material
review        ← primitives, document, material, patch

schemas       ← annotation, document, material, patch, review
parse         ← schemas
validators    ← document, material, patch, review, ids
factories     ← document, material, patch, review, ids
fallback      ← patch, ids
index         ← (re-export 全部)
```

关键约束：

- `ids.ts` 依赖 `document.ts`，因为 `GenerateBlockIdInput.blockKind` 使用 `PRDBlock['type']`；ids 不会被 annotation 或 primitives 反向引用。
- `document.ts` 不 import `patch.ts`，只 import `ZPatchId`（来自 primitives）这类 primitive ID schema。
- `material.ts` 不 import `patch.ts`，`ImageMarker.linkedPatchIds` 只依赖 `ZPatchId`。
- `patch.ts` 可以 import `ZPRDBlock`（from document）和 `ZImageMarker`（from material）。
- `review.ts` 可以 import document、material、patch。

依赖单向流动，不出现循环 import；CI 中用 `madge --circular src/` 强制兜底。

### 4.2 `primitives.ts`

保留当前 ID 前缀规则，但让 block ID 正则兼容当前草案和后续稳定路径格式。

```typescript
// 注意：ZBlockId 允许 `@` 字符，仅用于分隔 content hash 后缀
// 例如 blk-1-flow@a7f3，hash 部分由 generateBlockId 产出
// 其它 ID 不包含 hash 后缀，因此正则中没有 `@`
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

先列出 `Patch` 的支持类型与 `Evidence` 的最小 schema，便于后续 fallback 和 validator 引用：

```typescript
export const ZPatchType = z.enum([
  'insert',
  'delete',
  'replace',
  'move',
  'mark-tbd',
  'mark-out',
  'link-material',
  'annotate-design',
  'modify-design',
  'manual-review'
]);

export const ZEvidenceSourceType = z.enum([
  'document',   // 来自 PRD 自身
  'material',   // 来自附件材料
  'user',       // 来自用户输入
  'ai',         // 来自 LLM 生成（含 fallback）
  'system'      // 来自系统检测，例如静态规则
]);

export const ZEvidence = z.object({
  sourceType: ZEvidenceSourceType,
  source: z.string(),                 // 自由文本来源标记，如 'llm-validation-fallback'
  text: z.string(),
  truncated: z.boolean().optional(),  // fallback 路径专用：表示 text 是否被截断
  refDocumentId: ZDocumentId.optional(),
  refSectionId: ZSectionId.optional(),
  refBlockId: ZBlockId.optional(),
  refMaterialId: ZMaterialId.optional()
});
```

`Patch` 自身继续使用 `Patch.type === Patch.operation.type` 的约束：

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
import type { SafeParseReturnType } from 'zod';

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

### 6.1 schemaVersion 不匹配的处理

所有 `parse*` / `safeParse*` 都使用 `z.literal(SCHEMA_VERSION)` 严格匹配版本：

- 遇到 `schemaVersion !== SCHEMA_VERSION` 的数据，直接 fail，**不做就地迁移**。
- 错误信息中必须明确写出期望版本与实际版本，便于调用方分流到迁移路径。
- 迁移由 §15 预留的 `migrateReviewSession(data, targetVersion)` 负责，schema 包 MVP 不实现迁移逻辑。
- API Route 收到不匹配版本时，建议返回 409 Conflict 并提示客户端升级，而不是 400。

这条规则的代价是：一旦升 schemaVersion，所有历史持久化数据必须经迁移器走一遍。该取舍在 MVP 阶段可接受，因为产品尚未发布。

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
- 如果已出现，追加稳定 suffix：`-2`、`-3`，依次递增。
- **suffix 不嵌套**：如果 `preferredId` 本身已经以 `-N`（N ≥ 2 的整数）结尾，识别出该 suffix 后从下一位数递增，而不是再加一层 suffix。
  - `makeUniqueId('blk-foo-2', { 'blk-foo-2' })` → `'blk-foo-3'`
  - `makeUniqueId('blk-foo-2', { 'blk-foo-2', 'blk-foo-3' })` → `'blk-foo-4'`
  - 仅识别 `-2` 起步的纯数字尾缀，避免误伤业务自带的 `-1`、`-final` 等命名。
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
| 应用计划构造 | `buildPatchSetApplicationPlan` | 同一批 patch 的顺序、重复、明显冲突，输出结构化 `ApplicationPlan` |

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

### 8.8 `buildPatchSetApplicationPlan`

为了让 `patch-engine` 不必再从错误字符串里反推哪些 patch 可执行、哪些跳过、哪些冲突，schema 包直接返回结构化 `ApplicationPlan`。这是相比 v0.1 草案的关键升级。

```typescript
export interface PatchSetApplicationPlanInput {
  patchSet: PatchSet;
  document: PRDDocument;
  materials?: Material[];
  patchIds?: PatchId[];               // 期望执行的子集，缺省即 PatchSet 全集
  appliedPatchIds?: PatchId[];        // 已经应用过的 patch（来自 currentDocument）
}

export interface ApplicationPlanIssue {
  patchId?: PatchId;                  // 若为 PatchSet 级问题则缺省
  code: string;                       // 例如 'patch-not-in-set'、'conflict-delete-replace'
  message: string;
  severity: 'error' | 'warning';
}

export interface ApplicationPlan {
  executablePatchIds: PatchId[];      // 按 PatchSet 原始顺序，可立即执行
  skippedPatchIds: PatchId[];         // 已在 appliedPatchIds 中，幂等跳过
  conflictingPatchIds: PatchId[];     // 同批内冲突，不可执行
  invalidPatchIds: PatchId[];         // 单条 patch refs/business 校验失败
  issues: ApplicationPlanIssue[];     // error + warning 全集
  errors: string[];                   // 仅 error 文案，向后兼容 string[] 调用方
  warnings: string[];                 // 仅 warning 文案
}

export function buildPatchSetApplicationPlan(
  input: PatchSetApplicationPlanInput
): ApplicationPlan;
```

兼容性说明：原 `validatePatchSetApplicationPlan` 不再存在，所有调用方迁移到 `buildPatchSetApplicationPlan`。若只关心错误字符串，读 `plan.errors` 即可。

职责：

- 检查传入的 `patchIds` 都属于该 PatchSet（不属于 → 计入 `issues`，patch 不进入任何输出桶）。
- 检查 `patchIds` 没有重复。
- 执行顺序按 PatchSet 内原始顺序稳定化。
- `appliedPatchIds` 中的 patch 进入 `skippedPatchIds`，不参与冲突计算。
- 未应用 patch 先跑静态 refs 和 business rules；失败者进 `invalidPatchIds`。
- 通过单条校验后再做同批冲突分析；冲突者进 `conflictingPatchIds`，**冲突中的 patch 全部移出 `executablePatchIds`**（即同一冲突组内所有参与方都不可执行，避免顺序歧义）。
- 同一 patch 不会同时出现在 `executablePatchIds` 与 `conflictingPatchIds` / `invalidPatchIds`。

冲突规则（error 级，必须阻断）：

| 规则 | 描述 |
|---|---|
| `conflict-delete-replace-block` | 同一 block 同时有 `delete` 和 `replace` |
| `conflict-text-range-overlap` | 同一 block 的 text-block patch range 重叠（`delete` 与 `replace` 之间任意组合） |
| `conflict-move-delete-block` | 同一 block 同时被 `move` 和 `delete` |
| `conflict-duplicate-patch-id` | `patchIds` 入参重复 |

非阻断规则（warning 级，不影响 `executablePatchIds`）：

| 规则 | 描述 |
|---|---|
| `warning-mark-out-with-insert` | 某 section 同批同时 `mark-out` 且收到 `insert`。schema 只发 warning，不裁决；最终是否执行由 `patch-engine` 策略决定。 |
| `warning-linked-material-marked-out` | 引用的 material 在同批被 `mark-out` |

设计原则：

- schema 包**只识别能纯静态判断的冲突**。需要语义判断的（例如"两条 patch 是否真的改了同一个事实"）一律不进入冲突检测。
- 函数不修改 session，不生成 apply 后的 document。
- warning 永不阻断；error 永远阻断。两者不交叉。

这条调整把 v0.1 草案中"warning 文案/由 patch-engine 决策"的矛盾彻底拆开：schema 永远不阻断 mark-out + insert，只发出 warning；patch-engine 拿到 warning 后自己决定是直接执行、还是降级为 manual-review。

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
    currentDocumentId?: DocumentId;   // 显式指定可避免自动派生
    reviewerId?: string;
    materials?: Material[];
  }
): ReviewSession;
```

默认行为：

- `originalDocument` 原样保留。
- `currentDocument` 从 original 派生：
  - `id`：**基于 `originalDocument` 的 base slug 派生，避免无限叠加 `-current` 后缀**。规则：
    - 若 `originalDocument.id` 不以 `-current` 结尾，则 `id = ${originalDocument.id}-current`。
    - 若 `originalDocument.id` 已以 `-current` 结尾（即 original 自己就是某 session 的派生），则 `id = originalDocument.id`（保持不变，由调用方保证场景合法），并要求 `originalDocument.derivedFromDocumentId` 存在。
    - 如果 caller 显式提供 `options.currentDocumentId`，则直接采用而不派生。
  - `derivedFromDocumentId = originalDocument.id`
  - `versionId = 'current-v0'`
  - `revision = 0`
  - `appliedPatchIds = []`
- session 初始化空 iterations / patchSets / discussions / reviewActions。
- 派生出的 `currentDocument.id` 仍必须通过 `ZDocumentId.safeParse`，否则抛错，保证不会因为奇怪的 base slug 生出非法 ID。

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
      text: '...',                 // 截断后的 originalPayload 字符串化结果
      truncated: false             // 上层据此决定是否显示"查看完整原文"按钮
    }
  ],
  status: 'pending'
}
```

注意：`truncated` 是 fallback 路径专属的额外字段，对应 `ZEvidence` schema 的可选 boolean，不影响其它来源的 evidence。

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

`Schemas` 与 §5 的 `index.ts` re-export 共存的理由：
- **按名查表**：测试和调试时可以用 `Schemas['PatchSet']` 这种字符串索引动态选 schema，避免大量条件分支。
- **未来 JSON Schema 导出**：§15 预留的 JSON Schema 导出会以 `Schemas` 为唯一遍历入口。
- **静态枚举校验**：`as const` 确保新增 schema 必须同步加入 `Schemas`，CI 中用 `keyof typeof Schemas` 做完整性检查。

如果未来发现这些用途都失效，可直接删除 `Schemas` 聚合对象，仅保留命名 import。

---

## 12. 测试设计

### 12.0 测试策略概览

测试运行器：`vitest`，单一配置 `vitest.config.ts`，所有 `__tests__/*.test.ts` 自动发现。CI 期望命令：

```bash
pnpm --filter @prd-patch-loop/schema test          # 全量
pnpm --filter @prd-patch-loop/schema test:watch    # 本地开发
pnpm --filter @prd-patch-loop/schema test:smoke    # 仅性能/规模
```

测试分四层，从快到慢、从单一到复合：

| 层 | 文件 | 内容 | 期望耗时 |
|---|---|---|---|
| 1. parse / schema | `parse.test.ts`、`document.test.ts`、`patch.test.ts` | 单条 schema 的结构校验、enum、必填、默认值 | < 50 ms 总计 |
| 2. validator / 业务 | `application-plan.test.ts`、`session.test.ts` | 引用、business rules、bundle、application plan | < 200 ms 总计 |
| 3. ids / factories / fallback | `ids.test.ts`、`factories.test.ts`、`fallback.test.ts` | 工厂、ID 生成、fallback patch | < 100 ms 总计 |
| 4. smoke / 性能 | `smoke.test.ts` | 大规模数据、O(n²) 回归 | 单测 < 500 ms，整体 < 2 s |

所有测试都使用同一套 fixtures，避免每个用例手写裸 JSON。fixtures 自身也要通过 schema 校验作为兜底（在 `helpers.ts` 中做一次 `parseReviewSession(fixture)`），防止"测试用例数据不合法但因为没走 schema 路径而漏过"。

### 12.1 测试夹具与辅助函数

#### 12.1.1 `__tests__/fixtures/`

提供最小合法对象，所有用例都从 fixtures 衍生（克隆 + 局部 mutate），避免 case 之间互相污染：

```typescript
// fixtures/document.ts
export const minimalPRDDocument: PRDDocument = { /* 1 section, 1 block */ };
export const richPRDDocument: PRDDocument = { /* 3 sections, list block, table block */ };

// fixtures/patch-set.ts
export const minimalPatchSet: PatchSet = { /* 1 patch，replace block */ };
export const mixedPatchSet: PatchSet = { /* 涵盖 insert/delete/replace/move/mark-* */ };

// fixtures/review-session.ts
export const minimalReviewSession: ReviewSession;
export const sessionWithHistory: ReviewSession;     // 含已 applied PatchSet
export const sessionWithDiscussion: ReviewSession;  // 含 discussion / reviewAction
```

每个 fixture **必须**满足：

- 通过对应 `parse*` 函数。
- 通过 `validateDocumentUniqueness` / `validateReviewSessionBundle`（对会进入 session 的部分）。
- 字面常量导出，不依赖 `Date.now()` / `Math.random()`。

#### 12.1.2 `__tests__/helpers.ts`

```typescript
// 深克隆 + 类型保持。fixtures 是 readonly，需要 mutate 时统一走这里。
export function clone<T>(value: T): T;

// 在 fixture 上做局部修改后返回新对象，函数式 API：
export function withMutation<T>(value: T, mutate: (draft: T) => void): T;

// 断言 validator 返回的错误数组中包含给定 code（用于 ApplicationPlanIssue 这类带 code 的）
export function expectIssue(
  issues: ApplicationPlanIssue[],
  code: string,
  patchId?: PatchId
): void;

// 断言 string[] 中至少一条匹配 substring（用于旧式字符串校验）
export function expectErrorContaining(errors: string[], substring: string): void;

// fixture 自检：所有 fixtures 必须先通过本函数才能进入测试。
export function assertFixturesAreValid(): void;
```

`smoke.test.ts` 之外的所有测试都必须先在 `beforeAll` 调用 `assertFixturesAreValid()` 一次，确保 fixture 自身合法。

### 12.2 `parse.test.ts`

| 场景 | 期望 |
|---|---|
| `parsePRDDocument(minimalPRDDocument)` | 成功，返回 deep-equal 对象 |
| `parsePRDDocument({ ...minimal, schemaVersion: '0.2' })` | 抛 `ZodError`，错误信息包含 `'expected "0.3"'` 与 `'received "0.2"'` |
| `safeParsePRDDocument({ ...minimal, schemaVersion: '0.2' })` | `success: false`，`error.issues[0].path` 包含 `'schemaVersion'` |
| `parsePatchSet({})` | 抛错，错误信息包含必填字段名 |
| `safeParsePatchSet(notAnObject)` | `success: false` |
| `parsePRDDocument` 对默认值的应用 | 输入缺 `revision` / `appliedPatchIds`，输出含 `revision === 0`、`appliedPatchIds === []` |
| `parseReviewSession(minimalReviewSession)` | 成功 |
| `safeParseReviewSession` 在 path 上回包错位置 | `error.issues[0].path` 形如 `['patchSets', 0, 'patches', 1, 'evidence']` |

执行性确认：所有用例都是 pure function 调用，无副作用，期望 < 5 ms / case。

### 12.3 `document.test.ts`

| 场景 | 期望 |
|---|---|
| 合法 minimal/rich PRDDocument parse | 成功 |
| 顶层 `annotations` 数组合法 | 成功 |
| 顶层 `relatedMaterialIds` 数组合法 | 成功 |
| 不带顶层 `annotations` | 成功，且字段 undefined（**不**自动填空数组——保持可选区分 "未提供" / "明确空") |
| 重复 sectionId（同 document 内两 section 同 id） | `validateDocumentUniqueness` 返回错误，文案含 path `sections[0].id` 与 `sections[1].id` |
| 重复 blockId（跨 section） | 同上，path 标到两个具体路径 |
| list item id 与 block id 碰撞 | 同上，error code 区分 "block-block 碰撞" vs "block-listitem 碰撞" |
| `collectDocumentRefs` 收集所有 sectionId / blockId / list item id | 返回的 `blockIds` size = 实际数量；`blockIdToPath` 指向正确路径 |
| `collectDocumentRefs.blockIdToText` 对 paragraph block 返回 text；对 list block 返回 undefined | 显式断言 |
| `appliedPatchIds` 重复（可选检查） | 返回 warning 或 error（按 §8.2 实现选择，测试需对齐实现） |
| 顶层 `relatedMaterialIds` 重复 | 返回 warning（可选检查） |

### 12.4 `patch.test.ts`

针对 §8.4 的 operation-target 矩阵每一行都要至少一个正例 + 一个反例：

| Operation × Target | 正例 | 反例 |
|---|---|---|
| `insert` × block (before/after) | OK | `insert` × document → error |
| `insert` × section (inside/end) | OK | `insert` × block (inside) → error |
| `delete` × block | OK | — |
| `delete` × text-block (缺 range) | — | 缺 `target.range` → error |
| `replace` × text-block | range slice 与 originalText 一致 → OK | originalText 不匹配 → error |
| `replace` × block | 有 `replacementBlock` 或 `newText` → OK | 两者都缺 → warning（按实现） |
| `move` × block | `to.sectionId` 存在 → OK | `to.sectionId` 与 `to.blockId` 都缺 → error |
| `mark-tbd` × {block, text-block, section, document} | 每类 1 个正例 | — |
| `mark-out` × block (scope=block) | OK | `mark-out` × block 但 scope='section' → error（scope 与 target kind 不一致） |
| `link-material` × {block, section, document} | 每类 1 个正例 | materialId 不存在 → error |
| `annotate-design` × material | OK | `annotate-design` × block → error |
| `modify-design` × material | OK；`execution.resultMaterialId` 存在 → OK | execution.resultMaterialId 不存在 → error |
| `manual-review` × document | OK，能通过 `validatePatchBusinessRules` | — |

加 cross-cutting：

| 场景 | 期望 |
|---|---|
| `Patch.type !== Patch.operation.type` | `parsePatch` 抛错（superRefine 触发） |
| text-block range.text 与 slice 不一致 | error |
| text-block range.end > targetText.length | error |
| `delete.originalText` 存在但与 slice 不一致 | error |
| evidence 数组为空 | error（`.min(1)` 触发） |
| `Patch.title` 超过 80 字符 | error |
| `Patch.confidence` 超出 [0,1] | error |

### 12.5 `session.test.ts`

| 场景 | 期望 |
|---|---|
| `minimalReviewSession` bundle | 通过 |
| `sessionWithHistory` bundle | 通过 |
| `sessionWithDiscussion` bundle | 通过 |
| discussion.patchId 指向不存在 patch | error，文案含 discussion path |
| reviewAction.discussionId 指向不存在 discussion | error |
| reviewAction.patchIds 中含不存在 patch | error |
| patchSet.iterationId 不在 session.iterations 内 | error |
| reviewIteration.patchSetId 指向不存在 PatchSet | error |
| reviewIteration.repairOfIterationId 指向不存在 iteration | error |
| 历史 PatchSet base revision < currentDocument.revision，bundle 不报 revision 错（使用 `revisionMode: 'skip'`） | 通过 |
| 历史 PatchSet baseDocumentId ≠ currentDocument.id | error（基础引用不匹配，独立于 revision） |
| material.markers[].linkedPatchIds 指向不存在 patch | error |
| material.relatedSectionIds 指向不存在 section | error |
| material.relatedBlockIds 指向不存在 block | error |
| patch.supersedesPatchIds 指向不存在 patch | error |
| `createReviewSession(...)` 输出过 bundle 校验（工厂↔校验闭环） | 通过 |
| 同一 patch id 在不同 PatchSet 中重复（跨 PatchSet 重复） | error，文案含两次出现的 PatchSet id |

### 12.6 `application-plan.test.ts`

针对 §8.8 的新 `ApplicationPlan` 结构，每个字段都需要至少一个用例：

| 场景 | 期望 |
|---|---|
| 全部合法、无冲突 | `executablePatchIds` 按 PatchSet 原始顺序，`skipped`/`conflicting`/`invalid` 都为空 |
| `executablePatchIds` 与 PatchSet 内顺序一致 | 强断言下标顺序 |
| 单条 patch ref 不存在（block 不存在） | `invalidPatchIds` 含该 patch；`executable` 不含；`issues` 有对应 code |
| 单条 patch business rule 失败 | `invalidPatchIds` 含该 patch |
| 同一 block 同时有 `delete` + `replace` | 两条都进 `conflictingPatchIds`；两条都不在 `executable`；`issues.code === 'conflict-delete-replace-block'` |
| 同一 block 的 text-block range 重叠 | 两条都进 conflicting；code `'conflict-text-range-overlap'` |
| 同一 block 同时 `move` + `delete` | 两条都进 conflicting；code `'conflict-move-delete-block'` |
| 同一 section 同批 `mark-out` 且收到 `insert` | **都进 `executable`**；`warnings` 含对应 code；`errors` 为空 |
| linked material 同批被 `mark-out` | warning，不阻断 |
| `patchIds` 入参不属于该 PatchSet | `issues` 含 `'patch-not-in-set'`，patch 不在任何输出桶 |
| `patchIds` 入参重复 | error，`'conflict-duplicate-patch-id'` |
| 传入空 `patchIds: []` | 所有桶都为空，`issues`/`errors`/`warnings` 都为空 |
| `appliedPatchIds` 含某 patch | 该 patch 进入 `skipped`；不参与冲突计算（即使它与其它 patch 在物理上冲突） |
| `appliedPatchIds` 和 `patchIds` 都含某 patch | 该 patch 仅出现在 `skipped`，不重复 |
| `plan.errors` 仅含 severity=error 的文案 | 数量匹配 `issues.filter(i => i.severity === 'error').length` |
| `plan.warnings` 仅含 severity=warning | 数量匹配 |

执行性确认：每个用例只调一次 `buildPatchSetApplicationPlan`，无 I/O，期望 < 10 ms / case。

### 12.7 `ids.test.ts`

| 场景 | 期望 |
|---|---|
| 同一 `GenerateBlockIdInput` 重复调用 | 同一 ID（hash 确定性） |
| 同一文本不同 `localOccurrence` | 不同 ID |
| 同一 occurrence 但 contentForHash 不同 | 不同 ID（hash 反映内容） |
| 有 `nativeToken` 时优先使用 token 派生 | ID 包含 token 段，与无 token 输入不同 |
| AI 新增 block 使用 `sourcePatchId + contentForHash` | ID 稳定且可复现 |
| 中文标题 slug fallback 不产生空 ID | ID 非空且匹配 `ZBlockId` regex |
| 仅 emoji / 全标点 标题 fallback | ID 非空，含 hash 段保底 |
| `generateSectionId(num, title)` 稳定 | 相同入参 → 相同 ID |
| `generateDocumentId(title)` 中文 fallback | 非空 |
| `generatePatchId(iterationId, label, index)` | 相同入参 → 相同 ID；不同 index → 不同 ID |
| `generateAnnotationId(seed)` | 相同 seed → 相同 ID |
| `makeUniqueId('blk-foo', new Set())` | `'blk-foo'` |
| `makeUniqueId('blk-foo', {'blk-foo'})` | `'blk-foo-2'` |
| `makeUniqueId('blk-foo', {'blk-foo', 'blk-foo-2'})` | `'blk-foo-3'` |
| `makeUniqueId('blk-foo-2', {'blk-foo-2'})`（**suffix 不嵌套**） | `'blk-foo-3'` |
| `makeUniqueId('blk-foo-2', {'blk-foo-2', 'blk-foo-3'})` | `'blk-foo-4'` |
| `makeUniqueId('blk-foo-1', {'blk-foo-1'})`（`-1` 不识别为 suffix） | `'blk-foo-1-2'` |
| `makeUniqueId('blk-foo-final', {'blk-foo-final'})` | `'blk-foo-final-2'`（非数字 suffix 不嵌套识别） |
| 返回的 ID 通过 `ZBlockId.safeParse` | 所有用例追加断言 |

### 12.8 `factories.test.ts`

| 场景 | 期望 |
|---|---|
| `createEmptyPRDDocument('Title')` 通过 `parsePRDDocument` | 通过 |
| `createEmptyPRDDocument` 输出通过 `validateDocumentUniqueness` | 无错误 |
| `createEmptyPRDDocument` 默认值符合 §9.1 | `revision === 0`、`versionId === 'v0'`、`sections === []` |
| `createEmptyPRDDocument` 自定义 `now` / `documentId` | 字段被尊重 |
| `createReviewSession(title, doc)` 输出过 `parseReviewSession` | 通过 |
| `createReviewSession` 输出过 `validateReviewSessionBundle` | 无错误（工厂↔校验闭环） |
| `createReviewSession` 的 `currentDocument.id` 派生 | `${original.id}-current` |
| `createReviewSession` 当 `original.id` 已以 `-current` 结尾 | `currentDocument.id === original.id`；且要求 `original.derivedFromDocumentId` 存在 |
| `createReviewSession({currentDocumentId})` 显式 ID | 直接采用该 ID |
| `createReviewSession` 派生 ID 不符合 `ZDocumentId` regex（构造极端 base） | 抛错 |
| `createAnnotation({text})` 通过 `ZAnnotation.parse` | 通过 |
| `createAnnotation` 带 `sourcePatchId` | 字段写入 |
| `createReviewIteration` 输出通过 `ZReviewIteration.parse` | 通过 |

### 12.9 `fallback.test.ts`

| 场景 | 期望 |
|---|---|
| `createManualReviewFallbackPatch({iterationId, reason})` 通过 `parsePatch` | 通过 |
| fallback 通过 `validatePatchBusinessRules`（document target + manual-review type） | 无错误 |
| fallback `target.kind === 'document'`，无 blockId / materialId | 强断言 |
| fallback `evidence[0].sourceType === 'ai'`、`source === 'llm-validation-fallback'` | 强断言 |
| `reason` 写入 fallback patch（可通过 evidence 或 operation.note 检索） | 断言包含 |
| `originalPayload` 长度 ≤ MAX | `evidence[0].text === serialized`，`truncated === false`（或 omitted） |
| `originalPayload` 长度 > MAX | `evidence[0].text.length === MAX`，`truncated === true` |
| `originalPayload === undefined` | `evidence[0].text` 为占位文本（如 `'<no payload>'`），不抛错 |
| `originalPayload` 是嵌套对象 | 字符串化后截断 |
| 不同 `fallbackIndex` 生成不同 patch id | 强断言 |
| 同一输入（iterationId + reason + fallbackIndex）多次调用 | 生成相同 patch id（确定性） |
| fallback patch 通过 `validatePatchSetRefs`（即不会因为残留 ref 失败） | 无错误 |

### 12.10 `smoke.test.ts`

性能与规模回归。所有用例使用 `performance.now()` 测量，阈值留 50% 余量避免 CI 抖动：

| 场景 | 规模 | 期望耗时（单次） |
|---|---|---|
| `parsePRDDocument` on 1000 blocks / 50 sections | 1000 blocks | < 100 ms |
| `validateDocumentUniqueness` on 1000 blocks | 1000 blocks | < 50 ms |
| `validateReviewSessionBundle` on session with 100 iterations + 100 PatchSets + 500 patches | 中等 session | < 500 ms |
| `buildPatchSetApplicationPlan` on PatchSet with 100 patches | 100 patches | < 100 ms |
| `collectDocumentRefs` on 1000 blocks | 1000 blocks | < 30 ms |
| O(n²) 回归：bundle 校验耗时 vs block 数量（100, 500, 1000） | 三档 | 1000 档耗时 / 100 档耗时 < 25（线性增长容忍） |

smoke 用例使用确定性生成器（基于种子的伪随机）构造数据，避免 flakiness：

```typescript
// helpers.ts
export function generateLargeDocument(seed: number, blocks: number, sections: number): PRDDocument;
export function generateLargeSession(seed: number, iterations: number, patchSets: number): ReviewSession;
```

注意：smoke 测试在 CI 上独立 job 跑，不阻塞主测试；本地用 `pnpm test:smoke` 触发。如果将来加入 `ValidationContext` 缓存（§15），smoke 的耗时阈值会显著下降，届时同步调低。

### 12.11 测试可执行性自检清单

每个 case 落地前应能回答以下问题，否则不进入实现：

1. 输入对象的构造路径是否能 100% 用 fixtures + helpers 表达？（不允许测试里裸写完整 PatchSet JSON）
2. 期望输出是单值断言还是结构化匹配？结构化匹配的字段路径是否明确？
3. 是否同时验证"正例不报错"和"反例报特定错"两个方向？
4. 对返回 `string[]` 的旧式 validator，是否只用 `expectErrorContaining(errors, substring)` 匹配关键词，避免脆性的精确字符串比较？
5. 对返回 `ApplicationPlan` 的新式 validator，是否同时断言 `issues` 中的 `code`（稳定）和"该 patch 在哪个桶里"（语义）？
6. 用例是否 deterministic？任何用到 `Date.now()` / `Math.random()` 的工厂都必须传入 `now` / `seed`。
7. 用例是否独立？两个用例共享同一 fixture 时，必须通过 `clone` 隔离。

### 12.12 测试覆盖率门槛

启用 `vitest --coverage`，门槛：

- `src/validators.ts`：≥ 95% line / 90% branch
- `src/ids.ts`：≥ 95% line
- `src/fallback.ts`：100% line（文件小且关键）
- `src/factories.ts`：≥ 90% line
- 其它文件：≥ 80% line

`src/__tests__/` 自身不计入覆盖率。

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
   - `buildPatchSetApplicationPlan`（返回结构化 `ApplicationPlan`，见 §8.8）
   - `validatePatchSetRefs` 的 `revisionMode`
7. 将当前 ID helpers 移入 `ids.ts`，升级 `generateBlockId(input)`，落 `makeUniqueId` 的 suffix 不嵌套规则。
8. 将 `createEmptyPRDDocument`、`createReviewSession` 移入 `factories.ts`，按 §9.2 处理 `-current` 派生。
9. 新增 `fallback.ts`，evidence 加 `truncated` 标志。
10. 按 §12 落 fixtures、helpers、所有测试文件；smoke 单独 CI job。
11. **归档**顶层 `PRD-Patch-Loop-Schema.ts`：移入 `archive/PRD-Patch-Loop-Schema.v0.3-draft.ts` 并加 README 注明"已迁移至 `packages/schema`，仅作历史参考"。**不**保留临时 re-export，避免长期出现两份权威 schema。

---

## 14. 验收标准

完成 `packages/schema` 后，应满足：

- `pnpm --filter @prd-patch-loop/schema typecheck` 通过。
- `pnpm --filter @prd-patch-loop/schema test` 通过，覆盖率达到 §12.12 门槛。
- `pnpm --filter @prd-patch-loop/schema test:smoke` 通过，符合 §12.10 阈值。
- `madge --circular src/` 报告 0 循环。
- 其他包只从 `@prd-patch-loop/schema` import 类型和函数。
- `ReviewSession` 可以作为唯一持久化对象 parse 和 bundle 校验。
- document-level `mark-tbd` / `manual-review` / `link-material` 有明确落点。
- invalid LLM patch 可以通过 `createManualReviewFallbackPatch` 降级为合法 patch，且 evidence `truncated` 标志按 §10.1 行为正确。
- 重复 blockId / sectionId / list item id 能被校验发现。
- 历史 PatchSet 不会因为 current document revision 变化而被 bundle 校验误判为坏数据。
- `buildPatchSetApplicationPlan` 输出的 `executable/skipped/conflicting/invalid` 四桶互斥；`errors` 与 `warnings` 永不交叉。
- 顶层 `PRD-Patch-Loop-Schema.ts` 已归档，仓库中不存在两份并行权威 schema。

---

## 15. 后续扩展预留

暂不实现，但设计上保留空间：

- `ValidationIssue[]` 替代 `string[]`，包含 `code`、`severity`、`path`。
- `ValidationContext` 缓存对象：把 `collectDocumentRefs`、材料 ID Set、patchId Set 的扫描结果封装成一个对象，统一传给所有 validator，避免多个校验函数各自重复遍历 block tree。接口形如：
  ```typescript
  interface ValidationContext {
    documentRefs: DocumentRefs;
    materialIds: ReadonlySet<MaterialId>;
    patchIds: ReadonlySet<PatchId>;
  }
  function buildValidationContext(session: ReviewSession): ValidationContext;
  ```
- 数据迁移器：`migrateReviewSession(data, targetVersion)`。配套 §6.1 的严格 schemaVersion 校验，提供唯一升级路径。
- JSON Schema 导出：用于 LLM output schema 或 API 文档。
- 更严格的 ID branded type。
- revision history：从 `ReviewAction[]` 升级为 document-level `revisionHistory[]`。
- material orphan reference 策略：ignored / deleted material 的历史引用展示为 warning。

---

## 16. 推荐实现顺序

测试与实现并行，每完成一层立刻补对应测试，避免最后一次性补测试。

1. 先落包骨架与 `index.ts` 出口。
2. 拆 `primitives.ts`、`document.ts`、`material.ts`、`patch.ts`、`review.ts`，确保 parse 与现有草案等价。
3. **同步落 `__tests__/fixtures/` 与 `helpers.ts`**，让后续每层都能用 fixtures 写测试。
4. 补 `PRDDocument.annotations` / `relatedMaterialIds`。
5. 落 `parse.ts`、`schemas.ts`；同步落 `parse.test.ts` 与 `document.test.ts`。
6. 落 `validators.ts`，先覆盖现有校验，再补唯一性和 bundle；同步落 `patch.test.ts`、`session.test.ts`。
7. 落 `validators.ts` 的 `buildPatchSetApplicationPlan`；同步落 `application-plan.test.ts`。
8. 落 `ids.ts`；同步落 `ids.test.ts`，覆盖 `makeUniqueId` suffix 不嵌套规则。
9. 落 `factories.ts`、`fallback.ts`；同步落 `factories.test.ts`、`fallback.test.ts`。
10. 最后落 `smoke.test.ts`，触发 O(n²) 回归保护。
11. 再让 `parser`、`patch-engine`、`llm-client` 依赖该包。

---

*文档版本：v0.1 · 面向 `packages/schema` 文件级实现*
