---
description: Trace second- and third-order effects of a proposed change across modules, users, and long-term maintenance
argument-hint: "[change or decision]"
---
不要只看当前改动或决策（目标：$ARGUMENTS）的直接效果，继续推演它的**二阶与三阶影响**：

1. **系统与模块连锁**：会改变哪些相邻模块、共享契约、数据格式、性能或故障传播路径？有没有把局部简化转嫁成他处复杂度？
2. **人机与用户行为**：会如何改变调用方、用户或后续 agent 的使用习惯与踩坑概率？
3. **长期维护成本**：半年后扩功能、回滚、迁移或新人接手时，这项改动会成为资产还是包袱？
4. **缓解或替代**：针对最高风险的连锁反应，给出可落地的护栏（优先代码/类型/lint/测试）或更稳妥的替代改法。
