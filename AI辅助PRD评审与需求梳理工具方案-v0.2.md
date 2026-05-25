# AI 辅助 PRD 评审与需求梳理工具方案 v0.2

> 本文整合 `AI辅助需求梳理工作流-v0.1.md` 与 `PRD-Review-Schema.ts`，把前者的方法论和后者的数据契约合并成一份可用于产品设计、原型验证和后续开发落地的统一方案。

---

## 0. 一句话定义

这是一个面向测试工程师的 AI 辅助需求梳理工具。它以原始 PRD 和设计稿为底座，让 AI 像代码 review 一样在原文上提出可追溯、可接受、可拒绝、可继续讨论的需求修改建议，帮助测试把残缺、混杂或有歧义的需求整理成一份完整、自洽、可测试的文档。

工具的目标不是让 AI 重写一份“看起来更完整”的 PRD，而是让用户在原始材料上逐条确认 AI 的增量修改，最终产出两类结果：

- 给人 review 的带痕迹版本：保留 diff、TBD、来源和讨论记录，用于和产品、设计对齐。
- 给 AI 生成测试用例的干净版本：应用已接受变更，保留未解决 TBD，结构清晰、边界明确。

---

## 1. 背景与核心问题

测试工程师经常在需求不完整时就需要开始写用例。现实材料通常包括：

- 一份残缺或过粗的 PRD。
- 几张混杂多个需求阶段的设计稿。
- PRD 评论、会议纪要、聊天记录等碎片信息。
- 本期 MVP 范围、暂不做范围、待定规则之间的模糊边界。

直接让 AI 根据这些材料生成用例风险很高，因为 AI 容易补出没有依据的规则。让 AI 另写一份整理版 PRD，也会丢失原文结构、上下文和责任边界。

因此，这个工具采用“原文底座 + AI 增量修改 + 人工逐条确认”的方式，让测试工程师可以先得到一份可 review 的需求整理结果，再用确认后的文档生成测试用例。

---

## 2. 产品定位

### 2.1 主要用户

主要用户是测试工程师，尤其是需要在 PRD 不完整、设计稿不完全对应本期范围时提前梳理需求和准备测试用例的人。

次要用户包括：

- 产品经理：回答工具整理出来的待澄清问题。
- 设计师：确认设计稿中哪些区域属于本期，哪些需要补图或调整。
- 工具开发者：基于本文和 schema 实现 Web 应用、数据校验和导入导出能力。

### 2.2 核心价值

- 降低测试对残缺 PRD 的处理成本。
- 让 AI 的补全和判断有依据、有痕迹、可回滚。
- 把文字 PRD、设计稿、评论和会议纪要汇聚到同一评审流程里。
- 产出一份既能给人确认，又能给 AI 继续生成用例的需求文档。

### 2.3 非目标

- 不替代产品经理最终定义需求。
- 不强制产品或设计补全文档。
- 不直接把 AI 生成内容当作最终需求。
- 不把工具做成纯聊天界面。

---

## 3. 核心原则

### 3.1 在原文上修改，而不是重写

PRD 原文和设计稿是工作底座。AI 的所有建议都以 diff、标注或 TBD 的形式挂在原始材料上。用户始终面对熟悉的原文结构，而不是一份脱离上下文的新文档。

### 3.2 文字和设计图同等重要

设计图不是附件，而是需求的另一种表达。很多规则只存在于 UI 中，例如按钮状态、空态文案、区域布局、非本期入口等。工具需要同时处理文字 PRD 和设计稿，并支持图文双向联动。

### 3.3 AI 负责建议，用户负责决策

AI 可以判断、补全、拆分、标注和提出问题，但每个变更都必须由用户接受或拒绝。AI 不能静默改写最终需求。

### 3.4 依据必须可追溯

每个 AI 变更至少关联一条来源依据，例如 PRD 原文、评论、会议纪要、聊天记录或 AI 推断说明。客观来源和 AI 推断需要在 UI 上有明确区分。

