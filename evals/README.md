# evals — 技能评测

技能评测分**两族**,问题不同、方法不同、产物不同,**绝不混用**。混在一起会让执行评测变 flaky(被路由噪声污染)、让触发评测变粗(继承了执行断言),而且失败时无法判断"是技能错了,还是加载错了技能"。

| | 族 1:触发质量 | 族 2:输出质量 |
|---|---|---|
| 问的问题 | 该触发的时候,技能真的加载了吗? | 加载之后,结果比"没有这个技能"更好吗? |
| 信号性质 | 确定性的(宿主自己报"哪个技能加载了") | 需要评分(rubric / 判官) |
| 方法 | 标注语料 + 真 agent + 看激活事件 | 同题跑两遍(with / without),比对通过率 delta |
| 优化的对象 | description | 技能正文与脚本 |
| 失败形态 | 该触发没触发 / 不该触发乱触发 | 输出不对 |
| 产物 | `run-trigger-eval.mjs` 的报告(recall / precision) | `run-quality-eval.mjs` 的报告(delta) |

**判官只读 `name` + `description`,正文里的路由谓词在这套评测里恒为零变化。** 别用正文去修触发数字,也别用触发数字去证明输出质量。

## 目录

```text
evals/
├── triggers/catalog-queries.json   # 族 1 语料:120 条标注 query,全域一份
├── catalog-current.json            # 当前 description 目录的 digest 门 + 测量状态
├── results/                        # 运行记录(只读历史 + 待写入的新报告)
├── skill-triggering.json           # 旧的判官式用例集,见"历史"一节
└── run-*.mjs / build-*.py          # 旧判官 harness 的运行脚本
```

族 2 的语料按上游约定放在技能目录内:`skills/<skill>/evals/evals.json`,夹具在 `skills/<skill>/evals/files/`。

## 族 1:触发评测

```bash
npm run eval:triggers -- --dry-run
npm run eval:triggers -- --host claude --filter '^tdd-pos' --runs 1     # 先校准 adapter
npm run eval:triggers -- --host claude --split train --concurrency 8 --out evals/results/triggers.json
npm run eval:triggers -- --host claude --split validation \
  --descriptions evals/candidates/train-run1-descriptions.json   # 对照另一版目录
```

**其他开关**：`--concurrency`（默认 4，query 之间无共享状态）、`--timeout-ms`、`--fixture <dir>`（先铺一个真实 git 工作区再跑，见下）、`--descriptions <file>`（把候选 description 覆盖进本次 staging，只作用于本次运行）。

**一次运行的成本现实**：全量 360 次 agent 调用要按小时算，且**驱动模型是测量条件的一部分**。同一语料同一 catalog 在 `deepseek-flash` 下 train 通过率 0.656、在 `qwen3.8-flash` 下 0.914 —— 报告里的 `driving_model` 不是附注，是速率的一部分。

