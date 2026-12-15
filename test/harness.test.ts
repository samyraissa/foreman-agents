import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Harness } from '../shared/team.ts';
import { claudeArgs, codexArgs, collect, createHarnessRunner, noteLine, settleTurn } from '../src/team/harness.ts';

const clean = (text: string) => text.replaceAll('secret-token', '[redacted]').trim();

function turn(member: Harness, events: unknown[], exit: number | null = 0, stderr = '') {
  const output = { text: '' };
  for (const event of events) noteLine(member, output, JSON.stringify(event));
  for (const line of ['not json', 'null', '42']) noteLine(member, output, line);
  return () => settleTurn(output, exit, stderr, clean);
}

test('a Claude Code turn returns its session, answer, model and cache-aware usage', () => {
  const result = turn('claude', [
    { type: 'system', subtype: 'init', session_id: 'sess-1' },
    {
      type: 'result', subtype: 'success', is_error: false, result: 'Done', session_id: 'sess-1', total_cost_usd: 0.02,
      usage: { input_tokens: 10, cache_read_input_tokens: 80, cache_creation_input_tokens: 10, output_tokens: 5, cache_creation: { ephemeral_1h_input_tokens: 10 } },
      modelUsage: { 'claude-sonnet-x': {} },
    },
  ])();
  assert.deepEqual(result, {
    session: 'sess-1', output: 'Done', model: 'claude-sonnet-x',
    usage: { input: 100, cached: 80, cacheWrite: 10, output: 5, costUsd: 0.02, ttlMs: 3_600_000 },
  });
});

test('a Claude Code error result fails the turn with its text, redacting the token', () => {
  assert.throws(turn('claude', [{ type: 'result', is_error: true, result: 'Bad secret-token', session_id: 's' }]), /^Error: Bad \[redacted\]$/);
  assert.throws(turn('claude', [{ type: 'result', is_error: true, subtype: 'error_max_turns', session_id: 's' }]), /error_max_turns/);
});

test('a Codex turn keeps the last agent message and sums usage across turn events', () => {
  const usage = { input_tokens: 100, cached_input_tokens: 60, cache_write_input_tokens: 0, output_tokens: 7 };
  const result = turn('codex', [
    { type: 'thread.started', thread_id: 'th-1' },
    { type: 'item.completed', item: { type: 'agent_message', text: 'First' } },
    { type: 'item.completed', item: { type: 'reasoning', text: 'ignored' } },
    { type: 'item.completed', item: null },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Final' } },
    { type: 'item.updated', item: { type: 'agent_message', text: 'Streaming draft' } },
    { type: 'turn.completed', usage },
    { type: 'turn.completed', usage },
  ])();
  assert.deepEqual(result, { session: 'th-1', output: 'Final', usage: { input: 200, cached: 120, cacheWrite: 0, output: 14 } });
});

test('a Codex failure reports the turn error, then the last error event', () => {
  assert.throws(turn('codex', [{ type: 'thread.started', thread_id: 't' }, { type: 'turn.failed', error: { message: 'Quota exceeded' } }]), /Quota exceeded/);
  assert.throws(turn('codex', [{ type: 'thread.started', thread_id: 't' }, { type: 'error', message: 'Stream lost' }, { type: 'turn.failed', error: {} }]), /Stream lost/);
  const partial = { type: 'item.completed', item: { type: 'agent_message', text: 'Half done' } };
  assert.throws(turn('codex', [{ type: 'thread.started', thread_id: 't' }, partial, { type: 'turn.failed', error: { message: 'Cut off' } }]), /Cut off/);
  // A turn may end without an answer; one without usage reports none, and a one-character answer is still an answer.
  assert.deepEqual(turn('codex', [{ type: 'thread.started', thread_id: 't' }])(), { session: 't', output: '' });
  assert.deepEqual(turn('codex', [{ type: 'thread.started', thread_id: 't' }, { ...partial, item: { type: 'agent_message', text: 'K' } }])(), { session: 't', output: 'K' });
});