### 3.5 AI 产物批量不可变，单点可改

初始 AI 产物作为一批快照保存，避免用户边 review 边丢失原始判断。但单个变更可以通过以下入口更新：

- 对某个 change 继续讨论并重新生成。
- 对某个 section 重新分诊。
- 对全局变更重新分诊。
- 用户手动新增 change。

旧 change 不删除，进入 archived 状态，并记录被哪些新 change 替换。

---

## 4. 三态分诊框架

工具入口处，AI 先根据材料判断当前需求处于哪些处理状态。三态可以多选，也可以在评审过程中随时切换。

### 4.1 态 1：残缺扩展

材料不全，缺什么也不一定清楚。AI 基于标准 PRD 检查清单发现遗漏项，例如异常处理、权限、空态、埋点、性能、兼容性、网络失败、超时策略等。

典型动作：

- 在相关位置插入缺失项建议。
- 标记需要补充的规则。
- 标出设计稿中需要补图或缺状态的区域。
- 让用户逐项确认是漏写、不需要，还是待澄清。

### 4.2 态 2：大切小

完整的大需求中，本期只做一部分。AI 需要帮助用户界定 MVP 边界。

典型动作：

- 对 PRD 章节或 block 标记 IN、OUT、in-with-changes、pending。
- 对设计稿中非本期区域加蒙层或删除标注。
- 提示依赖矛盾，例如 A 标 OUT 但 B 依赖 A。
- 支持按模块分批确认，而不是一次性全量确认。

### 4.3 态 3：打磨澄清

范围已定，但需求存在 TBD、歧义、评论未回复或规则不完整。

典型动作：

- 在具体段落上添加 TBD 标记。
- 将 TBD 关联到来源。
- 按阻塞、重要、可后补分优先级。
- 生成可直接发给产品或设计的问题清单。

### 4.4 推荐顺序

推荐顺序是：先态 2 收敛范围，再态 1 补齐缺失，最后态 3 打磨细节。

但工具不强制该顺序。用户可以在任意段落切换 AI 处理视角，靠进度面板保持整体感。

---

## 5. 主流程

### 5.1 导入材料

用户导入以下材料：

- PRD 文档：飞书、Notion、Google Docs、Markdown 或手动粘贴。
- 设计稿：Figma 链接、图片或截图。
- 辅助材料：评论、会议纪要、邮件、聊天记录、口头描述整理。

系统将这些材料解析为结构化数据：

- PRD 正文变成 `PRDDocument`。
- 辅助材料进入 `meta.auxiliaryMaterials` 和后续 quote。
- 设计稿进入 `DesignAnnotations` 的设计引用和标注坐标体系。

### 5.2 AI 初判

AI 对材料做初步分析，输出：

- 当前命中的三态类型。
- 每个判断的依据。
- 建议的处理顺序。
- 高风险区域，例如整章缺失、MVP 范围矛盾、评论未闭环。

用户可以接受 AI 推荐，也可以手动切换模式。

### 5.3 全局扫描

默认推荐先做全局扫描。AI 识别整章 OUT、新增章节、跨段调整和范围矛盾，形成 `GlobalChanges`。

适合处理：

- 本期不做的章节。
- 需要新增的异常与边界章节。
- 多章节之间的依赖冲突。
- MVP 范围切分。

用户先处理这些大块决定，减少后续段内 review 的反复。

### 5.4 段内 review

进入具体章节后，AI 展示该 section 下的 `SectionChanges`。

每个 change 都是独立可操作单元：

- Accept：接受该建议。
- Reject：拒绝该建议。
- Discuss：继续讨论，让 AI 基于用户反馈重新生成。
- Retriage：对当前段重新分诊，例如拆细、合并、调整优先级。

中间 PRD 主区显示 diff，右侧显示变更卡片，左侧显示章节和进度。

### 5.5 设计图联动

