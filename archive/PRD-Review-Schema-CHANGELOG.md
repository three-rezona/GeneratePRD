# PRD Review Schema · CHANGELOG

> 数据契约的版本演进记录。每次讨论中累积的变更，统一在这里登记后批量同步到 schema 和 spec 文件。
>
> **同步流程**：讨论 → 登记到 "待同步" → 批量改 .ts + .html → 移动到 "已同步" → 版本号 +1

---

## v0.2 · 2026-05-25 · 草案

本次同步来自前期讨论中累积的 9 项变更。触发点是用户提醒"上述过程有对需求的更改，有更新 schema 吗？"——确实没有，本次集中补齐。

### Schema 字段新增

**新增 Block 类型**

- `ImageBlock` — PRD 正文内嵌图片
  - 与 DesignAnnotations 区分：DesignAnnotations 是设计稿（带交互、带标注），ImageBlock 是 PRD 文档里嵌入的普通图（产品截图、流程图、状态机示意图）

**Change 字段扩展**

- `origin: 'ai-initial' | 'ai-regenerated' | 'user-added'` — 标识变更来源
- `archivedReason?: string` — 被重新分诊时归档的原因说明
- `replacedBy?: ChangeId[]` — 被替换为哪些新 change（用于审计追溯）
- `cascadePolicy?: 'silent' | 'prompt' | 'auto-undo'` — 依赖关系的连带处理策略

**ChangeStatus 枚举扩展**

- 新增 `'archived'` 状态（用于被重新分诊替换的旧 change，不删除，留作历史）

**SectionChanges 字段扩展**

- `retriageHistory?: RetriageRecord[]` — 重新分诊的历史记录
  - 每条 `RetriageRecord` 含 `timestamp`、`userInstruction`、`archivedChangeIds`、`newChangeIds`

**Affect 字段扩展**

- `promptStrategy?: 'pre-emptive' | 'on-arrival' | 'both'` — 跨段波及的提示策略
  - `pre-emptive` — 用户 accept 当前 change 时即弹提示
  - `on-arrival` — 用户到达被波及段时才弹
  - `both` — 双重提示

### 文档修正

- **设计原则 #5 名称修正**
  "AI 产物不可变" → "AI 产物批量不可变 · 单点可改"
  并明确列出 4 个允许的修改入口：单点讨论、段内重新分诊、全局重新分诊、用户手动新增

- **HTML spec 新增章节**
  插入第 08 节"变更生命周期 / 重新生成机制"，原第 08-10 节顺延为 09-11

- **PRDBlock 类型表**
  从 5 种扩展为 6 种（加入 image）

- **设计原则数量**
  保持 6 条，"校验先行"位置不变

### 来源追溯

| 触发讨论 | 对应变更 |
|---|---|
| "PRD 中可能有表格和图片" | ImageBlock |
| "AI 产物不可变，那拆分策略错了怎么改？" | origin / archivedReason / replacedBy / cascadePolicy / archived 状态 / retriageHistory / 原则 #5 修正 / 新增第 08 节 |
| "跨段波及的前置提示和到达时提示"（更早讨论） | promptStrategy |
| "AI 推断 vs 客观原文" | 保留现有 sourceType: 'ai'，文档强调视觉区分 |
| "依赖关系的连带处理"（更早讨论） | cascadePolicy |

---

## v0.1 · 2026-05-25 · 初版

最初的 schema 定稿。

### 包含的核心数据结构

1. **PRDDocument** — 结构化 PRD 内容树（5 种 block：paragraph / heading / list / table / code）
2. **SectionChanges** — 段内变更集合
3. **GlobalChanges** — 全局变更集合（section-out / new-section / cross-section）
4. **DesignAnnotations** — 设计图标注
5. **ReviewState** — 用户操作产生的运行时状态（IndexedDB）

### 关键设计决策

- Block ID 策略 C：路径 + 短哈希 (`blk-3-message@a7f3`)
- HTML 副留底，主轨用 Markdown
- 引用而非嵌入（changes 通过 blockId 引用 PRD）
- Zod runtime validation
- 配套 `validateBundle()` 跨文件一致性校验
