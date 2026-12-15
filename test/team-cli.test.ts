import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Config } from '../src/config.ts';
import { memberLine, printResult, reportRun, routerFrom, runCommand, teamCommand, teamOptions } from '../src/team/cli.ts';

const first = { initial: true, coordinator: false, planPublished: false, ownsOpenTask: false, requests: [], warRoom: false, concerns: false };
const deep = { ...first, initial: false, requests: ['brainstorm' as const] };

test('routing flags fix a model, set per-tier models or turn routing off', () => {
  const router = routerFrom(['--claude-model', 'opus', '--codex-models', 'deep=gpt-big', '--opencode-model', 'ignored'], ['claude', 'codex']);
  assert.deepEqual(router.pick('claude', first).args, ['--model', 'opus']);
  assert.deepEqual(router.pick('codex', deep).args, ['--model', 'gpt-big', '-c', 'model_reasoning_effort="high"']);
  assert.deepEqual(routerFrom([], ['claude', 'codex']).pick('claude', first).args, ['--model', 'sonnet']);
  assert.deepEqual(routerFrom(['--route', 'off'], ['claude', 'codex']).pick('claude', first).args, []);
  assert.throws(() => routerFrom(['--route', 'maybe'], ['claude', 'codex']), /--route must be on or off/);
  assert.throws(() => routerFrom(['--route', ''], ['claude', 'codex']), /--route must be on or off/);
  assert.throws(() => routerFrom(['--claude-models', 'huge=x'], ['claude', 'codex']), /light=MODEL/);
});

test('team options validate the goal, lead, agents and turn budget', () => {
  const run = teamOptions(['--goal', '  Fix the parser  ', '--lead', 'codex', '--max-turns', '3'], false);
  assert.equal(run.goal, 'Fix the parser');
  assert.equal(run.lead, 'codex');
  assert.deepEqual(run.members, ['codex', 'opencode', 'claude']);
  assert.equal(run.maxTurns, 3);
  assert.deepEqual(teamOptions(['--goal', 'x'], false).members, ['codex', 'opencode']);
  const mcp = teamOptions([], true);
  assert.equal(mcp.lead, 'claude');
  assert.match(mcp.goal, /current project/);
  assert.throws(() => teamOptions([], false), /--goal needs 1 to 4000 characters/);
  assert.throws(() => teamOptions(['--goal', '--other'], false), /--goal/);
  assert.throws(() => teamOptions(['--goal', 'a'.repeat(4001)], false), /--goal/);
  assert.throws(() => teamOptions(['--goal', 'x', '--lead', 'antigravity', '--agents', 'codex,claude'], false), /--lead must be listed/);
  assert.throws(() => teamOptions(['--goal', 'x', '--max-turns', '13'], false), /max-turns/);
  assert.throws(() => teamOptions(['--goal', 'x', '--max-turns', '0'], false), /max-turns/);
  assert.deepEqual([1, 12].map(n => teamOptions(['--goal', 'x', '--max-turns', String(n)], false).maxTurns), [1, 12]);
  assert.equal(teamOptions(['--goal', 'a'.repeat(4000)], false).goal.length, 4000);
  assert.throws(() => teamOptions(['--goal', '   '], true), /--goal/);
  assert.throws(() => teamOptions(['--goal', 'x', '--agents', ''], false), /--agents/);
  assert.throws(() => teamOptions(['--goal', 'x', '--agents', 'codex'], false), /at least two/);
  assert.throws(() => teamOptions(['--goal', 'x', '--agents', 'codex,bogus'], false), /at least two/);
});

