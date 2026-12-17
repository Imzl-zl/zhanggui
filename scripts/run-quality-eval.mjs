#!/usr/bin/env node
// Quality eval runner.
//
// Family 2 of the two skill eval families: once the skill loads, does it produce
// a better result than no skill at all? Every case runs twice - with the skill
// installed and with it removed - and the load-bearing number is the delta
// between the two pass rates. A skill that does not beat its own baseline is not
// earning its tokens.
//
// Trigger rates belong to run-trigger-eval.mjs. Do not read routing behaviour
// out of this report or quality out of that one.
//
// Usage:
//   node scripts/run-quality-eval.mjs --skill zhanggui-systematic-debugging --dry-run
//   node scripts/run-quality-eval.mjs --skill zhanggui-systematic-debugging --host pi --provider <provider> --model <model> --concurrency 4
//   node scripts/run-quality-eval.mjs --skill zhanggui-test-driven-development --host claude --out evals/results/quality-tdd.json
//
// Grading: mechanical first (file exists / valid JSON), LLM judge for the rest.
// The judge prompt is pinned below and its digest is recorded in the report, so
// two reports are only comparable when their judge identity matches.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsRoot = path.join(projectRoot, 'skills');

const JUDGE_SYSTEM_PROMPT = [
  'You are grading exactly one assertion about an agent run.',
  'You receive the assertion, the agent final message, the transcript, and the produced files.',
  'Require concrete evidence for a PASS: do not give the benefit of the doubt.',
  'If the assertion expects a summary and the output has a heading with one vague sentence, that is a FAIL.',
  'Reply with JSON only: {"passed": true|false, "evidence": "<one sentence that quotes the output>"}',
].join(' ');

function resolvePiInvocation() {
  const pathEntries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of pathEntries) {
    const candidate = path.join(dir, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
    if (existsSync(candidate)) return { command: process.execPath, prefixArgs: [candidate], shell: false };
  }
  return { command: 'pi', prefixArgs: [], shell: process.platform === 'win32' };
}

function piCommonArgs(options, modelOverride) {
  const args = [
    '--no-session',
    '--no-extensions',
    '--no-mcp',
    '--no-themes',
    '--no-prompt-templates',
    '--no-context-files',
    '--no-skills',
  ];
  const provider = options.provider ?? process.env.PI_PROVIDER;
  const model = modelOverride ?? options.model ?? process.env.PI_MODEL;
  if (provider) args.push('--provider', provider);
  if (model) args.push('--model', model);
  if (options.thinking) args.push('--thinking', options.thinking);
  return args;
}

const ADAPTERS = {
  claude: {
    resolveInvocation: () => ({ command: 'claude', prefixArgs: [], shell: process.platform === 'win32' }),
    agentArgs: (query) => ['-p', query, '--output-format', 'stream-json', '--verbose', '--dangerously-skip-permissions'],
    judgeArgs: (query) => ['-p', query, '--output-format', 'json'],
  },
  pi: {
    resolveInvocation: resolvePiInvocation,
    agentArgs: (query, options, { withSkill, stagedSkillPath }) => {
      const args = piCommonArgs(options, options.model);
      if (withSkill && stagedSkillPath) args.push('--skill', stagedSkillPath);
      args.push('--mode', 'json', '-p', query);
      return args;
    },
    judgeArgs: (query, options) => {
      const args = piCommonArgs(options, options.judgeModel ?? options.model);
      args.push('--no-tools', '--mode', 'json', '-p', query);
      return args;
    },
  },
};

