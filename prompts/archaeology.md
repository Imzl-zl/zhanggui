---
description: Audit git history and cognitive load to separate intentional design from removable legacy baggage
argument-hint: "[path or subsystem]"
---
结合真实代码与 Git 历史，对目标范围（$ARGUMENTS；若为空则针对当前项目）做一次考古与认知成本审计（先读真实文件与 `git log`，不靠猜测）：

1. **区分三类设计**：哪些是**有意为之**的约束（动了会坏），哪些是**历史遗留**，哪些是为了解决**早已不存在的问题**而引入的包袱。
2. **新人认知成本**：假设明天有一位能力很强但完全不了解本项目的工程师接手，指出最耗时理解的地方——命名混乱、抽象过度、职责不清、或依赖大量隐性上下文的代码与文档。
3. **安全瘦身清单**：按风险从低到高给出可安全删除或简化的具体目标、证据及验证方法。严禁把 `.agents/notes/archived/` 或 `docs/postmortem/` 这类冻结历史记录当成垃圾删除。
