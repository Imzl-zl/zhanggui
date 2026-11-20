import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skillsRoot = path.join(projectRoot, 'skills');

const engineeringSkills = [
  'zhanggui-systematic-debugging',
  'zhanggui-test-driven-development',
  'zhanggui-using-git-worktrees',
  'zhanggui-finishing-a-development-branch',
];

const standaloneSkills = ['setup-collaboration-files', 'decision-notes'];

function parseFrontmatter(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(content);
  assert.ok(match, 'SKILL.md must contain YAML frontmatter');

  const metadata = {};
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
    metadata[key] = value;
  }

  return { metadata, body: match[2] };
}

// A self-contained skill carries exactly one invocation contract. The retired
// root/leaf split left an orchestrator envelope (SkillRequest/SkillResult,
// Zhanggui Embedded) that made leaves depend on a loader that no longer exists;
// this gate keeps every catalog skill flat and free of orchestrator vocabulary.
const ORCHESTRATOR_VOCABULARY =
  /Zhanggui Embedded|SkillRequest|SkillResult|WorkflowState|return_point|SkillRequest\.request_id|question_request|next_skill_request/;

function assertSelfContainedContract(body) {
  assert.doesNotMatch(
    body,
    ORCHESTRATOR_VOCABULARY,
    'skill body must not carry orchestrator envelopes or Zhanggui Embedded mode',
  );
  assert.doesNotMatch(
    body,
    /## Invocation Modes/,
    'flat skills have no mode split to declare',
  );
  assert.match(
    body,
    /```(?:text|yaml)/,
    'skill needs a fenced completion contract',
  );
  assert.match(body, /Outcome:/, 'completion contract needs an Outcome field');
}

async function discoverSkillNames() {
  const entries = await readdir(skillsRoot, { withFileTypes: true });
  const names = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      await access(path.join(skillsRoot, entry.name, 'SKILL.md'));
      names.push(entry.name);
    } catch {
      // Supporting directories without SKILL.md are not discoverable skills.
    }
  }

  return names.sort();
}

async function listMarkdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listMarkdownFiles(entryPath));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(entryPath);
    }
  }

  return files;
}

test('all relative skill navigation paths resolve', async () => {
  const markdownFiles = await listMarkdownFiles(skillsRoot);
  const navigationPath = /`((?:\.\.?\/)+[^`\r\n]*?(?:SKILL|STAGE)\.md)`/g;

  for (const sourcePath of markdownFiles) {
    const content = await readFile(sourcePath, 'utf8');
    for (const match of content.matchAll(navigationPath)) {
      if (match[1].includes('...') || match[1].includes('<')) continue;
      const targetPath = path.resolve(path.dirname(sourcePath), match[1]);
      const relation = `${path.relative(projectRoot, sourcePath)} -> ${match[1]}`;
      await assert.doesNotReject(access(targetPath), relation);
    }
  }
});

function assertPluginManifestFlat(manifest) {
  assert.equal(manifest.skills, './skills/');
  assert.equal(manifest.version, '0.12.0');
  assert.equal(
    manifest.description,
    'Six strict, self-contained Agent Skills: four zhanggui-* engineering skills and the standalone setup-collaboration-files and decision-notes collaboration pair.',
  );
  assert.match(manifest.interface.shortDescription, /self-contained/i);
  assert.match(manifest.interface.shortDescription, /four engineering skills/i);
  assert.match(manifest.interface.longDescription, /Six strict/i);
  assert.match(manifest.interface.longDescription, /flat catalog/i);
  assert.match(manifest.interface.longDescription, /zhanggui-\*/i);
  assert.match(manifest.interface.longDescription, /setup-collaboration-files/i);
  assert.match(manifest.interface.longDescription, /decision-notes/i);
  assert.doesNotMatch(manifest.interface.longDescription, /orchestrat|Embedded|root|hybrid/i);
  assert.ok(manifest.interface.defaultPrompt.some(line => /narrow|engineering task|zhanggui-\*/i.test(line)));
}

test('marketplace manifest agrees with the packaged plugin manifest', async () => {
  const pkg = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
  const plugin = JSON.parse(await readFile(path.join(projectRoot, '.claude-plugin', 'plugin.json'), 'utf8'));
  const marketplace = JSON.parse(
    await readFile(path.join(projectRoot, '.claude-plugin', 'marketplace.json'), 'utf8'),
  );

  const entry = marketplace.plugins.find((item) => item.name === 'zhanggui');
  assert.ok(entry, 'marketplace must list the zhanggui plugin');
  assert.equal(entry.source, './');

  // Drift between the two manifests is how the marketplace kept advertising eleven
  // skills at 0.9.0 after the collection became eight at 0.10.0. Pin them together.
  assert.equal(entry.version, pkg.version);
  assert.equal(entry.version, plugin.version);
  assert.equal(entry.description, plugin.description);
  assert.doesNotMatch(
    entry.description,
    /Eleven|requesting-code-review|receiving-code-review|verification-before-completion/,
  );
});

test('plugin manifest pins the flat self-contained packaging contract', async () => {
  const manifest = JSON.parse(
    await readFile(path.join(projectRoot, '.codex-plugin', 'plugin.json'), 'utf8'),
  );

  // Mutation probe: orchestrator-era packaging wording must fail the strict check.
  const mutated = structuredClone(manifest);
  mutated.version = '0.11.0';
  mutated.description = 'Zhanggui workflow plugin';
  mutated.interface.shortDescription = 'One selective-hybrid root, four dual-mode leaves';
  mutated.interface.longDescription = 'Legacy packaging description with a hybrid orchestrator.';
  mutated.interface.defaultPrompt = ['Type /zhanggui for the full workflow.'];
  assert.throws(
    () => assertPluginManifestFlat(mutated),
    /Expected values to be strictly equal|AssertionError/,
  );

  assertPluginManifestFlat(manifest);
});

for (const skillName of engineeringSkills) {
  test(`${skillName} is a discoverable self-contained skill`, async () => {
    const skillPath = path.join(skillsRoot, skillName, 'SKILL.md');
    const content = await readFile(skillPath, 'utf8');
    const { metadata, body } = parseFrontmatter(content);

    assert.equal(metadata.name, skillName);
    assertDiscoveryDescription(metadata.name, metadata.description ?? '');
    assert.equal(metadata['disable-model-invocation'], undefined);
    assertSelfContainedContract(body);
  });
}

// Discovery only ever sees name + description, and the open spec asks for both
// halves: "Should describe both what the skill does and when to use it". The
// spec's own good examples lead with the capability and end with the trigger
// clause. A description that opens with "Use when" spends its whole budget on
// conditions and never says what the agent gets; one that arbitrates against a
// sibling tells the host "don't pick me" on its own label; one that carries
// behavior instructions or a step list duplicates rules that belong in the body,
// where they are actually executed. The house cap sits well under the
// 1024-character spec ceiling because every skill's metadata is injected at
// startup and competes with the conversation.
const DESCRIPTION_HOUSE_LIMIT = 600;
const MIN_CAPABILITY_CHARS = 30;

function assertDiscoveryDescription(name, description) {
  assert.ok(
    description.length <= DESCRIPTION_HOUSE_LIMIT,
    `${name}: description must stay within ${DESCRIPTION_HOUSE_LIMIT} characters, got ${description.length}`,
  );
  assert.doesNotMatch(
    description,
    /^Use when\b/,
    `${name}: description must lead with what the skill does, not with the trigger clause`,
  );
  assert.match(description, /^[A-Z]/, `${name}: description must open with a capability sentence`);
  const [capability = '', trigger = ''] = description.split(/\bUse when\b/);
  assert.ok(
    capability.trim().length >= MIN_CAPABILITY_CHARS,
    `${name}: description needs a capability clause of at least ${MIN_CAPABILITY_CHARS} characters before its "Use when" clause`,
  );
  assert.ok(
    trigger.trim().length >= 10,
    `${name}: description needs an actual trigger clause after "Use when"`,
  );
  assert.doesNotMatch(description, /\bdo not use\b/i, `${name}: description must not carry negative selection clauses`);
  assert.doesNotMatch(description, /\bdefer to\b/i, `${name}: description must not defer selection to another skill`);
  assert.doesNotMatch(description, /begin with|已自动进入/, `${name}: description must not carry behavior instructions`);
  assert.doesNotMatch(
    description,
    /\bStep \d|\b\d+\.\s+\S/,
    `${name}: description must not summarize the workflow as steps`,
  );
  // A plain YAML scalar cannot carry ": " (mapping indicator) or " #" (comment
  // indicator). The line-based frontmatter parser used above happily reads such
  // a line, so only the official validator rejects the file outright - catching
  // it here keeps the failure one step closer to the edit that caused it.
  assert.doesNotMatch(
    description,
    /: | #/,
    `${name}: description must stay a plain YAML scalar - no ": " or " #"`,
  );
}

test('every catalog description states what the skill does and when to use it', async () => {
  const names = await discoverSkillNames();
  assert.equal(names.length, 6);

  for (const name of names) {
    const content = await readFile(path.join(skillsRoot, name, 'SKILL.md'), 'utf8');
    const { metadata } = parseFrontmatter(content);
    assertDiscoveryDescription(name, metadata.description ?? '');
  }
});

test('discovery-description gate rejects trigger-only, arbitrating and overlong text', () => {
  const capability = 'Traces a failing test to its root cause. ';
  assert.throws(() => assertDiscoveryDescription('probe', 'Use when a test fails'));
  assert.throws(() => assertDiscoveryDescription('probe', 'Handles bug reports as needed'));
  assert.throws(() => assertDiscoveryDescription('probe', 'Short. Use when a test fails'));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when a test fails; do not use for builds`));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when a test fails; defer to the zhanggui root otherwise`));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when a test fails. When selected implicitly, begin with the notice.`));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when ${'trigger '.repeat(80)}`));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when a test fails. Step 1 read the log.`));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when a test fails, see: the log`));
  assert.throws(() => assertDiscoveryDescription('probe', `${capability}Use when a test fails # not a comment`));
  assertDiscoveryDescription('probe', `${capability}Use when a test failure needs its root cause found`);
});

