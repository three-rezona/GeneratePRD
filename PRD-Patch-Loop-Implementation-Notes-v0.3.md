# PRD Patch Loop 实现说明 v0.3

> 本文沉淀当前讨论结果，用于新窗口继续实现。它不是完整产品 PRD，而是实现时需要守住的技术主线。

---

## 1. 核心定义

这个工具的核心不是“AI 重新生成 PRD”，而是：

```text
原始 PRD 作为 base
AI 生成可审阅 patch
用户 accept / reject / discuss
accepted patch 应用到 current PRD
用户继续对话和补材料
PRD 在多轮循环中逐步变完整
```

因此，系统的第一性对象不是聊天消息，也不是最终文档，而是 `Patch`。

AI 的输出必须是结构化 `PatchSet`，Web 应用只展示和处理 patch，不直接消费一篇 AI 重写后的 PRD。

---

## 2. 已确认的产品与技术决策

### 2.1 展示方式

不复刻 Lark / 飞书文档编辑器。第一版只需要富文本展示和 patch review 能力。

推荐链路：

```text
Lark / Markdown / HTML / PDF
  -> PRD block tree
  -> React block renderer
  -> patch overlay
```

第一版技术栈：

- React
- remark / rehype
- remark-gfm
- DOMPurify
- jsdiff 或 diff-match-patch
- 自定义 `PRDRenderer`
- 自定义 `DiffBlock` / `PatchCard`

暂时不上 TipTap / ProseMirror。只有当用户需要在正文内直接编辑、复杂选区评论、多人协作或更强富文本编辑时，再考虑引入完整富文本编辑器。

### 2.2 PRD block 类型

第一版正式支持：

- heading
- paragraph
- list
- table
- image
- code
- link

降级支持：

- quote
- divider
- attachment
- callout -> quote
- task list -> list
- mention / date -> plain text

所有 block 必须有稳定 `blockId`。patch 定位不依赖 DOM 位置。

### 2.3 Lark 导入

优先支持：

```text
Lark MCP / Lark API 读取文字
用户复制粘贴 Lark 内容
Markdown / HTML 导入
PDF 兜底预览
```

Lark MCP 如果只能拿到文字，不阻塞主流程。图片单独处理：

- Lark docx blocks + media API 自动补图
- 用户粘贴图片
- 用户上传图片
- PDF / HTML 导出兜底

### 2.4 设计图策略

设计图第一版不做 Figma 像素级修改。

先支持：

- 图片作为 material 上传或粘贴
- AI 读图并建议关联 PRD section
- AI 生成设计相关 patch
- 图片上做原型级标注
- 可选生成“修改后原型示意图”

后续可以接：

- Figma MCP 读取 node / layer
- 生图模型生成原型级设计修订图
- 设计修改清单导出

需要区分：

```text
Design Patch = 修改建议 / 决策对象
Design Execution = 真实修改设计稿或生成新图
```

第一版只做 Design Patch，不强求执行。

---

## 3. 核心流程

### 3.1 初始扫描

已有 PRD、评论、会议纪要、设计图等历史沉淀时，AI 可以一次性扫描并生成第一批 patch。

这对应现有 demo 的模式：

```text
PRD + comments + meeting notes + design materials
  -> initial scan
  -> Initial PatchSet
  -> Review UI
```

初始扫描是特殊的第 0 轮 iteration：

```text
it-0: source = initial-scan
```

### 3.2 对话迭代

初始扫描之后，用户会继续对话、补材料、改变范围或细化规则。

例如：

- “提现本期不做。”
- “take rate 确认是 30%。”
- “这张图是充值页设计。”
- “这里拆太粗了，按页面状态重新拆。”
- “根据这条评论更新相关段落。”

每一次用户输入都生成一个新的 iteration：

```text
current PRD + user intent + materials + history summary
  -> LLM
  -> PatchSet
  -> Review UI
  -> apply accepted patches
```

### 3.3 总体管线

```text
输入材料
  -> 解析成 PRDDocument / Material
  -> 组装 LLM context
  -> LLM 输出 PatchSet
  -> Zod + 业务校验
  -> 校验失败时让模型修复，最多 2 次
  -> 仍失败则降级为 annotation / manual-review
  -> Web 应用展示 patch
  -> 用户 accept / reject / discuss
  -> accepted patch 应用到 currentDocument
  -> 下一轮
```

### 3.4 Review Action / Discuss 闭环

`Patch.status` 只表示当前状态，不承担审计历史。用户的每次操作都应记录为 `ReviewAction`：