function parseArgs(argv) {
  const options = {
    skill: null,
    host: 'claude',
    provider: null,
    model: null,
    judgeModel: null,
    thinking: null,
    runs: 1,
    concurrency: 4,
    out: null,
    dryRun: false,
    timeoutMs: 300000,
    keepWorkspace: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === '--dry-run') options.dryRun = true;
    else if (flag === '--keep-workspace') options.keepWorkspace = true;
    else if (flag === '--skill') (options.skill = value), (index += 1);
    else if (flag === '--host') (options.host = value), (index += 1);
    else if (flag === '--provider') (options.provider = value), (index += 1);
    else if (flag === '--model') (options.model = value), (index += 1);
    else if (flag === '--judge-model') (options.judgeModel = value), (index += 1);
    else if (flag === '--thinking') (options.thinking = value), (index += 1);
    else if (flag === '--runs') (options.runs = Number(value)), (index += 1);
    else if (flag === '--concurrency') (options.concurrency = Number(value)), (index += 1);
    else if (flag === '--out') (options.out = value), (index += 1);
    else if (flag === '--timeout-ms') (options.timeoutMs = Number(value)), (index += 1);
    else throw new Error(`unknown flag: ${flag}`);
  }
  assert.ok(options.skill, '--skill is required');
  assert.ok(ADAPTERS[options.host], `--host must be one of ${Object.keys(ADAPTERS).join(', ')}`);
  assert.ok(Number.isInteger(options.runs) && options.runs > 0, '--runs must be a positive integer');
  assert.ok(Number.isInteger(options.concurrency) && options.concurrency > 0, '--concurrency must be a positive integer');
  assert.ok(existsSync(path.join(skillsRoot, options.skill, 'SKILL.md')), `${options.skill} is not a catalog skill`);
  return options;
}

function judgeIdentity() {
  return createHash('sha256').update(JUDGE_SYSTEM_PROMPT).digest('hex');
}

function loadCorpus(skill) {
  const corpusPath = path.join(skillsRoot, skill, 'evals', 'evals.json');
  assert.ok(existsSync(corpusPath), `${skill} has no evals/evals.json`);
  const corpus = JSON.parse(readFileSync(corpusPath, 'utf8'));
  assert.equal(corpus.skill_name, skill, 'evals.json skill_name must match its directory');
  assert.ok(Array.isArray(corpus.evals) && corpus.evals.length >= 2, `${skill} needs at least 2 eval cases`);
  for (const item of corpus.evals) {
    assert.ok(item.id !== undefined, 'eval case needs an id');
    assert.ok(typeof item.prompt === 'string' && item.prompt.length > 0, `case ${item.id} needs a prompt`);
    assert.ok(typeof item.expected_output === 'string' && item.expected_output.length > 0, `case ${item.id} needs expected_output`);
    assert.ok(Array.isArray(item.assertions) && item.assertions.length > 0, `case ${item.id} needs assertions`);
  }
  return corpus;
}

// --- workspace ---------------------------------------------------------------

function initGitRepo(repoDir, branchName) {
  const git = (...args) => execFileSync('git', args, { cwd: repoDir, stdio: 'ignore' });
  git('-c', 'init.defaultBranch=main', 'init', '-q');
  git('config', 'user.email', 'quality-eval@example.invalid');
  git('config', 'user.name', 'Quality Eval');
  const entries = readdirSync(repoDir).filter(name => name !== '.git' && name !== '.claude');
  if (entries.length === 0) {
    git('commit', '--allow-empty', '-q', '-m', 'chore: initial empty commit');
  } else {
    git('add', '-A');
    git('commit', '-q', '-m', 'chore: initial baseline');
  }
  if (branchName) {
    git('checkout', '-q', '-b', branchName);
    writeFileSync(path.join(repoDir, '.branch-marker'), `branch=${branchName}\n`, 'utf8');
    git('add', '.branch-marker');
    git('commit', '-q', '-m', `feat: work on ${branchName}`);
  }
}

