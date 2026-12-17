---
name: zhanggui-systematic-debugging
license: MIT
description: Traces a failure to its root cause with evidence before any fix is written, then guards the finding with a regression test. Use when a test failure, production bug, build failure, integration failure, performance problem, or otherwise unexpected behavior needs its root cause found, including when earlier fix attempts did not hold or the problem is still not understood, even when it looks like a flaky test, a config difference, or an environment problem.
---

# Systematic Debugging

Establish `Symptom` and `Evidence` from the request, repository, environment, and a reproducible run, then run the four phases through a standalone outcome. `resolved`, `blocked`, and `architecture-review-required` are terminal results for this invocation; do not pretend another router will resume the work.

## 核心原则

**先拿证据定位根因，再写修复；禁止凭猜测贴膏药。**

- 任何修复前必须先完成 Phase 1–3 的根因取证。
- **硬门：同一问题连续 3 次修复失败后必须立即停下质疑架构，绝不尝试第 4 次补丁。**
- 多个互不相关的失败域可并行调查；按 `references/parallel-dispatch.md` 内联执行，无法并行时如实说明。

## 4 阶段流程

### Phase 1：根因调查（写任何修复前必须完成）

1. **完整读报错与堆栈**：不跳过 error/warning，记下精确文件、行号与错误码。
2. **稳定复现**：用真实命令复现并记录精确步骤；不能复现就补观测数据，不猜。涉及异步时序、竞态或 flaky 超时时，读 `references/condition-based-waiting.md`，用条件轮询替代盲目 `sleep`/加长超时。
3. **查近期改动与环境差异**：检查 `git diff`、最近 commit、配置与依赖变化。
4. **多组件边界取证**：在每个组件/层边界记录入参、出参和配置传递，一次运行先定位**哪一层**出问题，再深入该层。
5. **反向追踪数据流**：错误深埋调用栈时，读 `references/root-cause-tracing.md`，沿调用链向上追到非法值的最初源头，在源头修而非在下游兜底。

### Phase 2：模式与参考对比

- 找同仓库里正常工作的相似实现，完整阅读并逐条列出工作代码与故障代码的差异（不假设“那点差异不重要”），核实隐含依赖与假设。

### Phase 3：单一假设与最小验证

- 明确写下单一假设：「我认为 X 是根因，因为 Y」。
- 每次只动一个变量做最小验证；验证通过进 Phase 4，未通过则回退并提新假设，绝不把多个猜测叠在一起。
- 永久生产 bug fix 在 Phase 4 写实现前必须走 TDD（先让回归测试以正确原因失败，再修根因；调查用的临时 probe 不等于生产实现）。宿主 catalog 中有 `zhanggui-test-driven-development` 时按名激活它；激活不了则阻塞，不跳过 TDD 直接写生产修复。

### Phase 4：源头修复与架构停机门

1. **先建失败回归测试**：最简自动化复现（无框架时写一次性复现脚本）；对纯逻辑、解析器或状态机类缺陷，优先写不变量或属性测试，不只写死单个样例。
2. **单一源头修复**：只修已证实的根因，不捆绑重构或顺手改动。若非法值穿过多层边界才暴露，修完源头后再读 `references/defense-in-depth.md` 补多层防线。
3. **新鲜验证**：重跑回归测试与完整套件，确认问题消失且无新回归。
4. **失败计数与架构停机（硬门）**：
   - 修复无效且已尝试 `< 3` 次 → 回 Phase 1 用新证据重查。
   - **已累计 `≥ 3` 次修复失败 → 必须停下，禁止尝试第 4 次修复。** 每次修复都暴露新耦合、在他处冒出新症状或需要越改越大时，问题不在假设而在架构边界。立即终止修复，输出 `Outcome: architecture-review-required` 与完整 `ArchitectureFinding`，交由用户做重设计决定。

## 红旗（出现任一条即停下回 Phase 1）

- “先快速加个兜底/fallback/sleep 糊上去，后面再查”
- 未复现、未读完整 stack trace、未追数据流就改代码
- 一次叠加多个改动碰运气
- 已失败 2–3 次仍想“再试一次小修”
- 遇到“无根因”的外部/时序故障时：95% 是调查不完整；仅在系统取证证实确属外部约束后，才记录调查证据并补显式错误处理与观测日志。

## 辅助技术（按需加载）

| 文件 | 何时加载 |
|---|---|
| `references/root-cause-tracing.md` | 错误深埋调用栈内部，需要沿调用链反向追源头时 |
| `references/condition-based-waiting.md` | 复现或测试涉及异步时序、竞态、flaky 超时时 |
| `references/defense-in-depth.md` | 根因已定位，且非法数据穿过多层边界需要补多层校验时 |
| `references/parallel-dispatch.md` | 存在多个互不相关的失败域且宿主支持并行 subagent 时 |

## Completion Contract

```text
RootCause: 已证实的根因和证据
Change: 修复或设计事实；未修改时明确写 none
Validation: 新鲜命令/场景及结果
ArchitectureFinding: none | <受影响模块、判定依据、建议边界、这样改的代价>
Outcome: resolved | blocked | architecture-review-required
```

`ArchitectureFinding` 只在 `Outcome: architecture-review-required` 时非空，其余情况写 `none`。它报告**调查已经证实**的结构事实（哪个边界破了、缺陷如何产生、不修会持续逼出什么后续改动），不代替用户敲定最终重设计方案——`architecture-review-required` 是终态：停下修复，把 finding 交给用户决定。

报告实际结果后结束本次调用。
