# Archive

本目录存放已被取代或废弃的历史文件，**仅作历史参考**，不应被任何实现代码或 CI 引用。

> 如果你是 AI agent 或新加入的开发者：**不要**读这里的文件来理解当前架构，所有权威文档都在 `docs/`，权威 schema 在 `packages/schema/src/`。

## 文件清单

| 文件 | 废弃原因 | 取代它的当前文档 |
|---|---|---|
| `PRD-Patch-Loop-Schema.v0.3-draft.ts` | 顶层 schema 草案，已按 `docs/PRD-Patch-Loop-Packages-Schema-Tech-Design-v0.1.md` §13 拆入 `packages/schema/src/` | `packages/schema/src/*` |
| `PRD-Review-Schema.ts` | 早期单文件 schema 实验，先于 Patch Loop 模型 | `packages/schema/src/*` |
| `PRD-Review-Schema-CHANGELOG.md` | 早期 schema 的 changelog | 由 git 历史与 `packages/schema/CHANGELOG.md`（待建）承担 |
| `PRD-Review-Schema-Spec.html` | 早期 schema 的 HTML 文档导出 | 由 §15 预留的"JSON Schema 导出"未来覆盖 |
| `PRD-Review-Demo.jsx` | 早期 UI 原型，已与当前 patch-engine / ui 设计脱节 | `packages/ui/`（待建） |
| `AI辅助PRD评审与需求梳理工具方案-v0.2.md` | 早期产品方案，已被 Patch Loop 系列文档取代 | `docs/PRD-Patch-Loop-Tech-Design-v0.1.md` |
| `AI辅助需求梳理工作流-v0.1.md` | 更早期的工作流构想 | 同上 |

## 归档原则

1. **不删，只归档**：保留 git 可追溯性和历史参考价值。
2. **不维护**：归档文件不再修复 typo、不再更新依赖、不参与重命名。
3. **不引用**：当前代码与文档不应再 import / link 归档文件；如果发现引用，视为 bug。
4. **可二次归档**：未来的废弃文件继续往这里放，按上表登记。

## 二次归档流程

将文件移入本目录时：

```bash
git mv <path> archive/<new-name>
# 然后在本 README 表格中加一行
git commit -m "archive: <reason>"
```