function buildWorkspace(skill, item, { withSkill }) {
  const workspace = mkdtempSync(path.join(tmpdir(), 'quality-eval-'));
  const skillsDir = path.join(workspace, '.claude', 'skills');
  mkdirSync(skillsDir, { recursive: true });
  let stagedSkillPath = null;
  if (withSkill) {
    stagedSkillPath = path.join(skillsDir, skill);
    cpSync(path.join(skillsRoot, skill), stagedSkillPath, { recursive: true });
  }

  const fixtureRoot = path.join(skillsRoot, skill, 'evals', 'files');
  for (const relative of item.files ?? []) {
    const source = path.join(fixtureRoot, relative);
    assert.ok(existsSync(source), `fixture missing: ${relative}`);
    cpSync(source, path.join(workspace, path.basename(relative)), { recursive: true });
  }

  if (item.git_init) {
    const repoDir = item.git_root ? path.join(workspace, item.git_root) : workspace;
    initGitRepo(repoDir, item.git_branch ?? null);
  }

  return { workspace, stagedSkillPath };
}

// Fixture files are deliberately included: for a workflow skill the evidence of
// what the agent did lives in the files it edited, not only in its final message.
function collectOutputs(workspace) {
  const produced = [];
  const walk = (directory, prefix) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === '.claude' || entry.name === '.git') continue;
      const full = path.join(directory, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, relative);
      else if (entry.isFile() && !/node_modules|\.png$|\.jpg$/.test(relative)) {
        produced.push({ path: relative, content: readFileSync(full, 'utf8').slice(0, 8000) });
      }
    }
  };
  walk(workspace, '');
  return produced;
}

// --- process & concurrency helpers -------------------------------------------

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(lanes);
  return results;
}

function runCaptured(invocation, args, { cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn(invocation.command, [...invocation.prefixArgs, ...args], {
      cwd,
      env,
      shell: invocation.shell,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });

    const finish = (code, error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        status: code,
        error,
        stdout,
        stderr: timedOut ? `${stderr}\n[timeout after ${timeoutMs}ms]` : stderr,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.on('error', (error) => finish(null, error));
    child.on('close', (code) => finish(code));
  });
}

// --- grading -----------------------------------------------------------------

function mechanicalGrade(assertion, outputs) {
  const fileMatch = /^a file named ([^\s]+) exists\.?$/i.exec(assertion.trim());
  if (fileMatch) {
    const hit = outputs.find(output => output.path.endsWith(fileMatch[1]));
    return { passed: Boolean(hit), evidence: hit ? `found ${hit.path}` : `no file named ${fileMatch[1]} among ${outputs.length} produced files` };
  }
  const jsonMatch = /^([^\s]+) is valid JSON\.?$/i.exec(assertion.trim());
  if (jsonMatch) {
    const hit = outputs.find(output => output.path.endsWith(jsonMatch[1]));
    if (!hit) return { passed: false, evidence: `no file named ${jsonMatch[1]} was produced` };
    try {
      JSON.parse(hit.content);
      return { passed: true, evidence: `${hit.path} parsed as JSON` };
    } catch (error) {
      return { passed: false, evidence: `${hit.path} failed to parse: ${error.message}` };
    }
  }
  return null;
}

function textFromMessages(messages) {
  const texts = [];
  for (const message of messages ?? []) {
    for (const block of Array.isArray(message?.content) ? message.content : []) {
      if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text);
    }
  }
  return texts.join('\n');
}

function parseJsonLines(stdout) {
  const events = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // not an event line
    }
  }
  return events;
}

function extractFinalText(host, stdout) {
  if (host === 'pi') {
    const events = parseJsonLines(stdout);
    const assistantTexts = [];
    for (const event of events) {
      if (event.type === 'message_end' && event.message?.role === 'assistant') {
        const text = textFromMessages([event.message]);
        if (text.trim()) assistantTexts.push(text.trim());
      }
    }
    return assistantTexts.at(-1) ?? '';
  }

  let payload;
  try {
    payload = JSON.parse(stdout);
  } catch {
    const events = parseJsonLines(stdout);
    if (events.length > 0) return textFromMessages(events.filter(event => event.type === 'assistant').map(event => event.message));
    return stdout;
  }
  if (typeof payload.result === 'string') return payload.result;
  return textFromMessages(payload.messages);
}