test('self-contained contract rejects orchestrator vocabulary', () => {
  const orchestrated = [
    '### Zhanggui Embedded',
    '```text',
    'SkillResult:',
    '  mode: zhanggui-embedded',
    '```',
  ].join('\n');

  assert.throws(() => assertSelfContainedContract(orchestrated));
  assert.throws(() => assertSelfContainedContract(''));
});

test('worktree leaf never commits setup automatically', async () => {
  const skillPath = path.join(skillsRoot, 'zhanggui-using-git-worktrees', 'SKILL.md');
  const content = await readFile(skillPath, 'utf8');
  const { body } = parseFrontmatter(content);

  assert.doesNotMatch(body, /commit the isolated setup change/i);
  assert.match(body, /without explicit user (?:consent|authorization)/i);

  const completion = body.slice(body.indexOf('## Completion Contract'));
  assert.match(completion, /^SetupChange:/m);
});

test('catalog exposes only the four engineering skills and the standalone pair', async () => {
  const actual = await discoverSkillNames();
  const expected = [...engineeringSkills, ...standaloneSkills].sort();
  assert.deepEqual(actual, expected);
});

test('standalone skills are strict and own no Zhanggui state', async () => {
  for (const skillName of standaloneSkills) {
    const content = await readFile(path.join(skillsRoot, skillName, 'SKILL.md'), 'utf8');
    const { metadata, body } = parseFrontmatter(content);

    assert.equal(metadata.name, skillName);
    assert.ok((metadata.description ?? '').length > 0, `${skillName} needs a description`);

    // No catalog skill carries orchestrator state; the vocabulary gate above
    // covers the engineering skills, this keeps the standalone pair honest too.
    assert.doesNotMatch(body, ORCHESTRATOR_VOCABULARY);
  }
});
