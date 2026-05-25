# packages/schema · Agent 规则

> 这份文件先于 `src/` 的任何代码被读。违反这里的红线就是 bug，不是"风格选择"。
> 跨包规则见仓库根 `AGENTS.md`；本文件只管这一个包。

## 1. 包使命与红线

本包**只做**：
- Zod schema 与 TypeScript 类型
- ID 生成与稳定性辅助函数
- 工厂函数
- 结构校验 / 引用校验 / 静态业务校验
- manual-review fallback patch 工厂

本包**永远不做**（红线，遇到就停下来质疑需求）：
- ❌ apply patch 修改文档（去 `patch-engine`）
- ❌ 解析 markdown / html / pdf（去 `parser`）
- ❌ 调 LLM、修 prompt（去 `llm-client`）
- ❌ 读写 fs / db（去对应持久层）
- ❌ 维护 UI / 状态管理（去 `ui`）
- ❌ 引入 `zod` 之外的任何 runtime 依赖

想加属于以上之一的能力？停下来去对应包做，**不要为了图方便塞进来**。

## 2. SCHEMA_VERSION 升级流程

`SCHEMA_VERSION` 是合约级常量，任何升级都必须走完整流程：

**触发条件**：
- 字段必填性变更（optional → required 或反向）
- 字段类型变更
- enum 增删值
- 顶层结构变化

不触发：
- 加 optional 字段（向后兼容）
- 加 enum 值且默认值不变（取决于消费方，谨慎判断）

**升级 checklist**（缺一不可）：
1. 更新 `src/version.ts` 的 `SCHEMA_VERSION`
2. 在 `src/migrations/` 新增 `vX-to-Y.ts`
3. 更新所有 `__tests__/fixtures/`
4. 通过 `pnpm --filter @prd-patch-loop/schema test` 全量
5. 通过 `pnpm --filter @prd-patch-loop/schema test:smoke`
6. 在 PR 描述中通知 parser / patch-engine / llm-client 维护者

**不要**为了让旧测试通过而在 schema 中保留兼容字段——用 migrator。

## 3. 测试硬规则

- **从不**在测试里裸写完整 `PatchSet` / `ReviewSession` JSON；必须从 `__tests__/fixtures/` 衍生，配合 `helpers.ts` 的 `clone` / `withMutation`。
- **从不**用 `Date.now()` / `Math.random()` 不经参数化进入工厂；所有工厂接受 `now: string` / `seed: number`。
- **从不**对 `ApplicationPlan` 用错误字符串子串断言；用 `issue.code` 和"该 patch 在哪个桶"。
- **从不**对 `string[]` validator 用精确字符串相等；用 `expectErrorContaining(errors, substring)`。
- 新增测试用例必须自检：是否独立？是否 deterministic？fixture 是否覆盖？参见设计文档 §12.11。
- fixtures 自身必须先过 schema 校验，由 `beforeAll(assertFixturesAreValid)` 兜底。

## 4. ID 生成的稳定性合同

- `generateBlockId` / `generateSectionId` / `generateDocumentId` / `generatePatchId` / `generateAnnotationId` 都是**确定性**纯函数：相同输入永远产出相同输出。
- 任何修改它们的 PR 都必须跑 `pnpm test ids.test.ts` + smoke。
- **从不**在 ID 生成中引入：
  - `Date.now()`
  - `crypto.randomUUID()`
  - 任何非确定性时钟 / 随机源
- `makeUniqueId` 的 suffix 不嵌套规则（见设计文档 §7.2）是**测试覆盖的**，改这条逻辑必须先改测试。
- 中文标题、emoji、全标点等极端 slug 输入必须 fallback 到 hash，不允许产生空 ID。

## 5. 校验函数返回类型约定

- 大部分 validator 返回 `string[]`：空数组 = 成功，非空 = 错误。
- `buildPatchSetApplicationPlan` 返回结构化 `ApplicationPlan`，**不**降级为 `string[]`。
- 错误文案必须包含可定位路径：

  ```text
  Document doc-abc duplicate blockId blk-1-flow@a7f3
    at sections[0].blocks[2] and sections[1].blocks[0]
  ```

  反例（**不允许**）：

  ```text
  duplicate block id
  ```

- `ApplicationPlan.errors` 与 `warnings` 永不交叉；`executable / skipped / conflicting / invalid` 四桶互斥，同一 patch 不能同时出现在两个桶。
- warning 永不阻断 `executablePatchIds`；error 永远阻断。

## 6. 类型与导出约定

- 公共出口只走 `src/index.ts`；新增类型/函数必须从 `index.ts` re-export，否则视为内部。
- 下游包**永远从** `@prd-patch-loop/schema` 顶级入口 import，**不**走 `@prd-patch-loop/schema/src/...`。
- Branded type 在 MVP 不引入；ID 都是 `string` 别名。
- 不允许 `as any`、`@ts-ignore`、`@ts-expect-error`（极少数情况须在 PR 中说明）。

## 7. 常见陷阱（用反例教学）

- ✗ 在 fallback patch 里复用失败 patch 的 `target` / `evidence.refBlockId` / `materialId`。fallback 必须是干净的 document-level patch。
- ✗ 让 `material.ts` import `patch.ts`（违反 §4.1 依赖方向）。
- ✗ 让 `document.ts` import `patch.ts`。
- ✗ 在 schema 包里识别"两条 patch 是否真的改了同一个事实"——只做静态判断；语义判断交给 `patch-engine`。
- ✗ 用 `parse*` 处理来自 LLM / API Route 的不可信输入，应用 `safeParse*`。
- ✗ 把 `ApplicationPlan` 的 mark-out + insert 改成 error；它**永远**是 warning，由 patch-engine 决策。
- ✗ 自己写 `truncated` 截断逻辑；用 `fallback.ts` 顶部的 `MAX_FALLBACK_EVIDENCE_TEXT_LENGTH` 常量。
- ✗ 测试里直接构造 `PatchSet` 字面量；用 `fixtures/patch-set.ts` 衍生。

## 8. 改 schema 的安全 checklist

每次 PR 前自问：

- [ ] 我改的字段是否影响 `SCHEMA_VERSION`？
- [ ] fixtures 是否同步更新？
- [ ] 新字段是否在 `index.ts` re-export？
- [ ] 是否需要补对应 validator？
- [ ] 测试是否覆盖正例 + 反例？
- [ ] `pnpm --filter @prd-patch-loop/schema typecheck` 通过？
- [ ] `pnpm --filter @prd-patch-loop/schema test` 通过？
- [ ] 覆盖率门槛（设计文档 §12.12）满足？
- [ ] 下游包是否需要适配？（独立 commit）

## 9. 引用文档

| 想确认 | 看哪节 |
|---|---|
| 包目录结构 | 设计文档 §2 |
| 依赖方向 | 设计文档 §4.1 |
| ZEvidence 字段 | 设计文档 §4.4 |
| schemaVersion 不匹配处理 | 设计文档 §6.1 |
| ID 生成规则 | 设计文档 §7 |
| operation × target 矩阵 | 设计文档 §8.4 |
| `buildPatchSetApplicationPlan` 契约 | 设计文档 §8.8 |
| `makeUniqueId` 不嵌套规则 | 设计文档 §7.2 |
| 测试 fixtures 与 helpers | 设计文档 §12.1 |
| 验收标准 | 设计文档 §14 |

设计文档路径：`docs/PRD-Patch-Loop-Packages-Schema-Tech-Design-v0.1.md`
