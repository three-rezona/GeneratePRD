# PRD Patch Loop · Agent 工作规则

> 这份文件是仓库级 agent 指令文件，所有 AI 编码助手（Codex、Claude、Cursor、Aider 等）启动时优先阅读。
> 包级别的特定约束放在 `packages/<name>/AGENTS.md`，会自动叠加在本文件之上。
> Claude 特有的工具使用提示（Edit vs Write 等）放在 `CLAUDE.md`，与本文件互补。

---

## 1. 项目一句话定位

PRD Patch Loop 让 LLM 对 PRD 文档提出**可校验、可逐条审阅、可降级为人工审查**的 patch。

`packages/schema` 是所有数据契约的唯一来源；所有其它包都依赖它，**反过来不行**。

## 2. 包依赖方向（硬规则）

```text
schema       ← parser, patch-engine, llm-client, ui
parser       ← patch-engine, ui
patch-engine ← ui
llm-client   ← patch-engine
```

- 任何反向 import 都视为 bug。
- CI 用 `pnpm madge --circular packages/` 兜底，0 容忍。
- 跨包 import 只允许走包名（如 `@prd-patch-loop/schema`），**不**允许走相对路径或 `src/...` 深路径。

## 3. 权威性顺序

发生分歧时按以下顺序判断：

1. **`packages/schema` 的 Zod schema 与 TypeScript 类型**——绝对权威。
2. **当前通过测试的代码**——次权威。
3. **设计文档（`docs/PRD-Patch-Loop-*.md`）**——参考。过期请提 PR 修文档，**不要**改 schema 适配文档。

不允许凭"我觉得设计文档这样写了"就去改类型；先看类型，再看代码，再看文档。

## 4. 常用命令

```bash
pnpm -r typecheck                                  # 全仓 typecheck
pnpm -r build                                      # 全仓 build
pnpm --filter @prd-patch-loop/schema test          # 单包测试
pnpm --filter @prd-patch-loop/schema test:smoke    # 性能/规模
pnpm madge --circular packages/                    # 循环依赖检查
```

约束：

- 只用 `pnpm`，不要用 `npm` / `yarn`。
- 跨包测试统一用 `--filter <name>`，不要 `cd packages/x && pnpm test`。
- 改完代码先 `typecheck` 再 `test`，不要直接跑全量浪费时间。

## 5. 改动约定

- **改任何 schema 字段**：必须同时改对应 fixtures、tests，并搜索下游引用确认无破坏。
- **改 `SCHEMA_VERSION`**：必须先写迁移器（细则见 `packages/schema/AGENTS.md`）。
- **加新 runtime 依赖**到 `packages/schema`：禁止；该包唯一允许的运行时依赖是 `zod`。
- **加新 runtime 依赖**到其它包：先在 PR 描述里说明理由（包大小、license、维护活跃度）。
- **删文件**：先 `grep -r` 确认无下游 import，再删。
- **不要**在仓库根目录创建散落的脚本或文档，统一放 `scripts/` 或 `docs/`。
- **不要**在测试外目录留 `console.log` / `debugger` / `TODO without owner`。

## 6. 提交与 PR

- commit message 用英文，格式 `<scope>: <imperative subject>`，例如：
  - `schema: add truncated flag to evidence`
  - `patch-engine: fix off-by-one in text range apply`
- 一个 commit 一个原子修改；不要把 schema 改动和下游适配混在同一个 commit。
- PR 标题同 commit message 规则；PR 描述要写"做了什么、为什么、怎么验证"。
- PR 必须通过 CI（typecheck + test + madge）才能合入；不能 force push 主干。

## 7. Agent 工作模式（适用所有 AI 助手）

- **改代码前先看现状**：跑 `pnpm --filter <pkg> typecheck` 确认基线干净，再动手。
- **小步推进**：改完一处停下来确认（typecheck / 跑相关测试），再改下一处；不要一口气改 10 个文件。
- **遇到不确定的设计决策，停下来问**，不要默默替用户做选择。
- **不要捏造 API**：调用任何包内函数前先用 grep 或 read 确认它存在、签名正确。
- **不要在没读测试的情况下"修复"测试**：如果测试失败，先理解它为什么失败，而不是改测试让它过。
- **错误信息要可定位**：所有抛出的 Error / validator 返回的字符串都必须能让人一眼看出"哪条数据、哪个字段、为什么"。
- **变更前后保持 diff 最小**：不顺手重排 import、不顺手改无关代码的格式。

## 8. 文件命名与目录约定

- 包名：`@prd-patch-loop/<name>`，目录 `packages/<name>/`。
- 源码：`packages/<name>/src/`。
- 测试：与被测文件同包，放在 `__tests__/`，文件名 `<topic>.test.ts`。
- Fixtures：`__tests__/fixtures/`，测试 helper 放 `__tests__/helpers.ts`。
- 文档：仓库级文档 `docs/`，包级补充 README 放 `packages/<name>/README.md`。
- 归档：废弃文档移入 `archive/<name>.md` 并加 README 注明状态。

## 9. 文档地图

| 想看什么 | 去哪 |
|---|---|
| schema 包详细技术设计 | `docs/PRD-Patch-Loop-Packages-Schema-Tech-Design-v0.1.md` |
| 系统级技术设计 | `docs/PRD-Patch-Loop-Tech-Design-v0.1.md` |
| 实现笔记 | `docs/PRD-Patch-Loop-Implementation-Notes-v0.3.md` |
| 数据 schema 草案（即将归档） | `docs/PRD-Patch-Loop-Schema.ts` |
| 包级 agent 规则 | `packages/<name>/AGENTS.md` |
| Claude 工具特有提示 | `CLAUDE.md`（仅 Claude Code / Cowork 用户） |

---

*本文件遵循 [agents.md 约定](https://agents.md)；其它工具（Codex、Cursor、Aider 等）也会读它。修改时保持工具中立，不要写入特定 agent 的 API 调用。*
