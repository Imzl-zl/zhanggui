---
name: zhanggui-using-git-worktrees
license: MIT
description: Creates an isolated git worktree for feature work so the main working tree stays untouched, and tears one down again when the work is done. Use when feature work needs an isolated checkout, a write scope separated from the main working tree, or a dedicated workspace for executing an implementation plan, when parallel features each need their own checkout, when the workspace has to be isolated before a plan starts, and when an existing worktree has to be set up or cleaned up rather than left behind, even if the request never says 'worktree'.
---

# Using Git Worktrees

Derive the work goal from the request and finish after reporting the workspace and baseline.

For manual creation, choose `BranchName` from an explicit user name first, then an unambiguous repository branch convention, otherwise `feature/<lowercase-hyphen-goal>`. State the chosen rule before creating anything.

Any consent or failure-path decision goes through the host's ask capability and waits locally before proceeding.

## Core Principle

Detect existing isolation first. Prefer host-native worktree tools. Use manual git worktrees only as a fallback. Never fight the host or nest isolation.

## Step 0: Detect Existing Isolation

```bash
git rev-parse --git-dir
git rev-parse --git-common-dir
git rev-parse --show-superproject-working-tree
git branch --show-current
```

- Different git/common dirs and no superproject path means this is already a linked worktree. Skip creation and continue with setup/baseline.
- A superproject path means submodule, not worktree; treat it as a normal checkout.
- In a normal checkout, honor an existing user worktree preference. Without one, ask once for consent through the host and wait for the answer. A refusal means work in place and continue with setup/baseline.

## Step 1: Create Isolation

### Native Host Tool First

Use `EnterWorktree`, `WorktreeCreate`, `/worktree`, or an equivalent exposed host capability when available. Native ownership controls placement and cleanup; do not also run `git worktree add`.

### Manual Git Fallback

Directory priority is explicit user preference, existing `.worktrees/`, existing `worktrees/`, then `.worktrees/`. Store the selected relative directory as `WORKTREE_DIR` and the full target as `WORKTREE_PATH="$WORKTREE_DIR/$BRANCH_NAME"`.

Before running `git worktree add` for a project-local worktree, verify that `$WORKTREE_DIR` is already ignored — **never create the worktree first and fix `.gitignore` afterwards**. Check with a trailing slash (`git check-ignore -q "${WORKTREE_DIR%/}/"`) so a directory rule like `.worktrees/` matches even before the directory exists. If it exits non-zero, append `${WORKTREE_DIR%/}/` to `.gitignore` and re-run `git check-ignore -q "${WORKTREE_DIR%/}/"` until it exits 0, leaving `.gitignore` uncommitted (never stage or commit it without explicit user authorization or a pre-existing project rule).

Only after `git check-ignore -q "${WORKTREE_DIR%/}/"` exits 0:

```bash
# 1. Verify ignore rule FIRST (trailing slash ensures directory rules match before mkdir)
git check-ignore -q "${WORKTREE_DIR%/}/"

# 2. Only then create the worktree and switch into it
git worktree add "$WORKTREE_PATH" -b "$BRANCH_NAME"
cd "$WORKTREE_PATH"
```

The cwd handoff is a hard gate: run project setup, baseline, and every follow-on edit only from `WORKTREE_PATH`. If creation or switching cwd fails, report `blocked` and the exact partial state; never report `isolated` or silently edit the original checkout. Run manual creation from the common repository root. If sandbox permissions reject creation before any worktree exists, continue in place only when that preserves the user's requested isolation tradeoff; otherwise return blocked.

## Step 2: Project Setup

Detect the repository's existing setup path and run it: `package.json` uses its declared package manager, Cargo uses `cargo build`, Python follows the existing requirements/pyproject tool, and Go uses `go mod download`. Do not introduce a new package manager.

## Step 3: Verify Baseline

Run the project's actual test command before changing production files.

- Passing baseline: record command, counts, and zero failures.
- Failing baseline: report the failures, then ask whether to investigate or continue. Never silently proceed.
- No test command: record `Baseline: not available` with the repository evidence used to establish that fact. Never report it as passing.

## Red Flags

- Creating another worktree after existing isolation was detected.
- Running manual `git worktree add` when the host owns worktrees.
- Creating a project-local worktree before verifying ignore rules.
- Inventing a task or branch name with no stated rule.
- Skipping setup/baseline, or continuing past a failing baseline without a decision.
- Staging or committing `.gitignore` setup without explicit authorization.
## Completion Contract

```text
Workspace: 路径与分支；原地工作时明确写 in-place
Baseline: 测试命令与结果，或 not available + evidence
SetupChange: none | .gitignore modified-uncommitted
Outcome: isolated | in-place | blocked
```

Report the workspace and stop. Do not claim that an unspecified task has started. Branch integration and cleanup is a separate capability covered by `zhanggui-finishing-a-development-branch`; this skill does not perform it.
