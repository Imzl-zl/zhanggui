# Zhanggui skills

一个 **skills 创作项目**：产物是 Agent Skills 本身，不是应用代码。仓库根同时是分发单元（Claude Code / Codex 插件），无构建依赖。

共 6 个 strict Agent Skills，扁平 catalog、各自凭 description 被发现：

| 技能 | 内容 |
|---|---|
| `zhanggui-systematic-debugging` | 证据先行的系统化调试：定位根因、写回归测试 |
| `zhanggui-test-driven-development` | 先红后绿：失败测试先行，最小实现过绿 |
| `zhanggui-using-git-worktrees` | 隔离 git worktree 的创建与清理 |
| `zhanggui-finishing-a-development-branch` | 已验证分支/worktree 的收尾决策（merge / PR / 保留 / 丢弃） |
| `setup-collaboration-files` | 项目协作体系初始化 / 归一（AGENTS.md、`docs/`、`.agents/notes/`、tools.md、memory.md） |
| `decision-notes` | 决策笔记的落盘与生命周期（非平凡判定、四格、状态迁移、取代与冻结） |

曾经的 selective-hybrid 编排器 `zhanggui` 已退役：规范里不存在路由技能，编排器在测量中召回率只有 ~0.5-0.6，而四个工程技能各自 ~0.90。设计档案保留在 [`docs/archived/zhanggui-orchestrator/`](docs/archived/zhanggui-orchestrator/zhanggui/)。