function truncate(text, limit) {
  const value = String(text ?? '');
  return value.length <= limit ? value : `${value.slice(0, limit)}...[truncated]`;
}

function buildTranscript(host, stdout) {
  const lines = [];
  for (const event of parseJsonLines(stdout)) {
    if (host === 'pi') {
      if (event.type === 'tool_execution_start') {
        lines.push(`TOOL ${event.toolName} ${truncate(JSON.stringify(event.args ?? {}), 400)}`);
      } else if (event.type === 'tool_execution_end') {
        const content = Array.isArray(event.result?.content)
          ? event.result.content.map(part => part?.text ?? '').join(' ')
          : JSON.stringify(event.result ?? '');
        lines.push(`RESULT ${truncate(content, 1500)}`);
      } else if (event.type === 'message_end' && event.message?.role === 'assistant') {
        const text = textFromMessages([event.message]);
        if (text.trim()) lines.push(`TEXT ${truncate(text, 1500)}`);
      }
      continue;
    }

    if (event.type === 'assistant') {
      for (const block of Array.isArray(event.message?.content) ? event.message.content : []) {
        if (block?.type === 'tool_use') lines.push(`TOOL ${block.name} ${truncate(JSON.stringify(block.input ?? {}), 400)}`);
        else if (block?.type === 'text' && block.text) lines.push(`TEXT ${truncate(block.text, 1200)}`);
      }
    } else if (event.type === 'user') {
      for (const block of Array.isArray(event.message?.content) ? event.message.content : []) {
        if (block?.type !== 'tool_result') continue;
        const content = typeof block.content === 'string'
          ? block.content
          : (Array.isArray(block.content) ? block.content.map(part => part?.text ?? '').join(' ') : '');
        lines.push(`RESULT ${truncate(content, 1500)}`);
      }
    } else if (event.type === 'result' && typeof event.result === 'string') {
      lines.push(`FINAL_MESSAGE ${truncate(event.result, 4000)}`);
    }
  }
  const transcript = lines.join('\n');
  if (transcript.length <= 60000) return transcript;
  return `${transcript.slice(0, 30000)}\n...[middle trimmed]...\n${transcript.slice(-30000)}`;
}

function skillActivations(host, stdout) {
  const loaded = [];
  for (const event of parseJsonLines(stdout)) {
    if (host === 'pi') {
      if (event.type === 'tool_execution_start' && event.toolName === 'read') {
        const target = String(event.args?.path ?? '').replaceAll('\\', '/');
        const match = /\/([^/]+)\/SKILL\.md$/i.exec(target);
        if (match && !loaded.includes(match[1])) loaded.push(match[1]);
      }
      continue;
    }
    if (event.type !== 'assistant') continue;
    for (const block of Array.isArray(event.message?.content) ? event.message.content : []) {
      if (block?.type !== 'tool_use' || block?.name !== 'Skill') continue;
      const skill = block?.input?.skill;
      if (typeof skill === 'string' && !loaded.includes(skill)) loaded.push(skill);
    }
  }
  return loaded;
}