当 change 关联设计稿时，设计图区域显示 marker：

- 删除类建议：标记非本期或应移除区域。
- 修改类建议：框出需要调整的区域。
- 新增类建议：标记需要补图或新增状态。
- TBD 类建议：标记需要设计或产品确认的位置。

图文联动规则：

- 接受文字 change 时，相关设计 marker 同步更新状态。
- 拒绝设计 marker 时，关联文字 change 也需要提示用户是否回滚。
- 用户可以手动调整 marker 范围，保留 AI 原始建议和用户调整结果。

### 5.6 跨段影响提示

如果某个变更会影响其他章节，AI 在 `affects` 中记录影响范围和提示策略。

支持三种提示策略：

- `pre-emptive`：接受当前 change 时立即提示可能影响的内容。
- `on-arrival`：用户到达被影响段落时再提示。
- `both`：接受时提示一次，到达时再给出具体建议。

工具不强制联动修改，但必须让用户知道前后决策之间的关系。

### 5.7 导出

review 完成后导出两类文档：

- Review 版：带 diff、TBD、来源、讨论历史和待澄清清单。
- Clean 版：应用 accepted change，排除 rejected change，保留 unresolved TBD。

默认导出 Markdown。HTML 用于在线分享，Word 用于公司流程需要。

---

## 6. 数据契约总览

当前 schema 将数据拆成 5 份，符合“AI 产物和用户状态分离”的设计。

### 6.1 `PRDDocument`

表示结构化后的 PRD 正文。

核心字段：

- `meta`：标题、版本、来源、作者、辅助材料。
- `sections`：章节列表。
- `blocks`：正文内容块，支持 paragraph、heading、list、table、code、image。

关键点：

- UI 主区按 `sections` 和 `blocks` 渲染。
- change 通过 `blockId` 挂载到具体内容。
- `sourceHtml` 只用于审计和还原，AI 主轨使用 Markdown。

### 6.2 `SectionChanges`

表示某个章节内的 AI 修改建议。

核心字段：

- `sectionId`：关联章节。
- `changes`：段内变更列表。
- `retriageHistory`：段内重新分诊历史。

每个 `Change` 包含：

- `id`
- `type`
- `priority`
- `target`
- `payload`
- `quotes`
- `affects`
- `dependsOn`
- `origin`
- `archivedReason`
- `replacedBy`
- `cascadePolicy`

### 6.3 `GlobalChanges`

表示跨章节或全局级别的修改建议。

典型 scope：

- `section-out`：整章不做或移出本期。
- `new-section`：建议新增章节。
- `cross-section`：跨段调整。

### 6.4 `DesignAnnotations`

表示设计稿标注。

核心字段：

- `designRef`：设计稿来源、图片、尺寸、Figma node。
- `markers`：标注框、类型、关联 change、坐标。
- `relatedSectionIds`：关联的 PRD 章节。

### 6.5 `ReviewState`

表示用户操作产生的运行时状态，建议存 IndexedDB。

核心字段：

- `changeStatuses`：每个 change 的 pending、accepted、rejected、archived 状态。
- `past` / `future`：撤销和重做栈。
- `mode`：section 或 global。
- `activeSectionId` / `activeChangeId`：当前 UI 焦点。
- `discussions`：围绕 change 的讨论历史。
- `lastSavedAt`：本地保存时间。

---

## 7. UI 信息架构

### 7.1 页面布局

建议采用四区布局：

- 左侧：章节导航和进度面板。
- 中间：PRD 富文本主区，展示原文和 diff。
- 右侧：当前 change 卡片列表。
- 下方或浮层：设计图标注区。

### 7.2 左侧进度面板

展示：

- 总章节数、已确认章节数、未处理章节数。
- 总变更数、accepted、rejected、pending、archived。
- TBD 总数、已解决数、未解决数。
- 三态处理进度。
- 每段状态：未处理、处理中、已确认、已确认但仍有 TBD。

