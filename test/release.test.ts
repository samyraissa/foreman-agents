import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (f: string): string => readFileSync(join(ROOT, f), 'utf8');
const { version } = JSON.parse(read('package.json')) as { version: string };

test('package-lock.json and plugin.json carry the version of package.json', () => {
  const lock = JSON.parse(read('package-lock.json')) as { version: string; packages: Record<string, { version: string }> };
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  assert.equal((JSON.parse(read('.claude-plugin/plugin.json')) as { version: string }).version, version);
});

test('CHANGELOG.md has notes for the version, which release.yml publishes', () => {
  const section = read('CHANGELOG.md').split(/^## /m).find(s => s.startsWith(`${version} - `));
  assert.ok(section, `no "## ${version} - <date>" section`);
  assert.ok(section.split('\n').slice(1).join('').trim(), `the ${version} section is empty`);
});