**方法**(对齐 [Optimizing skill descriptions](https://agentskills.io/skill-creation/optimizing-descriptions)):

- 每条 query 跑 **3 次**,算 trigger rate;`>= 0.5` 判通过,`< 0.5` 判失败。阈值就是上游默认值。
- 判据是**宿主真的加载了哪个技能**,不是判官读 description 猜。所以这个断言是确定性的,可以进 CI。
- 语料**全域一份**,不是每技能一个文件:description 在同一个 catalog 里互相竞争,收紧一个会把流量推给另一个,必须整套一起测。
- 负例必须是 **near-miss**(共享关键词但需求不同),明显的无关问题是弱负例,什么也测不到。语料用 `near_miss_for` 显式标注每条 query 是哪些技能的硬负例。
- **train / validation 固定划分**(约 60/40,`split_sha256` 钉住):**只用 train 的失败指导 description 修改**,按 validation 通过率挑最终版本。改 description 的同时改划分,等于把比较作废。
- `expected_skill: null` 表示这条 query 不该触发任何技能,误触发率从这里看。

**成本**:120 条 × 3 次 = 360 次 agent 调用。所以先用 `--filter` 在几条 query 上校准 adapter,再跑全量。

**adapter 状态**：`claude` 是参考 adapter，调用形态为 `claude -p <query> --output-format stream-json --verbose`，检测 `assistant` 事件里的 `Skill` 工具调用。上游示例脚本读的是 `--output-format json` 的 `messages`，**当前 CLI 的该输出不含这个字段**，照抄会让每条 query 都判 fail；`stream-json` 才有 transcript 形态。`omp` / `codex` 仍是按 clean-host 验收命令事件形状写的**启发式**，未校准，首次使用必须用小 `--filter` 校准后再跑全量。

**激活是一个列表**：一次请求可以连续加载多个技能，评分按成员判定，因此 precision 能看见“顺带加载了别的技能”。`should-trigger-nothing` 的通过条件按语料 `method` 原文（trigger rate < threshold）计算。

**工作区对照（`--fixture`）**：语料里不少 query 指称具体物件（“这个 diff”、“这个单测昨天还好好的”），而 runner 默认只铺 `.claude/skills`。`evals/workspace/` 是一个小 Node 项目骨架（一个故意失败的测试、一次未提交改动），用它做同一批 query 的对照。实测结果**否定**了“缺工作区导致不触发”这个假设：已完成的 14 条对照全部仍失败，transcript 显示模型认真做了活但从未考虑 catalog。它保留为可选对照，不是默认配置。

**宿主自带技能关不掉**：`claude` CLI 自带的 `code-review`、`verify`、`debug`、`simplify` 等会在同场竞争（把 `HOME` / `USERPROFILE` / `CLAUDE_CONFIG_DIR` 全指向干净目录也仍在）。它们不计入 catalog 加载，但确实抢流量。

## 族 2:输出质量

```bash
npm run eval:quality -- --skill zhanggui-systematic-debugging --dry-run
npm run eval:quality -- --skill zhanggui-systematic-debugging --out evals/results/quality-debugging.json
```

agent 臂以 `--dangerously-skip-permissions` 启动：默认权限模式下 Bash 与 Write 全被拒，两臂都退化成读代码，delta 测的就不是技能。判官臂不给这个开关（判官不需要工具）。报告里的 `skill_activations` 记的是 with_skill 臂**是否真的加载了技能**——不记这个，delta=0 无法解释。判官看到的是 `buildTranscript` 压缩出的 `TOOL / RESULT / TEXT` 时序日志，不是 stream-json 原文的尾部（尾部会截掉 red 阶段）。

**方法**(对齐 [Evaluating skill output quality](https://agentskills.io/skill-creation/evaluating-skills)):

- 每个用例跑两遍:**with_skill** 与 **without_skill**(基线),各自在干净临时工作区里跑。
- 逐条 assertion 打分,要求 **PASS 必须给出引用输出的具体证据**,不许"看着还行"。
- 能机械判定的先机械判定(文件存在、JSON 合法),其余交判官;判官提示词**身份哈希**记进报告,两份报告只有身份一致才可比。
- **delta(有技能 − 无技能)是承重指标**。delta ≤ 0 的技能没挣到它的 token:要么删掉,要么改到能赢过基线。
- 夹具必须声明 `fixture_baseline`(`passing` / `failing`),由 `tests/quality-corpus.test.mjs` 实际跑一遍验证。故意失败的夹具一旦悄悄变绿,依赖它的用例就什么也没在测。

**当前覆盖**:全部 6 个技能均已有质量语料。`zhanggui-systematic-debugging`（2 例，夹具 `buggy-cart` 故意 1 个测试失败）、`zhanggui-test-driven-development`（2 例，夹具 `fresh-cart` 全绿）、`decision-notes`（2 例，无夹具）、`setup-collaboration-files`（2 例，夹具 `legacy-app` 全绿）、`zhanggui-using-git-worktrees`（2 例，夹具 `sample-repo` 全绿 + `git_init`）、`zhanggui-finishing-a-development-branch`（2 例，夹具 `failing-branch` / `passing-branch` + `git_init`）。已退役的三个过程纪律技能（verification / requesting / receiving）语料随目录一并删除，运行记录保留在 `results/quality-RETIRED-*`，**不得作为当前目录的数字引用**。

## 当前状态

两族均已首次实跑。完整方法与代价见 [`../docs/history/specs/2026-09-16-first-eval-runs-design.md`](../docs/history/specs/2026-09-16-first-eval-runs-design.md)。

**测量条件（不是附注）**：host `claude`（参考 adapter，`stream-json --verbose`）、本机 Anthropic 兼容端点、驱动模型 `qwen3.8-flash`、并发 8。宿主自带技能在同场竞争且关不掉。

触发族（阈值 0.5，每 query 3 次）：

| 报告 | split | 通过 | 说明 |
|---|---|---|---|
| `results/triggers-train-run1.json` | train | 85/93 = 0.914 | 改前 catalog 的基线 |
| `results/triggers-train-run2.json` | train | 86/93 = 0.925 | 按 train 失败改 description 之后 |
| `results/triggers-validation-candidate-baseline.json` | validation | 48/51 = 0.941 | 改前 catalog（`evals/candidates/train-run1-descriptions.json`） |
| `results/triggers-validation-revised.json` | validation | 48/51 = 0.941 | 当前工作树 |

**validation 打平**，因此当前 catalog 不是“验证出来的更好版本”。唯一在两个划分上同号的改动是 `zhanggui-requesting-code-review` 的召回（train 0.556→0.833，validation 0.500→0.750），其机制可解释：此前被宿主内置 `code-review` 抢掉的 query 现在收回。其余逐技能差异在 train / validation 之间反向变号，属 n=2~3 次重复的方差。

### v0.10 重测（当前目录，2026-10-31）

**测量条件**：host `claude` 2.1.314（reference adapter）、驱动模型 `qwen3.8-flash`、渠道 `nexus.bx9y.com.cn`（经 `CLAUDE_CONFIG_DIR` 隔离注入，密钥未写入仓库）、每条 3 次、阈值 0.5。根目录已是 v0.10 的八个技能（三个过程纪律 leaf 已退役）。

| 记录 | split | 通过 | 说明 |
|---|---|---|---|
| `results/triggers-v0.10-train.json` | train | 71/79 = 0.899 | 根 recall 0.333 / precision 0.286；null 干净率 0.773 |
| `results/triggers-v0.10-validation.json` | validation | 37/41 = 0.902 | 改前基线：根 recall 0.333 / precision 0.800；8 次运行失败已记录在案 |
| `results/triggers-v0.10-validation-candidate-c.json` | validation | 37/41 = 0.902 | 按 train 失败改根 description 后的复测：根 recall 0.600 / precision 1.000，null 干净率 0.842 |

判定判据事先固定，避免事后找理由：**根 recall 必须严格高于 0.333，且整体不低于 37/41**。候选 C 两项均满足（0.333→0.600，整体 37/41 不变），故保留。

已知未解，且**不得用 validation 结果驱动下一轮修改**（纪律要求只由 train 失败指导）：`zg-pos-07`（“只有个模糊想法…先帮我查清到底要解决什么”）在候选里降到 1/3，原因是删掉了 `from an unclear idea`；`zg-pos-09`（iOS/Android 多端统筹）仍有 2/3 被 `zhanggui-dispatching-parallel-agents` 抢走。这两条进入下一轮 train 证据的候选清单。

#### 上面两批数字已作废，不得引用

跑完根描述改动后才发现两个采集缺陷，且都直接影响那两个数：

1. **超时把已发生的激活丢掉**：`runOnce` 曾以 `exit_code === 0` 判定观测成功，而复杂根用例加载技能后还会继续长跑，超时被杀时整条 run 记成 `loaded: []`。现改为 `spawn` + 自累积 stdout，**只要输出里已出现激活就算有效观测**（`terminated_early: true`），无激活仍算失败。
2. **超时值过小**：默认超时对“加载后还要干活”的根用例不够。

修正后重跑 10 条根用例（`results/triggers-v0.10-train-root-recheck.json`，3 次/条、并发 2、`--timeout-ms 600000`、29/30 次有效）：

| 指标 | 修正前（两批旧记录） | 修正后 |
|---|---|---|
| 根 recall | 0.333 | **0.586** |
| 根 precision | 0.286 / 1.000 | **1.000** |

逐条：`zg-pos-01` 0/1→3/3、`02` 0/1→3/3、`04` 0/1→2/3、`05` 0/0→1/2、`06` 0/3→2/3；`03` 0/3→1/3；`07` 1/3、`09` 0/3 仍未过。

结论：**train 71/79 与 validation 37/41 这两个口径下的“根 recall 0.333”是测量假象**（超时算作未命中），不是描述问题的证据。当前可引用的是 recheck 的 0.586/1.000。尚未解决的仍是 dispatching 抢占多包/多端统筹（`zg-pos-03` 1/3、`zg-pos-09` 0/3）。

#### 候选 D（收紧 dispatching 触发条件）已试并**否决**

做法：把 dispatching 的触发子句从“请求只是列了几件事”改成“拆分**已经存在**”（`already been divided`、`the boundary of each already clear`），与根的“nobody has decided yet how the work is split”对齐。依据只有 train 侧 `zg-pos-03`。

结果（`results/triggers-v0.10-validation-candidate-d.json`，3 次/条、并发 6、`--timeout-ms 600000`、36/41 = 0.878）：

| 指标 | 候选 C（保留） | 候选 D（否决） |
|---|---|---|
| 整体 | 37/41 = 0.902 | **36/41 = 0.878** |
| 根 recall / precision | 0.600 / 1.000 | **0.400 / 0.667** |
| dispatching recall / precision | 0.889 / 0.615 | 1.000 / 0.643 |

判定判据事先固定：整体不低于 37/41 且 dispatching recall 不低于 0.889。候选 D 第一条不满足，**已回滚**（描述恢复原文，快照回到 `b6f45d48…`，该次改动记录从 `changes_since_supersede` 删除），运行记录保留作审计，不得引用为当前目录的速率。

这条负结果本身有价值：收紧叶子的前置条件会让根回涨、但把整体和根精度一起拖下来，说明**这一处重叠已经贴着噪声底**，靠改措辞解决不了——要动就得换一个行为更稳定的驱动模型，或把每条用例的运行次数提上去。

#### v0.11 结构变更：并行派发 leaf 退役

措辞路线走不通后改用结构方案：给 `zhanggui-dispatching-parallel-agents` 补质量语料实测（`results/quality-RETIRED-dispatching.json`，2 例 × 2 臂）：

| 用例 | with_skill | without_skill | delta |
|---|---|---|---|
| 三包并行派发 | 0.25 | 0.50 | **-0.25** |
| package.json 共享冲突 | 1.00 | 1.00 | +0.00 |
| 平均 | 0.625 | 0.750 | **-0.125** |

delta 为负 → 按“delta ≤ 0 要么删要么改到能赢”的规则退役。纪律并入编排器执行阶段的 `parallel-dispatch.md`（后随编排器归档，现位于 [`skills/zhanggui-systematic-debugging/references/parallel-dispatch.md`](../skills/zhanggui-systematic-debugging/references/parallel-dispatch.md)），由调试技能内联执行。**并行派发不再是可发现技能**。

随之调整：语料里 `dis-pos-01..10` 重标为 `expected_skill: null`（没有任何技能该认领它们；质量族显示不加载技能的产出更好），目录从八个技能缩到七个，快照 digest 重算。

**一次被作废的验证，及由此学到的方法论**：退役后第一次跑 `^zg-pos|^dis-pos`，其中一次运行竟加载了已删除的 `zhanggui-dispatching-parallel-agents`——原因是本机 `~/.claude/skills` 还留着退役前的八技能部署，与评测器暂存的七技能目录同场竞争。该记录改名为 `results/triggers-DISCARDED-stale-host.json`，**不得引用**。结论：**跑触发族之前必须先把被测宿主部署同步到当前 catalog**，否则旧技能会作为幽灵参赛者污染结果；这条以前只写在"宿主自带技能关不掉"里，不够具体。

结构验证随后在干净宿主（两处宿主目录都已同步到七技能）上重跑：`results/triggers-v0.11-post-retirement.json`，`^zg-pos|^dis-pos` 20 条 × 3 次、59/60 次有效、并发 6、600 秒超时。

| 指标 | 值 |
|---|---|
| 根 recall | 0.525（run 级） |
| 根 precision | **1.000**（该子集零误触发） |
| 训练 / validation | 7/12 · 5/8 |
| 出现退役 leaf 的运行 | **0**（幽灵参赛者消失） |

逐条最关键的翻转：`zg-pos-03`（三包统筹，曾被 dispatching 3/3 抢走）0/3 → **2/3 通过**；`zg-pos-09`（多端统筹）0/3 → 1/3，仍不过，但失败形态已从“被 leaf 抢走”变成“不加载任何技能”。`zg-pos-07` 也从 1/3 → 2/3 通过。代价是 `zg-pos-01`、`zg-pos-06` 各掉一档，属同一量级的方差。

**不得**把这次变更与 v0.10 的 37/41 直接相减——catalog 构成已变（8→7 技能、10 条用例重标），口径不同。

#### 独立验证集实验：“多端/统筹”族能不能靠措辞救回来

`zg-pos-09` 属于一个更普遍的家族（“两端一起改 / 你从头到尾负责 / 全部交给你”）。为不碰 validation，另写了 3 条全新查询（`fresh-multi-01..03`，从未参与任何调参）单跑：

| 版本 | 结果 |
|---|---|
| 退役后、加 pushy 措辞前（`results/triggers-v0.11-holdout.json`） | **0/3 命中，9 次运行全部不加载** |
| 改成祈使句 + “Even when the ask sounds like plain implementation…”（`results/triggers-v0.11-holdout-pushy.json`） | **1/9 次命中**，每例仍 0/3 |

结论：这不是描述措辞的问题，而是官方指南写明的天花板——*agent 只在任务超出自身能力时才查技能*，“你帮我统筹”对它来说属于能直接做的事。因此 **pushy 改写已回滚**（描述退回 580 字符版本，该版本在退役后子集上有实测支撑：根 recall 0.525 / precision 1.000），改动记录也已从 `changes_since_supersede` 删除——没有证据支撑的改动不留在记录里。

**换驱动模型复验（2026-11-01）**：同渠道换 `deepseek-flash`（`results/triggers-v0.11-holdout-deepseek.json`，3 条 × 3 次，8 次有效）：

| 驱动模型 | `fresh-multi-01..03` 命中 |
|---|---|
| `qwen3.8-flash` | 0/9 |
| `qwen3.8-flash` + pushy 措辞 | 1/9 |
| `deepseek-flash` | **0/8** |

两个独立模型复现同一结果 → 天花板与模型无关，是“这类请求在 agent 判断里不需要技能”这一层，不是 description 能修的。附带记录一个可复用事实：同渠道下 `deepseek-flash` 的首字延迟约 **132 秒**（qwen 约 2 秒），不适合做需要成百次调用的触发测量。

要覆盖这一族，只剩接受“这类请求由模型直接处理”（质量族显示不带技能并不更差），或者改写这类用例的标注预期——但那属于用结果反推标签，不做。

#### v0.12 结构变更：编排器退役、catalog 扁平化

上面整条 v0.10/v0.11 测量链的最终结论是**结构性**的：根 recall 上限约 0.5-0.6（两个独立驱动模型复现），而“统筹”族请求在 agent 判断里不需要技能——这是官方指南写明的天花板，不是 description 能修的。与此同时四个工程技能各自约 0.90 触发率。因此 `zhanggui` 编排器整体退役，归档到 `docs/archived/zhanggui-orchestrator/`；四个 `zhanggui-*` 工程技能改为自包含（删除 Invocation Modes 与 Zhanggui Embedded 契约，正文按 catalog name 互引）。`zg-pos-*` 用例随技能一并删除，语料补到 120 条并新增 20 条查询。

**扁平 catalog 尚未重测**：`status` 仍为 `pending-reevaluation`，触发族全量要在干净宿主（宿主目录先同步到六技能 catalog）上跑一次。

`results/triggers-train-DISCARDED-ratelimited.json` 是**作废**记录：那次运行有 81/279 次调用因端点限流（11 请求/分钟）失败，不得引用其速率。

`results/triggers-DISCARDED-spark-subset-{broad,current}.json` 是**作废**记录：2026-10-30 用 `spark-x2.6`（xf-yun `/anthropic` 端点、`claude` host）跑 `zg` + `nul` + `nm` 共 44 条 × 1 run × 2 臂，81 次成功调用里只有 **1 次**触发了技能。该模型不按 Claude Code 的技能协议先调 `Skill`，于是 `nul` / `nm` 这两个"不该触发"的分组白送分，两臂差异（宽 1 次 vs 窄 0 次）只等于一个事件。它测的是模型习惯，不是 description，任何速率都不得引用。顺带记一条可复用的结论：触发族要求驱动模型会遵循技能协议，`spark-x2.6` 适合当质量族判官或写作用第二意见，不适合做触发测量。

质量族（每技能 2 例，每臂 1 次）：

| 技能 | with_skill | without_skill | delta | 报告 |
|---|---|---|---|---|
| `zhanggui-systematic-debugging` | 1.000 | 0.667 | **+0.333** | `results/quality-debugging.json` |
| `zhanggui-test-driven-development` | 1.000 | 0.833 | **+0.167** | `results/quality-tdd.json` |

两例的 with 臂都确认加载了对应技能、without 臂都没有。**方差警告**：每技能 2 例、每臂 1 次，delta 在配置微调之间摆动明显，这组数字只能作为“技能目前跑赢了自己的基线”，不足以判断稳定性。

2026-10-30 追加的四个技能（其中三个已按这批数据退役）（**另一套测量条件**，与上面两行不可直接合并）：host `claude`、驱动模型 `deepseek-flash`、私有 Anthropic 兼容网关、判官身份 `ce24d4a9bd7b3be0`、并发 4。

| 技能 | 类型 | with_skill | without_skill | delta | 报告 |
|---|---|---|---|---|---|
| `zhanggui-verification-before-completion` | 过程纪律 | 1.000（3 例） | 1.000 | **+0.000** | `results/quality-RETIRED-verification.json` |
| `zhanggui-requesting-code-review` | 过程纪律 | 1.000（2 例） | 1.000 | **+0.000** | `results/quality-RETIRED-requesting.json` |
| `zhanggui-receiving-code-review` | 过程纪律 | 1.000（2 例） | 1.000 | **+0.000** | `results/quality-RETIRED-receiving.json` |
| `decision-notes` | 仓库特有工件 | 1.000（2 例） | 0.100–0.600 | **+0.300 ~ +0.900** | `results/quality-decision-notes.json` |

读法:

- **三个过程纪律型技能全部是 0，且两臂都满分**。案例是刻意挑的对抗形状：一份"昨天的通过报告"而今天代码已挂、把外部值直接拼进 SQL、`assert.equal(f(100), f(100))` 这种自我复算的假测试、一条**错的**评审意见。无技能臂在这 7 条上全部自己做到了——跑测试、找出注入、看破假测试、驳回错意见。按本文件第 76 行的规矩，这三条要么退役，要么改写成模型自己做不到的内容，不能靠继续调 description 挽救。
- `decision-notes` 的 with 臂两轮都是 1.000，without 臂在两轮之间从 0.600 掉到 0.100，**delta 区间写在表里而不是取一个数**。方向明确，绝对值不稳定。
- 由此得到的分类假设（尚未在其余 5 个技能上验证）：**内容里有"模型推不出来的仓库事实"的技能才有增量，纯工程纪律没有**。
- 这一轮的判官臂波动比触发族更大：同一提示、同一用例，without 臂两次跑出 1.00 和 0.00。任何单次质量族结论都不足以下判断，至少 3 轮取中位数。

### v0.12 质量族全覆盖实测（6/6 技能，host `pi`）

**测量条件（不是附注）**：host `pi`（完全隔离：`--no-session --no-extensions --no-mcp --no-themes --no-prompt-templates --no-context-files --no-skills`，单臂注入 `--skill <dir>`）、驱动模型 `magpie/l-wxunming/deepseek-flash`（`--thinking off`）、跨家族独立判官 `magpie/nexus/gpt-6.3-astra`（判官身份 `ce24d4a9bd7b3be0`）、并发 4、每臂 1 轮（属首轮摸底与定向修错验证，后续结论加固仍建议 `--runs 3` 取中位数）。

| 技能 | 正文行数 | with_skill | without_skill | delta | 报告 |
|---|---|---|---|---|---|
| `setup-collaboration-files` | 215 | 1.000（2 例） | 0.000 | **+1.000** | `results/quality-v0.12-pi-setup-collaboration-files.json` |
| `decision-notes` | 95 | 0.900（2 例，实质 1.000） | 0.200 | **+0.700** | `results/quality-v0.12-pi-decision-notes.json` |
| `zhanggui-finishing-a-development-branch` | 75 | 1.000（2 例） | 0.667 | **+0.333** | `results/quality-v0.12-pi-finishing.json` |
| `zhanggui-test-driven-development` | 83（瘦身 -75%） | 1.000（2 例） | 0.733（含 1 条判官非 JSON） | **+0.267** | `results/quality-v0.12-pi-tdd.json` |
| `zhanggui-using-git-worktrees` | 86 | 0.875（2 例） | 0.625 | **+0.250** | `results/quality-v0.12-pi-worktrees.json` |
| `zhanggui-systematic-debugging` | 77（瘦身 -69%） | 0.889（3 例，含 3 次失败停机对抗） | 0.667 | **+0.222** | `results/quality-v0.12-pi-debugging.json` |

全部 6 个技能 `with_skill` 臂 100% 真实激活了目标技能，且全部呈现明确正 delta（`+0.222` 至 `+1.000`）。本轮实测额外抓出并修复了两处隐蔽缺陷：`setup-collaboration-files/references/templates.md` 与 `rules.md` 关于 `CLAUDE.md` 是否带标题的自相矛盾（修后 `with_skill` 从 0.775 升至 1.000），以及 `zhanggui-using-git-worktrees` 中目录尚未创建时 `git check-ignore -q .worktrees` 缺尾部斜杠导致误报退出码 1 的坑。

`evals/catalog-current.json` 的 `status` 仍为 `pending-reevaluation`：当前目录的触发数字由新的触发族产出，而该门的 `measured` 分支要求一份判官 harness 形态的 summary，本批没有为让门变绿去改它。

## 历史:旧判官 harness

`skill-triggering.json`(122 条)+ `run-v0.9-*.mjs` / `build-v0.9-*.py` + `results/v0.6..v0.9-routing-summary.json` 是 2026-09-16 之前的做法。

它的做法是**让判官只读 name + description 在候选里挑一个**,测出来的是"描述之间打不打架",**不是"技能会不会触发"**。局限:

- 判官没有"这任务模型自己就能干、根本不必查技能"这个选项,所以口径比真实激活宽。
- 用例由作者手写、措辞贴近 description 原文,测的是词汇重叠。
- 没有 train/validation 划分:几处修订是针对具体失败用例做的,又在同一批用例上报速率,按上游定义属于**过拟合**。

保留它的理由:它确实抓到过 3/3 的确定性误路由,是**廉价的描述冲突冒烟测试**。但它的输出:

- **不是发布门槛**;
- **不得当作触发率引用**;
- 已发布的 summary 是只读历史记录,任何情况下都不回填。

读它们的正确姿势:把它当"description 冲突检查",不当"技能触发测量"。