### 7.3 中间 PRD 主区

按 `PRDDocument.sections.blocks` 渲染。

展示规则：

- 删除：原文划线和删除色。
- 新增：插入位置高亮。
- 修改：旧内容删除，新内容新增。
- TBD：高亮并显示优先级与来源。
- 图片：作为正文 block 渲染，但区别于设计图标注。

### 7.4 右侧 change 卡片

每张卡片展示：

- change 类型。
- 简短 label。
- 优先级。
- 修改摘要。
- 来源依据。
- 影响范围。
- Accept / Reject / Discuss / Retriage 操作。

### 7.5 设计图区域

设计图区域使用 Canvas 或 SVG overlay。

每个 marker 展示：

- 编号。
- 类型。
- 框选区域。
- 关联 change。
- 当前状态。
- 手动调整入口。

---

## 8. 变更生命周期

### 8.1 初始生成

AI 首次分析材料后生成：

- `PRDDocument`
- `SectionChanges[]`
- `GlobalChanges`
- `DesignAnnotations`

这些是初始快照，作为后续审计基线。

### 8.2 用户决策

用户对 change 的操作不直接改 AI 产物，而是写入 `ReviewState.changeStatuses`。

状态包括：

- `pending`：待处理。
- `accepted`：已采纳。
- `rejected`：已拒绝。
- `archived`：已归档，通常是被重新分诊替换。

### 8.3 继续讨论

用户对某个 change 继续讨论时，系统记录 `Discussion`。

如果 AI 重新生成了建议，有两种实现方式：

- 更新当前 change 的 payload，并保留 discussion 历史。
- 归档旧 change，生成新 change，并通过 `replacedBy` 追踪。

为了审计清晰，推荐复杂改动使用第二种方式。

### 8.4 重新分诊

当用户觉得某段的变更粒度不合适，可以触发重新分诊。

例如：

- “拆得太粗，按 UI 元素粒度拆。”
- “这些都属于一个范围问题，合并成一个 change。”
- “优先级重新按测试阻塞程度判断。”

系统应：

- 将被替换的旧 change 标为 archived。
- 记录 `archivedReason`。
- 在旧 change 上写入 `replacedBy`。
- 在 `retriageHistory` 中记录本次操作。

---

## 9. 导出文档结构

Clean 版建议采用以下结构：

```md
1. 概述
   1.1 目标
   1.2 本期范围
   1.3 非本期范围
   1.4 名词定义

2. 用户故事与使用场景

3. 功能详述
   3.x.1 入口
   3.x.2 页面结构与元素
   3.x.3 正常流程
   3.x.4 异常流程
   3.x.5 状态机
   3.x.6 业务规则
   3.x.7 文案

4. 异常与边界
   4.1 网络异常
   4.2 支付异常
   4.3 账户异常
   4.4 风控触发
   4.5 数据异常

5. 数据埋点

6. 非功能性需求
   6.1 性能
   6.2 兼容性
   6.3 安全

7. 待澄清问题
```

Review 版在此基础上额外保留：

- 每处 diff。
- 每个 TBD 的来源。
- 每个 change 的决策状态。
- 用户和 AI 的讨论历史。
- 设计图 marker 和文字 change 的对应关系。

---

## 10. MVP 落地建议

### 10.1 第一阶段：纸面验证

拿一个真实需求，例如 Rezo Coin，手动模拟完整流程：

- 导入 PRD 和辅助材料。
- AI 初判三态。
- 生成全局变更。
- 逐段生成段内变更。
- 人工模拟 accept / reject / discuss。
- 输出 Review 版和 Clean 版。

目标是验证信息组织和用户体感。

### 10.2 第二阶段：本地简易版

先不做完整富文本编辑器和 Figma 集成。

范围建议：

- Markdown 输入。
- 本地 JSON 产物。
- 简单 diff 渲染。
- change accept / reject。
- ReviewState 本地持久化。
- Markdown 导出。

