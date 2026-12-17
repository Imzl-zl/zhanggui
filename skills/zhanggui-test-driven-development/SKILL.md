---
name: zhanggui-test-driven-development
license: MIT
description: Drives implementation from a failing test — red first, then the minimum code to go green. Use when a new feature, bug fix, refactor, or behavior change is about to be implemented and the failing test or regression test must be written first, before any implementation code exists, even when the request only says to add or change a feature.
---

# Test-Driven Development (TDD)

Derive the observable contract and validation from the request and repository.

Never grant a silent exemption. If the request explicitly establishes that the work is throwaway prototype code, generated output, or configuration with no production behavior, state that this skill does not apply and stop. If classification is uncertain, apply the full Red-Green-Refactor loop.

## The Iron Law

```text
NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST
```

没有看过测试以预期原因失败，就不知道它测的是不是对的东西。先写了实现代码？直接删掉（不留作参考、不边写测试边改编），从失败测试重新开始。

适用范围：新功能、Bug 修复、重构、行为变化。

## Red-Green-Refactor

### 1. RED — 写最小失败测试

- 一个测试只测一个行为，命名清晰表达意图。
- 测真实行为与返回结果，不测 mock 或内部实现细节。需要引入 mock 或测试替身时，先读 `references/testing-anti-patterns.md`。
- 对纯逻辑、解析器或状态机，优先写不变量/属性断言，不只写死单个样例。

```typescript
// Good: clear behavior, real code
test('retries failed operations 3 times', async () => {
  let attempts = 0;
  const result = await retryOperation(() => (++attempts < 3 ? Promise.reject(new Error('fail')) : Promise.resolve('ok')));
  expect(result).toBe('ok');
  expect(attempts).toBe(3);
});
```

### 2. Verify RED — 必须先跑并亲眼看它失败

运行对应测试命令并确认：

- 结果是断言失败（fail），不是语法/导入报错（error）。
- 失败原因确为“目标行为尚未实现”，不是拼写错误。
- 测试一上来就通过了？说明在测既有行为，改测试直到能真正抓出缺失。

### 3. GREEN — 最小实现

只写让当前失败测试通过的最简单代码：不加多余选项或抽象（YAGNI）、不顺手重构无关代码、不提前实现测试未要求的行为。

### 4. Verify GREEN — 确认全绿

运行目标测试与完整测试套件，确认：

- 新测试通过且无其他回归；
- 输出干净（无未预期 error/warning）。
- 失败了改生产代码，不要削弱测试断言。

### 5. REFACTOR — 仅在绿灯后清理

仅在全绿后消除重复、改善命名或提取 helper；每次改动后重跑测试保持全绿，不借重构引入新行为。然后为下一个行为重复循环。

## 红旗（触发任一条即停下重来）

- 生产代码早于失败测试落盘，或事后补测试（事后测试测的是“你写出来的”，不是“需求要的”）。
- 没跑过 RED，或说不清测试当初为何失败。
- 以“太简单 / 手动点过了 / 已经写了舍不得删 / 就这一次”跳过先红后绿。
- 发现测试难写或需要到处 mock 时，停下来简化接口与解耦，而不是给生产类加 test-only 方法（详见 `references/testing-anti-patterns.md`）。

## Completion Contract

```text
ObservableContract: 本次实现必须产生的行为
RedEvidence: 测试名、预期失败及其确因功能缺失
GreenEvidence: 最小实现与通过结果
RefactorEvidence: 清理内容；无清理时写 none
Validation: 相关测试与完整套件的新鲜结果
Outcome: tdd-complete | blocked
```

报告实际证据后结束本次调用。
