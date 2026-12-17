import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const promptsRoot = path.join(projectRoot, 'prompts');

function parsePromptTemplate(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(content);
  assert.ok(match, 'prompt template must contain YAML frontmatter');

  const metadata = {};
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
    metadata[key] = value;
  }

  return { metadata, body: match[2].trim() };
}

test('package.json exposes ./prompts and agrees with plugin manifest description', async () => {
  const pkg = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8'));
  const plugin = JSON.parse(await readFile(path.join(projectRoot, '.claude-plugin', 'plugin.json'), 'utf8'));

  assert.equal(pkg.description, plugin.description, 'package.json description must stay in sync with plugin.json');
  assert.ok(Array.isArray(pkg.pi?.prompts) && pkg.pi.prompts.includes('./prompts'), 'package.json must expose ./prompts for pi');
});

test('every prompt template under prompts/ is a valid, concise slash command', async () => {
  const entries = (await readdir(promptsRoot, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => entry.name)
    .sort();

  assert.ok(entries.length >= 4, `expected at least 4 prompt templates, got ${entries.length}`);

  for (const filename of entries) {
    assert.notEqual(filename, 'SKILL.md', 'prompts/ holds slash-command templates, not skills');
    assert.match(filename, /^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/, `${filename}: command filename must be kebab-case`);

    const content = await readFile(path.join(promptsRoot, filename), 'utf8');
    const { metadata, body } = parsePromptTemplate(content);

    assert.ok(metadata.description && metadata.description.length >= 15, `${filename}: needs a meaningful description`);
    assert.ok(metadata.description.length <= 160, `${filename}: description should stay concise for command completion`);
    assert.ok(body.length >= 80, `${filename}: prompt body is unexpectedly thin`);
    assert.ok(content.split(/\r?\n/).length <= 40, `${filename}: keep prompt templates short and focused`);
    assert.match(body, /\$ARGUMENTS\b/, `${filename}: use portable $ARGUMENTS placeholder across Pi, Claude Code, and Codex`);
    assert.doesNotMatch(body, /\$\{@/, `${filename}: avoid Pi-only \${@...} expansion so files stay byte-identical across hosts`);
  }
});