这一阶段重点验证 schema、AI 输出稳定性和 review 流程。

### 10.3 第三阶段：完整 Web 应用

引入：

- TipTap 或 ProseMirror。
- Figma MCP。
- Canvas 或 SVG 设计图 overlay。
- IndexedDB。
- 多格式导出。
- 更完整的变更生命周期和回溯能力。

---

## 11. 当前 schema 需要优先修正的问题

### 11.1 schemaVersion 与文档版本不一致

文件注释和 changelog 已经进入 v0.2，但各 schema 仍为：

```ts
schemaVersion: z.literal('0.1')
```

建议统一升级到 `0.2`，或明确 `schemaVersion` 与文档版本不同步的原因。

### 11.2 change ID 可能跨 section 冲突

当前段内 change ID 是 `c1`、`c2`。如果每个 section 都从 `c1` 开始，bundle 里会出现重复 ID。

建议改为以下任一种：

- 全局唯一：`c1`、`c2`、`c3` 在整个 PRD 内连续编号。
- 带 section 前缀：`sec-3-c1`。
- 保留局部 ID，但所有引用使用 `{ sectionId, changeId }` 复合键。

### 11.3 GlobalChange 生命周期字段不完整

`Change` 已经支持 `origin`、`archivedReason`、`replacedBy`、`cascadePolicy`，但 `GlobalChange` 没有。

如果全局变更也支持重新分诊，应补齐同样字段，或抽出 shared base schema。

### 11.4 archived 状态归属需要统一

注释中提到被归档 change 留在 `changes` 数组中并标 `status='archived'`，但实际 `Change` 没有 `status`，状态存在 `ReviewState.changeStatuses`。

建议明确：

- AI 产物中的 change 不存状态。
- 所有状态统一存在 `ReviewState`。
- `archivedReason` 和 `replacedBy` 作为审计元数据留在 change 上。

### 11.5 `validateBundle()` 中全局 section 校验有冗余逻辑

当前代码中存在类似：

```ts
s.id === g.target.kind
```

`g.target.kind` 为 `section`，而 section id 为 `sec-1` 这种格式，两者不应比较。建议删除该冗余判断，只保留基于 `sectionId` 的校验。

---

## 12. 未决问题

### 12.1 AI 推断如何展示

`Quote.sourceType` 支持 `ai`，但 UI 需要明确区分：

- 真实来源：PRD、评论、会议、用户输入。
- AI 推断：基于常见规则或上下文推断。

AI 推断不能和客观来源混在一起，否则会降低用户信任。

### 12.2 是否需要多人协作

当前 `ReviewState` 更适合单人本地评审。如果要支持测试、产品、设计多人协作，需要补充：

- reviewer 身份。
- comment thread。
- 冲突处理。
- 服务端同步。
- 权限模型。

### 12.3 原 PRD 更新后的同步策略

如果产品后续更新了原 PRD，工具需要决定：

- 如何检测 block 变动。
- 旧 change 如何重新挂载。
- 已接受决策是否保留。
- 无法匹配的 change 如何处理。

### 12.4 用例生成是否需要设计图输入

Clean 版 Markdown 可能足够生成大多数测试用例，但涉及 UI 状态、布局和设计稿细节时，是否需要把设计图标注也结构化喂给用例生成阶段，需要单独验证。

---

## 13. 下一步建议

建议下一步先不急着做完整 Web 应用，而是按以下顺序推进：

1. 修正 schema 中的版本、ID 和校验问题。
2. 基于 Rezo Coin 做一轮纸面验证。
3. 用本地 Markdown + JSON 跑通一次完整 review。
4. 再决定是否进入 TipTap / ProseMirror + Figma MCP 的完整产品实现。

这样可以先验证“AI 产物是否好用、用户 review 是否顺手、导出的 Clean 版是否能生成高质量用例”，再投入完整工程化成本。