test('the run summary shows each member route and usage, the team total and cache reuse', t => {
  const logs: string[] = [], errors: string[] = [];
  t.mock.method(console, 'log', (text: string) => logs.push(text));
  t.mock.method(console, 'error', (text: string) => errors.push(text));
  const usage = { input: 1000, cached: 750, cacheWrite: 0, output: 10, costUsd: 0.5 };
  const claude = { id: 'claude' as const, status: 'done' as const, output: 'Done\u0007', turns: 2, usage, route: { tier: 'deep' as const, reason: 'plan' as const, model: 'claude-opus-x' } };
  const codex = { id: 'codex' as const, status: 'failed' as const, output: 'Crashed', turns: 1 };
  assert.equal(memberLine(claude), 'claude · done · 2 turn(s) · deep claude-opus-x (plan the squad) · 1.0k in (75% cached) · 10 out · $0.5000');
  assert.equal(memberLine({ ...codex, route: { tier: 'light', reason: 'inbox', effort: 'low' } }),
    'codex · failed · 1 turn(s) · light default model, low effort (inbox follow-up)');
  printResult({
    sid: 's', ok: false, members: [claude, codex], cachedRequests: 2,
    tasks: [
      { id: 't1', title: 'Fix slugify', files: [], owner: 'codex', status: 'done', result: 'ok', route: { tier: 'deep', reason: 'plan', effort: 'high' } },
      { id: 't2', title: 'Unclaimed', files: [], owner: null, status: 'open', result: '' },
    ],
    undelivered: 0, unfinished: 1, failedRequests: 0, unobserved: 0, needsPlan: true, openWarRoom: false,
  });
  assert.deepEqual(logs, [
    '\nclaude · done · 2 turn(s) · deep claude-opus-x (plan the squad) · 1.0k in (75% cached) · 10 out · $0.5000\nDone',
    '\ncodex · failed · 1 turn(s)\nCrashed',
    '\nTeam usage: 1.0k in (75% cached) · 10 out · $0.5000',
    'Request results reused from cache: 2',
    '\nTasks:',
    '- done · Fix slugify · codex · deep default model, high effort (plan the squad)',
    '- open · Unclaimed',
  ]);
  assert.deepEqual(errors, ['The coordinator did not publish a squad plan.', 'Unfinished tasks: 1']);
});

test('a CLI team run prints its dashboard link and summary, and fails when the squad never published a plan', async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fa-team-cli-'));
  t.after(() => { rmSync(spoolDir, { recursive: true, force: true }); process.exitCode = undefined; });
  const logs: string[] = [];
  t.mock.method(console, 'log', (text: string) => logs.push(text));
  t.mock.method(console, 'error', () => {});
  const options = teamOptions(['--goal', 'Look around', '--agents', 'codex,claude', '--max-turns', '1'], false);
  const runners: string[][] = [];
  await runCommand({ spoolDir, port: 4799 } as Config, spoolDir, false, options, members => {
    runners.push(members);
    return async turn => {
      const client = new Client({ name: 'cli-test', version: '1' });
      await client.connect(new StreamableHTTPClientTransport(new URL(turn.url), { requestInit: { headers: { authorization: `Bearer ${turn.token}` } } }));
      try { await client.callTool({ name: 'status', arguments: {} }); }
      finally { await client.close(); }
      return { session: turn.member, output: 'Looked', usage: { input: 10, cached: 5, cacheWrite: 0, output: 1 } };
    };
  });
  assert.deepEqual(runners, [['codex', 'claude']]);
  assert.match(logs[0], /^Team team-.*\nDashboard: http:\/\/127\.0\.0\.1:4799\/\?session=team-/);
  assert.ok(logs.includes('\nTeam usage: 10 in (50% cached) · 1 out'), logs.join('|'));
  assert.equal(process.exitCode, 1);
});

test('the team command checks its action and project, and pages project history', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'fa-team-cmd-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = { spoolDir: dir, port: 4799 } as Config;
  await assert.rejects(teamCommand(config, ['bogus']), /^Error: usage: /);
  writeFileSync(join(dir, 'file.txt'), 'x');
  await assert.rejects(teamCommand(config, ['run', '--project', join(dir, 'file.txt')]), /--project must be a directory/);
  await assert.rejects(teamCommand(config, ['run', '--project', dir]), /--goal needs/);
  const logs: string[] = [];
  t.mock.method(console, 'log', (text: string) => logs.push(text));
  await teamCommand(config, ['history', '--project', dir]);
  assert.equal(logs.length, 1);
  assert.doesNotThrow(() => JSON.parse(logs[0]));
});

test('the run report stays quiet for an interactive lead and sets the exit code for a failed or cancelled run', t => {
  t.after(() => { process.exitCode = undefined; });
  const logs: string[] = [];
  t.mock.method(console, 'log', (text: string) => logs.push(text));
  const outcome = { sid: 's', ok: false, members: [], tasks: [], cachedRequests: 0, undelivered: 0, unfinished: 0, failedRequests: 0, unobserved: 0, needsPlan: false, openWarRoom: false };
  reportRun(outcome, true, false);
  assert.deepEqual([logs, process.exitCode], [[], undefined]);
  reportRun(outcome, false, true);
  assert.equal(process.exitCode, 130);
  reportRun(outcome, false, false);
  assert.equal(process.exitCode, 1);
  process.exitCode = undefined;
  reportRun({ ...outcome, ok: true }, false, false);
  assert.equal(process.exitCode, undefined);
});
