import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { antigravityResult, prepareAntigravity } from '../src/team/antigravity.ts';

test('agy gets a private MCP discovery root, scoped permissions, and an explicit conversation ID', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'fv-agy-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const settings = join(cwd, 'settings.json');
  const permissions = { allow: ['mcp(other/safe)'], ask: ['command(git)'], deny: ['write_file(.git/)'] };
  writeFileSync(settings, JSON.stringify({ permissions }));
  const launch = prepareAntigravity({
    member: 'antigravity', cwd, session: 'conversation-1', prompt: 'Follow up',
    url: 'http://127.0.0.1:4818/mcp', token: 'temporary-bearer', signal: t.signal,
  }, ['--model', 'example-model'], settings);
  t.after(launch.dispose);
  assert.equal(launch.args[launch.args.indexOf('--conversation') + 1], 'conversation-1');
  assert.equal(launch.args[launch.args.indexOf('--input-format') + 1], 'stream-json');
  assert.equal(launch.args[launch.args.indexOf('--output-format') + 1], 'stream-json');
  assert.equal(launch.args[launch.args.indexOf('--model') + 1], 'example-model');
  assert.ok(!launch.args.join(' ').includes('temporary-bearer'));
  const extra = launch.args[launch.args.indexOf('--add-dir') + 1];
  assert.notEqual(extra, cwd);
  const { mcpServers } = JSON.parse(readFileSync(join(extra, '.agents', 'mcp_config.json'), 'utf8'));
  const [name] = Object.keys(mcpServers);
  assert.match(name, /^foreman_team_/);
  assert.deepEqual(mcpServers[name], {
    serverUrl: 'http://127.0.0.1:4818/mcp', headers: { Authorization: 'Bearer temporary-bearer' },
  });
  assert.deepEqual(JSON.parse(readFileSync(launch.args[launch.args.indexOf('--settings') + 1], 'utf8')).permissions, {
    ...permissions, allow: [...permissions.allow, `mcp(${name}/*)`],
  });
  const input = JSON.parse(launch.input);
  assert.equal(input.event, 'user');
  assert.match(input.message.content, new RegExp(name));
  assert.match(input.message.content, /Follow up/);
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), { permissions });
  assert.equal(existsSync(join(cwd, '.agents')), false);
  launch.dispose();
  assert.equal(existsSync(extra), false);
});

test('agy stream result reads the final response, preserves its conversation, and detects non-success', () => {
  assert.equal(antigravityResult({ event: 'assistant', message: { content: 'partial' } }), undefined);
  assert.deepEqual(antigravityResult({
    event: 'result', result: { conversation_id: 'conversation-1', status: 'SUCCESS', response: 'Verified' },
  }), { session: 'conversation-1', text: 'Verified' });
  assert.deepEqual(antigravityResult({
    event: 'result', result: { conversation_id: 'conversation-1', status: 'ERROR', error: 'Model unavailable' },
  }), { error: 'Model unavailable' });
  assert.deepEqual(antigravityResult({ event: 'result', result: { status: 'SUCCESS' } }), {
    error: 'Antigravity did not return a conversation ID',
  });
  assert.deepEqual(antigravityResult({ event: 'result', result: null }), {
    error: 'Invalid Antigravity result event',
  });
  assert.deepEqual(antigravityResult({ event: 'result', result: { status: 'ERROR', error: '' } }), {
    error: 'Antigravity ended with status ERROR',
  });
  assert.deepEqual(antigravityResult({
    event: 'result', result: { status: 'SUCCESS', conversation_id: 'conversation-2' },
  }), { session: 'conversation-2', text: '' });
});

test('agy can start a new conversation without a user settings file', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'fv-agy-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const settingsPath = join(cwd, 'settings.json');
  const turn = {
    member: 'antigravity', cwd, session: undefined, prompt: 'Start here',
    url: 'http://127.0.0.1:4818/mcp', token: 'temporary-bearer', signal: t.signal,
  } as const;
  const launch = prepareAntigravity(turn, [], settingsPath);
  t.after(launch.dispose);
  assert.ok(!launch.args.includes('--conversation'));
  const { permissions } = JSON.parse(readFileSync(launch.args[launch.args.indexOf('--settings') + 1], 'utf8'));
  assert.equal(permissions.allow.length, 1);
  assert.match(permissions.allow[0], /^mcp\(foreman_team_[a-f0-9]+\/\*\)$/);
  writeFileSync(settingsPath, 'malformed JSON');
  assert.throws(() => prepareAntigravity(turn, [], settingsPath), /Could not read Antigravity CLI permissions/);
});