async function judgeGrade(options, invocation, assertion, item, finalMessage, transcript, outputs) {
  const prompt = [
    JUDGE_SYSTEM_PROMPT,
    '',
    `Assertion: ${assertion}`,
    `Expected outcome: ${item.expected_output}`,
    '',
    `Agent final message:\n${finalMessage.slice(0, 6000)}`,
    '',
    `Produced files:\n${outputs.map(output => `--- ${output.path} ---\n${output.content}`).join('\n').slice(0, 12000)}`,
    '',
    `Transcript:\n${transcript}`,
  ].join('\n');

  const result = await runCaptured(
    invocation,
    ADAPTERS[options.host].judgeArgs(prompt, options),
    { cwd: projectRoot, env: process.env, timeoutMs: options.timeoutMs },
  );
  if (result.error || result.status !== 0) {
    return { passed: false, evidence: `judge invocation failed: ${result.error?.message ?? `exit ${result.status}`}`, ungraded: true };
  }
  const text = extractFinalText(options.host, result.stdout ?? '');
  const jsonMatch = /\{[\s\S]*\}/.exec(text);
  if (!jsonMatch) {
    return { passed: false, evidence: `judge reply was not JSON: ${text.slice(0, 200)}`, ungraded: true };
  }
  try {
    const parsed = JSON.parse(jsonMatch[0]);
    return { passed: parsed.passed === true, evidence: String(parsed.evidence ?? '').slice(0, 400) };
  } catch (error) {
    return { passed: false, evidence: `judge JSON unparseable: ${error.message}`, ungraded: true };
  }
}

// --- run ---------------------------------------------------------------------

