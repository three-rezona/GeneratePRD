# Claude Code / Cowork 工具使用补充

> 通用 agent 规则在 `AGENTS.md`，请先读那个。本文件只补充 Claude Code / Cowork 工具特有的使用约定。

## 工具偏好

- **修改已有文件**：用 Edit 工具，**不**整段 Write 覆盖（Write 会丢失文件的隐式上下文，也让 diff 难审）。
- **新建文件**：用 Write 工具。
- **多文件读取**：能并发就并发（单条消息多个 Read 块），不要串行等。
- **删文件**：如果 bash 报 "Operation not permitted"，调用 `mcp__cowork__allow_cowork_file_delete` 申请权限。

## Skill 使用

- 涉及 `.docx` / `.xlsx` / `.pptx` / `.pdf` 输出格式时，**先调研写作内容，再读对应 SKILL.md**。
- 不要把 skill 当通用工具用，它们是格式输出助手。

## 任务列表

- 任何 3 步以上的工作都先调 TaskCreate 建任务列表，TaskUpdate 跟踪进度。
- 任务完成后立即标 `completed`，不要让列表里留 stale 任务。

## 引用

- 包级 Claude 提示（如果将来需要）放在 `packages/<name>/CLAUDE.md`，目前没有必要。
- 仓库其它规则全部在 `AGENTS.md` 与 `packages/<name>/AGENTS.md`。