test('an OpenCode turn joins its text parts and sums step usage and cost', () => {
  const step = { type: 'step_finish', part: { tokens: { input: 5, output: 3, cache: { read: 90, write: 5 } }, cost: 0.001 } };
  const result = turn('opencode', [
    { type: 'text', sessionID: 'oc-1', part: { text: 'Part one' } },
    { type: 'text', sessionID: 'oc-1', part: { text: 'Part two' } },
    step, step,
  ])();
  assert.deepEqual(result, { session: 'oc-1', output: 'Part one\nPart two', usage: { input: 200, cached: 180, cacheWrite: 10, output: 6, costUsd: 0.002 } });
  assert.throws(turn('opencode', [{ type: 'error', sessionID: 'oc', error: { name: 'APIError', data: { message: 'Token refresh failed: 401' } } }]), /Token refresh failed/);
  assert.throws(turn('opencode', [{ type: 'error', sessionID: 'oc', error: {} }]), /OpenCode reported an error/);
  assert.throws(turn('opencode', [{ type: 'text', sessionID: 'oc', part: { text: 'Partial' } }, { type: 'error', error: { name: 'Aborted' } }]), /Aborted/);
  assert.equal(turn('opencode', [{ type: 'step_start', sessionID: '' }, { type: 'text', sessionID: 'oc-2', part: { text: 'Hi' } }])().session, 'oc-2');
});

test('a turn without a session or with a bad exit fails with stderr or the exit code', () => {
  assert.throws(turn('codex', [{ type: 'item.completed', item: { type: 'agent_message', text: 'Hi' } }]), /exited with code 0 without a session/);
  assert.throws(turn('codex', [{ type: 'thread.started', thread_id: 't' }], 1, 'crashed'), /^Error: crashed$/);
  assert.throws(turn('codex', [{ type: 'thread.started', thread_id: 't' }, { type: 'error', message: 'Only error' }]), /Only error/);
});

const base = { cwd: '.', prompt: 'p', token: 'secret-token', url: 'http://127.0.0.1:1/mcp', signal: new AbortController().signal, session: undefined as string | undefined };