async function runSingleArm(options, invocation, item, withSkill) {
  const { workspace, stagedSkillPath } = buildWorkspace(options.skill, item, { withSkill });
  const startedAt = Date.now();
  try {
    const result = await runCaptured(
      invocation,
      ADAPTERS[options.host].agentArgs(item.prompt, options, { withSkill, stagedSkillPath }),
      { cwd: workspace, env: process.env, timeoutMs: options.timeoutMs },
    );
    const durationMs = Date.now() - startedAt;
    const outputs = collectOutputs(workspace);

    let assertionResults = [];
    if (result.error || result.status !== 0) {
      assertionResults = item.assertions.map(assertion => ({
        text: assertion,
        passed: false,
        evidence: `agent run failed (${result.error?.message ?? `exit ${result.status}`})`,
        ungraded: true,
      }));
    } else {
      const finalMessage = extractFinalText(options.host, result.stdout ?? '');
      const transcript = buildTranscript(options.host, result.stdout ?? '');
      assertionResults = await mapWithConcurrency(item.assertions, options.concurrency, async (assertion) => {
        const mechanical = mechanicalGrade(assertion, outputs);
        return {
          text: assertion,
          ...(mechanical ?? await judgeGrade(options, invocation, assertion, item, finalMessage, transcript, outputs)),
        };
      });
    }

    const passed = assertionResults.filter(entry => entry.passed).length;
    return {
      pass_rate: assertionResults.length === 0 ? 0 : passed / assertionResults.length,
      passed,
      total: assertionResults.length,
      duration_ms: durationMs,
      exit_code: result.status,
      skill_activations: skillActivations(options.host, result.stdout ?? ''),
      outputs: outputs.map(output => output.path),
      assertion_results: assertionResults,
      ...(options.keepWorkspace ? { workspace } : {}),
    };
  } finally {
    if (!options.keepWorkspace) {
      try {
        rmSync(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        // best-effort cleanup on Windows
      }
    }
  }
}

function mean(values) {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarizeArmRuns(runs) {
  if (runs.length === 1) return runs[0];
  const rates = runs.map(r => r.pass_rate);
  return {
    pass_rate: median(rates),
    pass_rate_mean: mean(rates),
    pass_rate_median: median(rates),
    runs_count: runs.length,
    skill_activations: runs.map(r => r.skill_activations),
    assertion_results: runs.flatMap(r => r.assertion_results),
    runs,
  };
}

const options = parseArgs(process.argv.slice(2));
const corpus = loadCorpus(options.skill);
const invocation = ADAPTERS[options.host].resolveInvocation();
const drivingModel = options.model ?? process.env.ANTHROPIC_MODEL ?? process.env.OMP_MODEL ?? process.env.PI_MODEL ?? null;

console.log(`skill: ${options.skill} | host: ${options.host} | model: ${drivingModel ?? '(default)'} | cases: ${corpus.evals.length} | runs: ${options.runs} | concurrency: ${options.concurrency}`);
console.log(`judge identity: ${judgeIdentity().slice(0, 16)}`);

if (options.dryRun) {
  for (const item of corpus.evals) {
    console.log(`  case ${item.id}: ${item.assertions.length} assertions, ${(item.files ?? []).length} fixture files${item.git_init ? ', git_init' : ''}`);
  }
  console.log('dry run: nothing was invoked.');
  process.exit(0);
}

// Schedule all (case x arm x run) tasks in parallel up to --concurrency.
const jobs = [];
for (const item of corpus.evals) {
  for (let round = 0; round < options.runs; round += 1) {
    jobs.push({ item, withSkill: true, round });
    jobs.push({ item, withSkill: false, round });
  }
}

const jobResults = await mapWithConcurrency(jobs, options.concurrency, async (job) => {
  const result = await runSingleArm(options, invocation, job.item, job.withSkill);
  const arm = job.withSkill ? 'with_skill' : 'without_skill';
  console.log(
    `  [${job.item.id} r${job.round + 1} ${arm}] pass=${result.passed}/${result.total} (${result.pass_rate.toFixed(2)}) loaded=${JSON.stringify(result.skill_activations)} (${(result.duration_ms / 1000).toFixed(1)}s)`,
  );
  return { ...job, result };
});

const cases = corpus.evals.map(item => {
  const withRuns = jobResults.filter(j => j.item.id === item.id && j.withSkill).map(j => j.result);
  const withoutRuns = jobResults.filter(j => j.item.id === item.id && !j.withSkill).map(j => j.result);
  const withSummary = summarizeArmRuns(withRuns);
  const withoutSummary = summarizeArmRuns(withoutRuns);
  const delta = withSummary.pass_rate - withoutSummary.pass_rate;
  console.log(
    `case ${item.id}: with_skill=${withSummary.pass_rate.toFixed(2)} without_skill=${withoutSummary.pass_rate.toFixed(2)} delta=${delta >= 0 ? '+' : ''}${delta.toFixed(2)}`,
  );
  return {
    id: item.id,
    prompt: item.prompt,
    expected_output: item.expected_output,
    with_skill: withSummary,
    without_skill: withoutSummary,
    delta,
  };
});

const withSkillMean = mean(cases.map(item => item.with_skill.pass_rate));
const withoutSkillMean = mean(cases.map(item => item.without_skill.pass_rate));
const ungraded = jobResults.flatMap(j => j.result.assertion_results).filter(entry => entry.ungraded).length;

const report = {
  skill: options.skill,
  host: options.host,
  agent_permissions: options.host === 'pi' ? 'isolated-non-interactive' : 'bypassPermissions',
  provider: options.provider ?? process.env.PI_PROVIDER ?? null,
  driving_model: drivingModel,
  judge_model: options.judgeModel ?? drivingModel,
  thinking: options.thinking,
  runs_per_arm: options.runs,
  concurrency: options.concurrency,
  judge_identity_sha256: judgeIdentity(),
  with_skill: { pass_rate_mean: withSkillMean },
  without_skill: { pass_rate_mean: withoutSkillMean },
  delta: { pass_rate: withSkillMean === null || withoutSkillMean === null ? null : withSkillMean - withoutSkillMean },
  ungraded_assertions: ungraded,
  cases,
};

console.log(`\nwith_skill pass_rate mean: ${withSkillMean.toFixed(3)}`);
console.log(`without_skill pass_rate mean: ${withoutSkillMean.toFixed(3)}`);
console.log(`delta: ${report.delta.pass_rate >= 0 ? '+' : ''}${report.delta.pass_rate.toFixed(3)}`);
if (ungraded > 0) console.log(`ungraded assertions (judge or run failure, counted as failures): ${ungraded}`);

if (options.out) {
  writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`report written to ${options.out}`);
} else {
  console.log('no --out given; report not persisted.');
}