- accept：把 patch 标为 accepted，并尝试 apply 到 `currentDocument`
- reject：把 patch 标为 rejected，不修改 `currentDocument`
- discuss：新增一条 `PatchDiscussion`，不直接修改文档
- undo / redo：追加新的 action，回放或反向回放状态变化
- supersede：旧 patch 被新 patch 替代，旧 patch 保留追溯

`discuss` 有两种结果：

1. 只是备注或追问：保留在 patch 讨论区，patch 仍 pending。
2. 要求 AI 重写 / 拆细 / 合并：生成新的 iteration，`source = retriage` 或 `repair`，新 patch 通过 `supersedesPatchIds` 指向旧 patch。

因此，运行时最少需要三类历史：

- `Patch.status`：当前 review 状态
- `ReviewAction[]`：谁在什么时候做了什么决定
- `PatchDiscussion[]`：围绕某个 patch 的讨论内容和解决状态

`applyPatch` 必须幂等：如果 patch 已经在 `currentDocument.appliedPatchIds` 中，不重复应用。

### 3.5 PatchSet 基线

`PatchSet` 必须声明它基于哪个文档版本生成：

```ts
{
  schemaVersion: '0.3',
  baseDocumentId: 'doc-xxx-current',
  baseDocumentRevision: 3
}
```

应用 patch 前必须检查 `currentDocument.id + revision` 是否仍匹配。若不匹配：

- 能自动重定位：生成 repair iteration
- 不能重定位：降级为 `manual-review`

---

## 4. LLM 上下文策略

### 4.1 每次尽量给全文

需求修改经常是全文级的，例如“本期提现不做”“补异常流程”“检查是否足够生成测试用例”。因此第一版每次 LLM 调用可以带完整 current PRD block tree。

上下文推荐结构：

```text
1. System instructions
2. Patch schema and output rules
3. Original PRD block tree
4. Current PRD block tree
5. Materials
6. Decision history summary
7. Open patches / unresolved TBD
8. User intent
9. Output JSON requirements
```

模型主要基于 `currentDocument` 生成 patch，`originalDocument` 用于追溯。

### 4.2 缓存友好

不常变化的内容放前面，变化内容放后面：

```text
稳定前缀：
- schema
- original PRD
- materials

变化后缀：
- current PRD 或 current delta
- applied decision summary
- user intent
```

MVP 先全文喂，等成本或延迟成为问题后再优化缓存。

### 4.3 输出限制

模型不允许直接输出整篇新 PRD。它只能输出 `PatchSet`。

每条 patch 必须尽量包含：

- target
- operation
- title
- reason
- evidence
- status = pending

如果无法判断，应输出 `mark-tbd` 或 `manual-review` 类 patch，而不是编造确定规则。

---

## 5. Patch 粒度

Patch 的最小单位是“一个用户可以独立判断的改动意图”。

它可以是：

- 一句话
- 一个段落
- 一个 block
- 一个章节
- 一个图片关联
- 一个设计标注
- 一个新增需求
- 一个 TBD

第一版流程上 block-level 和 sentence-level 没区别，都走：

```text
定位 -> 展示 diff -> accept / reject -> apply
```

数据结构上预留 `range`：

```ts
target: {
  kind: 'text-block';
  blockId: string;
  range?: {
    start: number;
    end: number;
    text?: string;
  };
}
```

`range` 的计数单位必须固定为 block 的 Markdown/text 字符串上的 UTF-16 offset，也就是 JavaScript `string.slice(start, end)` 的语义。校验时要求：

- `end >= start`
- 如果提供 `range.text`，必须等于目标文本的 `slice(start, end)`
- 不命中时先走 repair，仍失败再降级为 manual-review

MVP 可以主要生成 block-level patch，后续通过 prompt 调整让模型输出更细的一句话级 patch。

---

## 6. Apply Patch 策略

第一版采用“状态化叠加”的方式，不直接物理删除原 block。

推荐规则：

- delete：原 block `lifecycle = deleted`
- replace：原 block `lifecycle = deleted`，新增 replacement block
- insert：新增 block，`origin = ai-added`
- mark-tbd：挂 annotation
- mark-out：section 加 `mvpStatus = out`；block 加 `lifecycle = out`
- link-material：建立 block / section 与 material 的关联
- annotate-design：在 material 上新增 marker / annotation
- modify-design：生成设计修改建议，不强制执行

这样可以同时支持：

- Review 版展示修改痕迹
- Clean 版导出时过滤 deleted / out
- 历史追溯
- 多轮循环

MVP 可以把 lifecycle / annotation 直接写入 `currentDocument`。等数据复杂后，再拆成 overlay。

### 6.1 Operation / Target 业务矩阵

Zod 只能保证结构合法，还需要业务校验保证 patch 可执行。