test('each harness gets the routed model arguments, its MCP connection and its resume session', () => {
  const codex = codexArgs({ ...base, member: 'codex', session: 'th-1' }, ['-c', 'model_reasoning_effort="low"']);
  assert.deepEqual(codex.slice(0, 9), ['-a', 'never', '-s', 'workspace-write', 'exec', 'resume', '--json', '--skip-git-repo-check', '-c']);
  assert.ok(codex.includes('model_reasoning_effort="low"'));
  assert.deepEqual(codex.slice(-2), ['th-1', '-']);
  assert.equal(codexArgs({ ...base, member: 'codex' }, []).includes('resume'), false);
  const claude = claudeArgs({ ...base, member: 'claude', session: 's-1' }, ['--model', 'opus']);
  assert.deepEqual(claude.slice(0, 9), ['--print', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--model', 'opus', '--mcp-config']);
  assert.deepEqual(claude.slice(-4), ['--allowedTools', 'mcp__foreman_team__*', '--resume', 's-1']);
  assert.doesNotMatch(claude.join(' '), /secret-token/);
});

function child(script: string) {
  return spawn(process.execPath, ['-e', script], { stdio: ['pipe', 'pipe', 'pipe'] });
}

test('a harness process is read line by line into the turn result, and its failures name the cause', async () => {
  const live = () => new AbortController().signal;
  const codex = { ...base, member: 'codex' as const };
  const events = [{ type: 'thread.started', thread_id: 't-9' }, { type: 'item.completed', item: { type: 'agent_message', text: 'Done secret-token' } }];
  const ok = await collect(child(`process.stdin.resume().on('end', () => console.log(${JSON.stringify(events.map(e => JSON.stringify(e)).join('\n'))}))`), codex, 'prompt', live(), live());
  assert.deepEqual(ok, { session: 't-9', output: 'Done [redacted]' });
  // A resumed turn keeps its session when the harness does not announce a new one.
  const resumed = await collect(child(''), { ...codex, session: 'th-old' }, '', live(), live());
  assert.deepEqual(resumed, { session: 'th-old', output: '' });
  await assert.rejects(collect(child("console.error('boom secret-token'); process.exit(2)"), codex, '', live(), live()), /^Error: boom \[redacted\]$/);
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(collect(child(''), codex, '', cancelled.signal, live()), /Team run cancelled/);
  const late = new AbortController(); late.abort();
  await assert.rejects(collect(child(''), codex, '', late.signal, late.signal), /timed out after 15 minutes/);
});

test('an Antigravity turn returns its conversation, answer and whole-turn usage, and fails on a non-success result', () => {
  const usage = { input_tokens: 900, output_tokens: 30, thinking_tokens: 10, cache_read_tokens: 600 };
  const result = turn('antigravity', [
    { event: 'step_update', step_update: { usage } },
    { event: 'result', result: { status: 'SUCCESS', conversation_id: 'c1', response: 'Done', usage } },
  ])();
  assert.deepEqual(result, { session: 'c1', output: 'Done', usage: { input: 1500, cached: 600, cacheWrite: 0, output: 30 } });
  assert.throws(turn('antigravity', [{ event: 'result', result: { status: 'ERROR', error: 'Quota secret-token' } }]), /Quota \[redacted\]/);
});

// Node under the agent's name runs the project's file called `run`, the first argument Foreman gives OpenCode.
test('the runner starts the agent found on PATH in the project, with its prompt, MCP connection and own configuration', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'fa-runner-'));
  const env = { PATH: process.env.PATH, OPENCODE_CONFIG_CONTENT: process.env.OPENCODE_CONFIG_CONTENT };
  t.after(() => {
    for (const [key, value] of Object.entries(env)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  if (process.platform === 'win32') copyFileSync(process.execPath, join(dir, 'opencode.exe'));
  else symlinkSync(process.execPath, join(dir, 'opencode'));
  writeFileSync(join(dir, 'run'), `
    const seen = { args: process.argv.slice(2), prompt: require('node:fs').readFileSync(0, 'utf8'), managed: process.env.FA_TEAM_MANAGED, config: JSON.parse(process.env.OPENCODE_CONFIG_CONTENT) };
    console.log(JSON.stringify({ type: 'text', sessionID: 'ses_1', part: { text: JSON.stringify(seen) } }));
  `);
  process.env.PATH = dir;
  process.env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ theme: 'mine', mcp: { other: { type: 'local' } } });
  const run = createHarnessRunner(['opencode']);
  const request = { member: 'opencode', cwd: dir, session: 'ses_0', prompt: 'do it', url: 'http://127.0.0.1:1/mcp', token: 'secret-token', model: ['--model', 'a/b'] } as const;
  const { session, output } = await run({ ...request, model: [...request.model], signal: new AbortController().signal });
  assert.equal(session, 'ses_0');
  const { config, ...seen } = JSON.parse(output);
  assert.deepEqual(seen, { args: ['--format', 'json', '--dir', dir, '--model', 'a/b', '--session', 'ses_0'], prompt: 'do it', managed: '1' });
  assert.equal(config.theme, 'mine');
  assert.deepEqual(config.mcp.other, { type: 'local' });
  assert.deepEqual(config.mcp.foreman_team, {
    type: 'remote', url: request.url, oauth: false, headers: { Authorization: 'Bearer [redacted]' }, enabled: true,
  });
  await assert.rejects(run({ ...request, model: [], signal: AbortSignal.abort() }), /Team run cancelled/);
  assert.throws(() => createHarnessRunner(['opencode', 'hermes']), /- hermes: /);
});

test('an OpenCode that does not run here stops the team at its start, since its version decides the MCP format', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fa-runner-')), path = process.env.PATH;
  t.after(() => { process.env.PATH = path; rmSync(dir, { recursive: true, force: true }); });
  writeFileSync(join(dir, process.platform === 'win32' ? 'opencode.exe' : 'opencode'), '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  process.env.PATH = dir;
  assert.throws(() => createHarnessRunner(['opencode']), /^Error: opencode does not run: ./);
});