其余目录全是辅助设施：`scripts/` 校验与部署、`tests/` 契约断言、`evals/` 触发数据集、`docs/` 设计论证。目录布局遵循 [Agent Skills 规范](https://agentskills.io/specification)：一个技能 = 一个含 `SKILL.md` 的目录，`name` 等于目录名，按需资源分层到 `references/`、`scripts/`、`assets/`。

> 本 README 只是导览，不参与运行，也不复述规则细节——避免出现第三份会漂移的“真值”。运行契约以各技能自身的 `SKILL.md` 为准；完整设计论证见 [Skill 融合工作流设计](docs/skill-fusion-design.md)（编排器部分见 `docs/archived/`）。

集合打包版本 v0.12.0。

description 现已对齐开放规范：规范要求「既描述这个技能做什么，也描述何时用它」，官方作者指南的示例一律是**能力在前、`Use when` 触发子句在后**，并要求「宁可写得多一点」（显式列出用户没直接点名领域也算的场景）。此前全部 description 只写触发条件，能力那半个信号完全缺席，已整体改写（触发关键词与前置条件逐字保留）。四个被钉子评测的工程技能 description 目前处于**待重测**状态。

评测方法也已换成社区标准的两族：**触发族**用真 agent 观测宿主实际加载了哪个技能（`evals/triggers/`，120 条语料 + 固定 train/validation 划分），**质量族**用 with_skill / without_skill 对照看 delta（`skills/<skill>/evals/`）。运行状态、测量条件与现有数字**只在 [`evals/README.md`](evals/README.md) 维护**，本文不复制。旧判官 harness 降级为廉价的历史描述冲突检查，**不是发布门槛**。

tdd / finishing / dispatching 三处按 v0.8 的确定性误路由做的修订，以及两个 standalone 技能（`setup-collaboration-files`、`decision-notes`，不在路由评测范围内）的情况，见 [`evals/catalog-current.json`](evals/catalog-current.json)。

## 架构要点

- **Six strict catalog entries**：六个技能均使用 strict Agent Skills frontmatter（`name` / `description` / `license`），无 orchestrator、无内部 stage、无 WorkflowState。
- **选中只靠 description**：宿主启动时只注入 `name` + `description`，规范要求它同时说清「做什么」和「何时用」。所以 description 先写能力、再接 `Use when` 触发子句，不写仲裁条款、不写行为指令、不概述工作流；这条约束由 `tests/skill-discovery.test.mjs` 机械卡住。
- **每个技能自包含**：没有 invocation modes、没有 Embedded envelope、没有 SkillRequest/SkillResult。技能间只在正文按 catalog name 互引（如 debugging 需要时激活 `zhanggui-test-driven-development`），由宿主自己决定加载。
- **验证命令**：trigger eval 见下方命令；完整 collection 仍是唯一安装单元。

## 快速使用

直接描述任务即可；支持 model-selected skills 的宿主会按 description 自动匹配对应技能：

- 「这个测试挂了，帮我查根因」→ `zhanggui-systematic-debugging`
- 「加个功能，先写测试」→ `zhanggui-test-driven-development`
- 「帮我建个隔离的 worktree 改这个」→ `zhanggui-using-git-worktrees`
- 「这个分支验证过了，怎么落地」→ `zhanggui-finishing-a-development-branch`
- 「初始化项目协作文件」→ `setup-collaboration-files`
- 「记下为什么选了这个方案」→ `decision-notes`

技能之间不互相调度：需要并行派发或跨技能协作时，正文用 catalog name 指名，宿主自己加载。

### 配套 `/命令`（Prompt Templates）

`prompts/` 收录需要**手动显式切换**的思考姿势模板（不占启动时的 skill 触发池，不与 `skills/` 抢路由；`package.json` 已通过 `pi.prompts` 暴露）：

| 命令 | 用途 |
|---|---|
| `/redteam [方案]` | 最强反对者逆向压测（≥3 边界反例 + 独立核验 + 重评） |
| `/reassess [主题]` | 聊偏归拢器：脱离前文迎合惯性，独立重评取舍与不确定点 |
| `/reframe [需求]` | 先质疑问题定义（症状 vs 原因、手段 vs 目标），澄清后给 3 版差异化方案 |
| `/second-order [改动]` | 推演改动的二阶、三阶连锁影响与长期维护成本 |
| `/archaeology [目录]` | 结合 Git 历史与新人认知成本，识别可安全删除的历史包袱 |

## 仓库结构

```text
zhanggui/                             # 仓库根 = 创作项目 = 插件 = marketplace
├── .claude-plugin/
│   ├── marketplace.json          # 列出本仓库自身（source: "./"）
│   └── plugin.json               # Claude Code manifest; skills -> ./skills/
├── .codex-plugin/plugin.json     # Codex manifest; skills -> ./skills/
├── .agents/skills/               # vendored 开发工具技能（writing-skills），不参与交付
├── package.json                  # npm scripts + pi package skills entry
├── AGENTS.md / CLAUDE.md         # 本仓库开发规则（CLAUDE.md 只指向 AGENTS.md）
├── LICENSE / README.md
├── docs/                         # design rationale, not loaded at runtime
│   └── history/                   # 已完成变更的计划/设计快照，只作追溯
├── evals/
│   ├── README.md                 # 两族方法论、运行方式与成本
│   ├── triggers/                 # 族 1 语料：全域触发用例 + 固定 train/validation 划分
│   ├── results/                  # 运行记录（旧判官 summary 只读）
│   └── catalog-current.json      # 当前 description 目录的 digest 门
├── scripts/
│   ├── validate-agent-skills.mjs # strict Agent Skills validation（自动发现 skills/）
│   ├── run-trigger-eval.mjs      # 族 1 runner：真 agent 观测激活
│   ├── run-quality-eval.mjs      # 族 2 runner：with/without 对照看 delta
│   └── deploy-skills.sh          # mirror skills/ into a host skills dir
├── tests/                        # discovery / routing / trigger contracts
└── skills/                       # the only source of truth
    ├── setup-collaboration-files/             # standalone bootstrap skill
    │   ├── SKILL.md
    │   └── references/{rules,templates,scan-signals}.md
    ├── decision-notes/           # standalone note lifecycle skill
    │   ├── SKILL.md
    │   └── references/{notes-contract,note-template}.md
    ├── zhanggui-systematic-debugging/
    │   ├── SKILL.md
    │   ├── references/           # root-cause tracing, defense in depth, waiting
    │   ├── scripts/find-polluter.sh
    │   └── evals/                # 族 2 语料 + buggy-cart 夹具（故意 1 个测试失败）
    ├── zhanggui-test-driven-development/
    │   ├── SKILL.md
    │   ├── references/testing-anti-patterns.md
    │   └── evals/                # 族 2 语料 + fresh-cart 夹具（全绿）
    ├── zhanggui-using-git-worktrees/SKILL.md
    └── zhanggui-finishing-a-development-branch/SKILL.md
```

`skills/` 是唯一真值源。宿主 skills 目录（`~/.claude/skills/`、`~/.agents/skills/`、`~/.codex/skills/`）与仓库内 `.pi/` 快照一律视为生成产物，只能由安装或 `scripts/deploy-skills.sh` 写入，不在那里改规则。仓库内 `.claude/`、`.codex/` 快照已删除：它们只是为了让人直观看到该放哪儿，而本节的安装命令已经表达同一件事，留实体副本只会制造第二个真值源。

各宿主读哪个目录（**实测**，不是推测）：`~/.agents/skills/` 是 Codex / Copilot / Gemini / pi 认的跨运行时别名，**Claude Code 不读它**；Claude Code 只认 `~/.claude/skills/` 或插件安装。所以共享部署放 `.agents`，Claude Code 单独走插件或 `--target claude`。Bundled resource 按 Agent Skills 惯例分层：`references/` 放按需加载的文档，`scripts/` 放可执行脚本。

开发本仓库用的第三方技能放 `.agents/skills/`，与交付物隔离（plugin manifest、validator、deploy 都只看 `skills/`）。目前只装了 [`writing-skills`](.agents/skills/README.md)——superpowers 的技能创作方法论，新建或大改技能前先读它。

### 安装单元：完整 collection

完整可移植单元是 `skills/` 下的全部目录（四个 `zhanggui-*/` + `setup-collaboration-files/` + `decision-notes/`），无需构建。按宿主能力优先选择正式安装方式：

**1. Claude Code 插件（首选）**

仓库根同时带 `.claude-plugin/marketplace.json` 和 `.claude-plugin/plugin.json`，可直接作为 marketplace 安装：

```text
/plugin marketplace add Imzl-zl/zhanggui      # 或本地路径
/plugin install zhanggui@zhanggui-marketplace
```

插件安装由宿主管理版本与更新，不产生手工副本。

**2. Codex 插件**

宿主加载仓库根 `.codex-plugin/plugin.json`（skills root 指向 `./skills/`）。

**3. 裸 collection（宿主不支持插件时）**

```bash
./scripts/deploy-skills.sh --target claude     # ~/.claude/skills
./scripts/deploy-skills.sh --target codex      # ~/.codex/skills
./scripts/deploy-skills.sh --target agents     # ~/.agents/skills
./scripts/deploy-skills.sh --target DIR --dry-run
```

脚本从 `skills/` 单向镜像每个技能目录并删除目标里已不存在的文件，因此过期副本不会变成第二真值源；它不触碰目标目录内其他来源的技能。

也可以直接手工复制——插件不是必需的：

```bash
cp -R skills/zhanggui-* skills/setup-collaboration-files skills/decision-notes ~/.agents/skills/
```

手工复制和脚本的唯一区别是脚本会清掉目标里源已删除的残留文件。改名或删除文件后用手工复制会留下过期副本，所以重复部署优先用脚本。

`setup-collaboration-files` 和 `decision-notes` 都可单独复制，它们不依赖其他技能，但两个一起装才完整——一个铺骨架，一个写笔记。Agent Skills 是渐进加载：启动只注入每个技能的 frontmatter；实际匹配后才加载对应 `SKILL.md`。技能间互引只写 catalog name，不当 sibling 路径当业务接口。不要同时启用插件与裸 collection。

### 宿主调用模型

- 六个技能的 `name` + `description` 全部 catalog-visible，均可被宿主按 description 自动匹配或用宿主原生命令手动调用；description 里没有任何互斥仲裁。
- 每个技能自包含、只有一份契约：没有 invocation modes、没有 Embedded envelope。技能间互引按 catalog name 写，宿主决定是否加载。
- 没有编排器：复杂请求由宿主按 description 自己拆到对应技能，或模型直接处理。

## 协作文件体系（setup-collaboration-files + decision-notes）

两个独立技能是**同一套体系的两半**，靠一条单向依赖相连：`setup-collaboration-files` 铺骨架并写仓库不变量，`decision-notes` 执行写作与生命周期，任一方都不复述另一方的规则（由 `tests/collaboration-contract.test.mjs` 机械卡住）。

| 技能 | 时机 | 职责 |
|---|---|---|
| `setup-collaboration-files` | 一次性接入或归一 | 建目录、写根 `AGENTS.md` 军规、生成 `.agents/notes/AGENTS.md` 与 `docs/AGENTS.md` |
| `decision-notes` | 每次非平凡改动 | 非平凡判定、四格写法、状态迁移、取代与冻结 |

`setup-collaboration-files` 的产物：

| 产物 | 用途 |
|---|---|
| `AGENTS.md` / `CLAUDE.md` | 全仓 canonical 规则文件；`CLAUDE.md` 仅为 `@AGENTS.md` 兼容入口 |
| `<子目录>/AGENTS.md` | 模块就近规则，不往根上堆 |
| `docs/` + `docs/AGENTS.md` | 现状真理源与文档标准（字数预算、去废话、禁手抄生成物） |
| `.agents/notes/` + `.agents/notes/AGENTS.md` | 因果真理源与其仓库不变量 |
| `tools.md` | 稳定协作知识、常用命令、模式、坑点 |
| `memory.md` | 当前状态快照 + 最近活跃窗口（不含决策条目） |

旧的 `memory/archive/YYYY-MM.md` 月度流水已退役：已有文件保留不动、不再追加，仍在生效的条目建议迁入 `.agents/notes/` 或 `docs/postmortem/`。

描述“初始化项目协作文件”或“写决策笔记 / 记录为什么这么选”类请求即可自动匹配对应技能；Claude Code 安装插件后也可用 `/setup-collaboration-files`、`/decision-notes` 薄壳命令进入。全新初始化与已有规则归一两种模式由技能内部自动识别，重写前自动备份；规则与模板原文只在 [`skills/setup-collaboration-files/`](skills/setup-collaboration-files/SKILL.md) 与 [`skills/decision-notes/`](skills/decision-notes/SKILL.md)。

## 核心概念地图

规则原文只在右列出处维护，此表只是索引（`references/...` 相对各自技能目录）：

| 概念 | 一句话 | 规则出处 |
|---|---|---|
| 系统化调试 | 证据先行定位根因，回归测试守住发现 | `skills/zhanggui-systematic-debugging/SKILL.md` |
| TDD | 先写失败测试，最小实现过绿 | `skills/zhanggui-test-driven-development/SKILL.md` |
| Worktree 隔离 | 隔离检出与清理 | `skills/zhanggui-using-git-worktrees/SKILL.md` |
| 分支收尾 | 已验证工作的落地决策（merge / PR / 保留 / 丢弃） | `skills/zhanggui-finishing-a-development-branch/SKILL.md`、`references/verification.md` |
| 并行派发 | 调试中多个子问题的并行 agent 派发 | `skills/zhanggui-systematic-debugging/references/parallel-dispatch.md` |
| 协作骨架 | 项目协作文件初始化/归一 | `skills/setup-collaboration-files/SKILL.md` |
| 决策笔记 | 四格记录与生命周期 | `skills/decision-notes/SKILL.md` |

## Runtime

### 可发现技能

- `zhanggui-systematic-debugging`
- `zhanggui-test-driven-development`
- `zhanggui-using-git-worktrees`
- `zhanggui-finishing-a-development-branch`
- `decision-notes`
- `setup-collaboration-files`

### 文档维护

生产代码的文件行数可作为拆分信号；Skill 和设计文档不设 300 行硬上限。必要时按职责做 progressive disclosure，但不得为满足数字删除约束、示例或可读空白。

## 验证与验收命令

### Automated verification

```bash
npm test                                 # node --test "tests/**/*.test.mjs"
npm run validate                         # node scripts/validate-agent-skills.mjs
npm run check                            # 两者串跑
```

Expected: npm test 全过；validator 最终行报告 `Validated 6 strict Agent Skills.`

测试命令**必须**限定在 `tests/`：`skills/*/evals/files/` 下的评测夹具是故意会失败的（比如 `buggy-cart` 有一个测试就该挂），裸跑 `node --test` 会把它当成仓库测试招进来。

validator 会给 Python 子进程注入 `PYTHONUTF8=1`，避免中文 Windows 语系下 GBK 解码 UTF-8 skill 文件时崩溃。

### Skill eval（两族）

方法、成本与当前状态见 [`evals/README.md`](evals/README.md)。两族不得混用：触发族回答“技能会不会加载”，质量族回答“加载后有没有比没技能更好”。

```bash
# 族 1：触发质量（标注语料 + 真 agent，看宿主实际加载了哪个技能）
npm run eval:triggers -- --dry-run
npm run eval:triggers -- --host claude --filter '^tdd-pos' --runs 1     # 先校准 adapter
npm run eval:triggers -- --host claude --out evals/results/triggers.json

# 族 2：输出质量（with_skill / without_skill 各跑一遍，看 delta）
npm run eval:quality -- --skill zhanggui-systematic-debugging --dry-run
npm run eval:quality -- --skill zhanggui-systematic-debugging --out evals/results/quality-debugging.json
```

两族语料已就位并通过结构校验（`tests/trigger-corpus.test.mjs` / `tests/quality-corpus.test.mjs`）。运行状态、速率与方差警告以 [`evals/README.md`](evals/README.md) 为唯一出处，本文不复述任何数字——复述过一次，几天内就过期了。全量触发评测是 120 条 × 3 次 = 360 次 agent 调用。

### 历史：旧判官 harness（非发布门槛）

```bash
node --test tests/skill-trigger-data.test.mjs
# 当前目录快照与测量状态在 evals/catalog-current.json（现为 pending-reevaluation）
# 历史测量：evals/results/v0.9-routing-summary.json（被取代的目录，含对照 arm）、evals/results/v0.8-routing-summary.json、evals/results/v0.7-routing-summary.json
```

旧做法让判官**只读 name + description 在候选里挑一个**，测出来的是“描述之间打不打架”，不是“技能会不会触发”：判官没有“这任务模型自己就能干、不必查技能”这个选项，用例又是作者手写、措辞贴近 description 原文，而且没有 train/validation 划分。它是廉价的描述冲突冒烟测试，**不是发布门槛，也不得当作触发率引用**。

Observed v0.9 summary facts（**历史**：对 v0.9 当时的 description 目录测得——三处修订后的 catalog，catalog 含 9 个 zhanggui 技能 + 6 个无关第三方干扰项，A/B 双 arm 同批判官模型，见 [`evals/results/v0.9-routing-summary.json`](evals/results/v0.9-routing-summary.json)）。该目录此后已按规范整体改写，下列速率**不描述当前目录**：

- 732/732 slots 有效（主批判官 deepseek-v4-flash:off；最后 4 个 root-side case 因该模型配额耗尽改用 glm-5.3-flash 补评，全部命中预期）
- 处理组 root rates: explicit/implicit/root-first-conflict = 1.0, root_false_positive = 0.019（全部满足阈值）
- 处理组 leaf: 正例除 dispatching 0.833（`dispatching-pos-03`，两 arm 一致，判官批次差异）外全部 1.0，含 tdd、worktrees、finishing——v0.8 的五个退化点全部消失
- 处理组 leaf 负例误触发全部 0（v0.8: worktrees 0.111 / dispatching 0.222 / finishing 0.167）
- 对照 arm（v0.7 旧 description 原文，同批判官）: root 同样达标，leaf 除 dispatching 0.833 外全部 1.0，负例全 0
- 判官提示词身份与 v0.8 相同（`evaluator_identity_sha256`）；judge harness 从每槽独立判断改为每 case 6 槽一批（见 summary `judge_note`），跨版本对比需带批次噪声前提

Observed v0.8 summary facts（**历史**：对归一化后、未做三处修订的 description 目录测得，见 [`evals/results/v0.8-routing-summary.json`](evals/results/v0.8-routing-summary.json)）：

- 122 cases × 3 runs × 2 arms = 732 slots，全部有效（transport 错误不计分，0 残余）
- transport retry policy: max 3 waves, backoffs `[0, 5, 15]`, transport-errors-only; valid wrong selections never retried
- 被测目录（treatment）root rates: explicit/implicit/root-first-conflict = 1.0, root_false_positive = 0.0（全部满足阈值）
- 被测目录 leaf: debugging/verification/receiving/dispatching/finishing positive = 1.0；tdd 0.833（`tdd-baseline-positive-02` 被 routing 到 debugging）、requesting 0.944、worktrees 0.889；负例误触发 worktrees 0.111 / dispatching 0.222 / finishing 0.167，其余 0
- 对照 arm（旧 description 原文，同批判官同干扰项）: root rates 同样 1.0/0/1.0；leaf positive tdd/receiving/worktrees/dispatching/finishing = 1.0, debugging/verification/requesting 0.944；负例误触发 worktrees 0.056 / dispatching 0.111 / finishing 0
- 相比对照 arm 的退化点（已记录于 summary `failures`，run 级明细在 `failure_evidence`）：tdd 正例 −0.167、worktrees 正例 −0.111、worktrees/dispatching/finishing 负例误触发 +0.056/+0.111/+0.167；其中只有 `tdd-pos-02`、`dispatching-neg-05`、`finishing-neg-01` 是 3/3 确定性误路由，其余为单次翻转、与对照 arm 噪音同量级（3 runs 的分辨率是 1/18 ≈ 0.056）。同一次归一化另把 debugging、verification 正例从 0.944 抬到 1.0。三个确定性用例已通过 description 修订处理并得到 v0.9 重测验证（见上）。
- focused trigger suite 10/10

Observed v0.7 summary facts（**历史**：对旧 description 目录测得，仅含 zhanggui 自身、不含干扰项，见 [`evals/results/v0.7-routing-summary.json`](evals/results/v0.7-routing-summary.json)）：

- 122 cases × 3 runs = 366 original slots
- final total attempts 393 (366 initial + 27 transport-only retries)
- transport retry policy: max 3 waves, backoffs `[0, 5, 15]`, transport-errors-only; valid wrong selections never retried
- root rates: explicit/implicit/root-first-conflict = 1.0, root_false_positive = 0.0
- all eight leaf positives = 1.0 / negatives = 0.0
- focused trigger suite 10/10

### 历史验收记录

编排器时代的 clean-host activation、collection fallback 与 47 条验收场景随 `zhanggui` 编排器一并归档，见 [`docs/archived/zhanggui-orchestrator/`](docs/archived/zhanggui-orchestrator/zhanggui/) 与设计文档 [`docs/skill-fusion-design.md`](docs/skill-fusion-design.md)。
