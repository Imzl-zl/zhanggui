import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsRoot = path.join(projectRoot, 'skills');

const read = (p) => readFile(path.join(skillsRoot, p), 'utf8');

// Behavior contract regression tests. These do NOT call an LLM; they pin the
// procedure-critical behavior text that was previously too easy to silently
// regress. The real end-to-end behavior is exercised separately against a host.

test('debug architecture finding carries a payload, not a bare status', async () => {
  const debug = await read('zhanggui-systematic-debugging/SKILL.md');

  // A bare status enum is not a finding: the completion contract must carry the
  // payload, otherwise the caller receives architecture-review-required with
  // nothing to design from.
  const payloadFields = debug.match(/ArchitectureFinding: none \|/g) ?? [];
  assert.equal(payloadFields.length, 1, 'completion contract needs exactly one ArchitectureFinding');
  assert.match(debug, /Outcome: resolved \| blocked \| architecture-review-required/);
  assert.match(debug, /architecture-review-required.*终态|停下修复/);
});

test('debug requests TDD by name for production bugfix implementation', async () => {
  const debug = await read('zhanggui-systematic-debugging/SKILL.md');
  assert.match(debug, /zhanggui-test-driven-development/);
  assert.match(debug, /TDD[\s\S]{0,80}阻塞|激活不了则阻塞/);
});

test('finishing applies its own verification discipline before offering choices', async () => {
  const finishing = await read('zhanggui-finishing-a-development-branch/SKILL.md');
  assert.match(finishing, /references\/verification\.md/);
  assert.match(finishing, /verification is required and blocks/);

  const verification = await read('zhanggui-finishing-a-development-branch/references/verification.md');
  assert.match(verification, /IDENTIFY/);
  assert.match(verification, /verified \| not-verified/);
});

test('parallel dispatch rule is self-contained inside debugging', async () => {
  const dispatch = await read('zhanggui-systematic-debugging/references/parallel-dispatch.md');
  const debug = await read('zhanggui-systematic-debugging/SKILL.md');

  assert.match(debug, /references\/parallel-dispatch\.md/);
  assert.match(dispatch, /一条消息/);
  assert.match(dispatch, /zhanggui-using-git-worktrees/);
  assert.doesNotMatch(dispatch, /SkillRequest|SkillResult|return_point|\/zhanggui\b/);
});