| operation | MVP 允许的 target | 关键要求 |
|---|---|---|
| insert | block / section | block 只允许 before / after；section 允许 inside / end-of-section |
| delete | block / text-block | text-block 必须校验 range；block 走 lifecycle |
| replace | block / text-block | text-block 用 originalText/newText；block 优先给 replacementBlock |
| move | block | `operation.to` 必须给 sectionId 或 blockId 作为目标锚点 |
| mark-tbd | block / text-block / section / document | 生成 annotation，不改正文 |
| mark-out | block / section | block 写 lifecycle，section 写 mvpStatus |
| link-material | block / section / document | `operation.materialId` 必须存在 |
| annotate-design | material / design-region | marker 写入 material.markers |
| modify-design | material / design-region | 只记录建议和 execution 状态 |
| manual-review | 任意 target | 不自动 apply，只进入人工处理 |

第一版不支持 `insert target=document` 直接新增整章；新增章节先作为 `manual-review` 或 section-level insert 处理。

### 6.2 Apply 冲突处理

应用前需要做三层校验：

1. 结构校验：`parsePatchSet`
2. 引用校验：block / section / material / evidence 是否存在
3. 业务校验：operation-target 矩阵、range 命中、base revision 匹配

失败处理：

- 可修复：让模型基于最新 `currentDocument` 输出 repair patch，最多 2 次
- 不可修复：保留 patch，但改为 `manual-review`
- 已应用：跳过，不重复写文档

### 6.3 Clean Export 规则

Clean Markdown 导出时：

- 过滤 `lifecycle = deleted | out | superseded` 的 block
- 过滤 `mvpStatus = out` 或 `lifecycle = out` 的 section
- 默认不导出 open TBD / warning annotation，除非用户选择“带待办导出”
- 图片 block 保留 Markdown 图片语法；无法导出的 material 用链接或附件清单兜底

---

## 7. 材料库

材料不是聊天附件的临时数据，而是进入 `Material Library`。

材料类型包括：

- Lark 原文
- 评论
- 会议纪要
- 聊天记录
- 图片
- Figma link
- PDF
- 用户手动补充说明

材料可以：

- 被 AI 引用为 evidence
- 被用户手动关联到 section / block
- 被 AI 建议关联到 section / block
- 标记为 ignored
- 触发新的 patch

图片或设计稿没有链接时，用户可以直接粘贴或上传。它们先作为 material 存在，再由 AI 或用户关联到 PRD。

设计类 material 需要保存标注结果：

- `markers`：图片 / 设计稿上的区域标注
- `annotations`：材料级 TBD、note、warning、decision
- `derivedFromMaterialId`：如果生成了“修改后原型示意图”，指向原材料

这样 `annotate-design` / `modify-design` 被 accept 后，结果不会只停留在 patch 里。

---

## 8. MVP 范围

第一版建议只做：

- Markdown / Lark 文本导入
- block tree 展示
- 初始扫描生成 PatchSet
- 对话生成新 PatchSet
- patch review UI
- accept / reject / discuss
- review action / discussion history
- accepted patch 应用到 currentDocument
- 图片上传 / 粘贴为 material
- evidence 展示
- clean markdown 导出

暂不做：

- 写回 Lark
- Figma API
- 多人协作
- 完整富文本编辑器
- 表格单元格级 patch
- 设计稿真实修改
- PDF 高精度结构化

---

## 9. 建议的新实现顺序

1. 定义 v0.3 schema：`PRDDocument`、`Patch`、`PatchSet`、`ReviewIteration`、`Material`。
2. 把 demo 的硬编码正文改为 block tree renderer。
3. 把 demo 的 `INITIAL_CHANGES` 改为 `PatchSet`。
4. 实现 accept / reject 状态。
5. 实现 `applyPatch(currentDocument, patch)` 的最小规则。
6. 加一个底部对话输入框，先 mock 生成新的 PatchSet。
7. 接真实 LLM，要求模型返回 PatchSet JSON。
8. 加校验和修复流程。
9. 加图片 material 上传 / 粘贴。
10. 再考虑 Lark API 图片、设计图标注、生图示意。

---

## 10. 和现有 demo 的关系

现有 `PRD-Review-Demo.jsx` 很有价值，适合保留作为 UI 基础。

它已经验证了：

- 左侧 section 进度
- 中间 PRD diff
- 右侧 change card
- 全局先行 / 段内驻留
- accept / reject / discuss
- undo / redo
- 设计图标注联动

下一步不是推翻 demo，而是把它的数据层从：

```text
硬编码 PRD JSX + 硬编码 changes
```

升级成：

```text
PRDDocument block tree + PatchSet + ReviewIteration
```

这样 demo 就能从“静态体验样机”变成“真实 patch loop 原型”。
