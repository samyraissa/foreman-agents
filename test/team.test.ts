import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { runTeam, type TeamTurn } from '../src/team/run.ts';
import { memberServer } from '../src/team/mcp.ts';
import { applyTeamUpdate } from '../src/team/state.ts';
import { TeamWorkspace } from '../src/team/workspace.ts';
import { createEngine } from '../src/engine.ts';
import { toSnapshot } from '../src/view.ts';
import type { TeamUpdate } from '../shared/team.ts';

async function connect(turn: TeamTurn) {
  const client = new Client({ name: 'integration-test', version: '1' });
  const transport = new StreamableHTTPClientTransport(new URL(turn.url), {
    requestInit: { headers: { authorization: `Bearer ${turn.token}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(result.isError, undefined, JSON.stringify(result));
  const content = result.content as { type: string; text: string }[];
  return JSON.parse(content[0].text);
}

test('room memory survives a new run and is shared with another harness only in the same project', { timeout: 10_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-room-memory-'));
  const other = mkdtempSync(join(tmpdir(), 'fv-other-room-'));
  t.after(() => {
    rmSync(spoolDir, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  });
  const scope = { cwd: spoolDir, spoolDir, maxTurns: 1, goal: 'Improve checkout', members: ['codex', 'antigravity'] } as const;
  let saved = '';
  const initial = await runTeam({ ...scope, members: [...scope.members], lead: 'codex', async run(turn) {
    const client = await connect(turn);
    try {
      const args = { kind: 'decision', title: 'Token expiration', summary: 'Renovar após quinze minutos.', files: ['src/auth.ts'] };
      saved = (await call(client, 'memory_save', args)).id;
      assert.equal((await call(client, 'memory_save', args)).id, saved);
      return { output: '', session: undefined };
    } finally { await client.close(); }
  } });
  assert.equal(initial.ok, true, JSON.stringify(initial));
  rmSync(join(spoolDir, initial.sid + '.jsonl'));
  for (const cwd of [spoolDir, other]) {
    const result = await runTeam({ ...scope, cwd, members: [...scope.members], lead: 'antigravity', async run(turn) {
      const client = await connect(turn);
      try {
        const found = await call(client, 'memory_search', { query: 'apos', file: 'src/auth.ts' });
        assert.deepEqual(found.items.map((item: { id: string }) => item.id), cwd === spoolDir ? [saved] : []);
        if (cwd === spoolDir) {
          assert.equal((await call(client, 'memory_get', { id: saved })).author, 'codex');
          assert.equal((await call(client, 'memory_get', { id: initial.sid })).summary, 'completed');
          const followUp = await call(client, 'memory_save', {
            kind: 'finding', title: 'Session refresh verified', summary: 'Tested on two clients.', related_to: [saved],
          });
          const graph = await call(client, 'memory_search', { kind: 'finding', related_to: saved });
          assert.deepEqual(graph.items.map((item: { id: string }) => item.id), [followUp.id]);
        } else assert.equal((await client.callTool({ name: 'memory_get', arguments: { id: saved } })).isError, true);
        return { output: '', session: undefined };
      } finally { await client.close(); }
    } });
    assert.equal(result.ok, true, JSON.stringify(result));
  }
});

test('project history archives shared results and pages within a UTF-8 response budget', { timeout: 20_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-room-history-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Review the parser', members: ['codex', 'opencode'], lead: 'codex', maxTurns: 2,
    async run(turn) {
      const client = await connect(turn);
      try {
        if (turn.member === 'codex') {
          const task = await call(client, 'task_create', { title: 'Check parser', files: ['parser.ts'] });
          await call(client, 'task_claim', { id: task.id });
          await call(client, 'task_finish', { id: task.id, result: 'Escaping verified' });
          await call(client, 'send', { to: 'all', text: 'Shared release marker' });
          await call(client, 'send', { to: 'opencode', text: 'Private orchid marker' });
          for (let i = 0; i < 8; i++) {
            await call(client, 'memory_save', { kind: 'finding', title: `Example ${i}`, summary: 'É😀'.repeat(120), files: ['parser.ts'] });
          }
        } else {
          await call(client, 'status');
        }
        return { output: '', session: undefined };
      } finally { await client.close(); }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const history = (...args: string[]) => execFileSync(process.execPath, [
    cli, 'team', 'history', '--project', spoolDir, '--spool-dir', spoolDir, ...args,
  ], { encoding: 'utf8' }).trim();
  assert.deepEqual(JSON.parse(history('--query', 'orchid')).items, []);
  assert.equal(JSON.parse(history('--query', 'release')).items[0].kind, 'broadcast');
  const task = JSON.parse(history('--kind', 'task', '--file', 'parser.ts')).items[0];
  assert.equal(JSON.parse(history('--id', task.id)).summary, 'Escaping verified');
  const found = new Set<string>();
  let offset: number | null = 0;
  while (offset !== null && found.size < 9) {
    const body = history('--kind', 'finding', '--related-to', task.id, '--budget-bytes', '1600', '--offset', String(offset));
    assert.ok(Buffer.byteLength(body) <= 1600);
    const page = JSON.parse(body);
    assert.ok(page.items.length > 0);
    for (const { id } of page.items) {
      assert.ok(!found.has(id));
      found.add(id);
    }
    offset = page.next_offset;
  }
  assert.equal(offset, null);
  assert.equal(found.size, 8);
});

test('two harnesses share one live floor, coordinate exclusive work, and resume with a handoff', { timeout: 10_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  const floor = () => {
    engine.scan(Date.now());
    const { sessions } = toSnapshot(engine.state, Date.now());
    assert.equal(sessions.length, 1);
    return sessions[0];
  };
  const handedOff = Promise.withResolvers<void>();
  const taskReady = Promise.withResolvers<string>();
  const peerChecked = Promise.withResolvers<void>();
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Update the parser and have it reviewed',
    members: ['codex', 'opencode'], maxTurns: 2,
    signal: t.signal,
    onMember(member) {
      if (member.status !== 'failed') return;
      t.diagnostic(`${member.id}: ${member.output}`);
      taskReady.resolve('');
      handedOff.resolve();
      peerChecked.resolve();
    },
    async run(turn) {
      const client = await connect(turn);
      try {
        if (turn.member === 'codex') {
          const task = await call(client, 'task_create', { title: 'Update the parser', files: ['src/parser.ts'] });
          await call(client, 'task_claim', { id: task.id });
          taskReady.resolve(task.id);
          await peerChecked.promise;
          await call(client, 'task_finish', { id: task.id, result: 'Parser validates the new input' });
          await call(client, 'send', { to: 'opencode', text: 'Please review the parser now' });
          await handedOff.promise;
        } else if (turn.session) {
          assert.equal(turn.session, 'open-session');
          assert.match(turn.prompt, /Please review the parser now/);
          assert.equal(floor().team?.messages.at(-1)?.from, 'codex');
          assert.equal(floor().agents.find(a => a.id === 'codex')?.stage, 'running');
          assert.equal(floor().agents.find(a => a.id === 'main')?.stage, 'idle');
          const status = await call(client, 'status');
          const review = status.tasks.find((task: { title: string }) => task.title === 'Review the parser');
          await call(client, 'task_claim', { id: review.id });
          await call(client, 'task_finish', { id: review.id, result: 'Review passed' });
          handedOff.resolve();
        } else {
          const id = await taskReady.promise;
          const unauthorized = await fetch(turn.url, { method: 'POST' });
          assert.equal(unauthorized.status, 401);
          const crossOrigin = await fetch(turn.url, {
            method: 'POST', headers: { origin: 'https://unrelated.example', authorization: `Bearer ${turn.token}` },
          });
          assert.equal(crossOrigin.status, 403);
          assert.equal((await fetch(new URL('/unrelated', turn.url))).status, 404);
          const denied = await client.callTool({ name: 'task_claim', arguments: { id } });
          assert.equal(denied.isError, true);
          const review = await call(client, 'task_create', { title: 'Review the parser', files: ['src'] });
          const overlap = await client.callTool({ name: 'task_claim', arguments: { id: review.id } });
          assert.equal(overlap.isError, true);
          const status = await call(client, 'status');
          assert.equal(status.tasks[0].owner, 'codex');
          peerChecked.resolve();
        }
        return { session: turn.member === 'codex' ? 'codex-session' : 'open-session', output: 'Completed' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  const session = floor();
  assert.equal(session.ended, true);
  assert.equal(session.team?.tasks[0].status, 'done');
  assert.equal(session.team?.members.find(a => a.id === 'opencode')?.turns, 2);
  assert.equal(session.team?.messages[0].to, 'opencode');
  assert.deepEqual(session.team?.dialogue, [{ kind: 'message', id: 1 }]);
});

test('a failed member returns its reservation so a live teammate can recover the task', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-failure-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const failed = Promise.withResolvers<void>();
  t.signal.addEventListener('abort', () => failed.resolve(), { once: true });
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Recover a reservation', members: ['codex', 'opencode'], maxTurns: 1,
    signal: t.signal,
    onMember(member) {
      if (member.id === 'codex' && member.status === 'failed') failed.resolve();
    },
    async run(turn) {
      const client = await connect(turn);
      try {
        if (turn.member === 'codex') {
          const task = await call(client, 'task_create', { title: 'Edit the parser', files: ['parser.ts'] });
          await call(client, 'task_claim', { id: task.id });
          throw new Error('Runner disconnected');
        }
        await failed.promise;
        const status = await call(client, 'status');
        assert.equal(status.tasks[0].status, 'open');
        await call(client, 'task_claim', { id: status.tasks[0].id });
        await call(client, 'task_finish', { id: status.tasks[0].id, result: 'Recovered' });
        return { session: turn.member, output: 'Recovered' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.members[0].output, 'Runner disconnected');
  assert.equal(result.members[1].status, 'done');
  assert.equal(result.unfinished, 0);
});

test('a message acknowledged during a running turn does not trigger a second turn', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-ack-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const sent = Promise.withResolvers<void>();
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Coordinate live', members: ['codex', 'opencode'], maxTurns: 2,
    signal: t.signal,
    async run(turn) {
      assert.equal(turn.session, undefined, 'an acknowledged message must not wake the recipient');
      const client = await connect(turn);
      try {
        if (turn.member === 'codex') {
          try { await call(client, 'send', { to: 'opencode', text: 'The tests passed' }); }
          finally { sent.resolve(); }
        } else {
          await sent.promise;
          const status = await call(client, 'status');
          assert.equal(status.messages[0].text, 'The tests passed');
          await call(client, 'ack', { through: status.next });
          assert.deepEqual((await call(client, 'status')).messages, []);
        }
        return { session: turn.member, output: 'Completed' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.members.map(member => member.turns), [1, 1]);
});

function workspace() {
  const view = applyTeamUpdate(undefined, { kind: 'start', goal: 'Coordinate changes', members: ['codex', 'opencode', 'claude'] })!;
  const record = (event: TeamUpdate) => { applyTeamUpdate(view, event); };
  return { ws: new TeamWorkspace(view, record, () => {}), record };
}

test('the team inbox isolates direct messages, pages broadcasts, and bounds the run', () => {
  const { ws, record } = workspace();
  assert.throws(() => ws.send('codex', 'codex', 'self'), /teammate/);
  const privateMessage = ws.send('codex', 'opencode', 'private');
  assert.deepEqual(ws.status('claude').messages, []);
  assert.throws(() => ws.acknowledge('claude', privateMessage.id), /Unknown inbox/);
  record({ kind: 'member', member: { id: 'opencode', status: 'failed', output: '', turns: 1 } });
  assert.throws(() => ws.send('codex', 'opencode', 'failed'), /teammate/);
  for (let i = 0; i < 5; i++) ws.send('codex', 'all', 'broadcast');
  const firstPage = ws.status('claude');
  assert.equal(firstPage.messages.length, 5);
  assert.equal(firstPage.next, 6);
  assert.equal(firstPage.more, false);
  ws.send('opencode', 'claude', 'one more');
  assert.equal(ws.status('claude').more, true);
  assert.equal(ws.status('claude', firstPage.next).messages[0].text, 'one more');
  assert.deepEqual(ws.acknowledge('claude', firstPage.next), { through: firstPage.next });
  assert.deepEqual(ws.acknowledge('claude', firstPage.next), { through: firstPage.next });
  assert.equal(ws.status('claude', 42).next, 42);
  for (let i = 7; i < 160; i++) ws.send('codex', 'all', 'bounded');
  assert.throws(() => ws.send('codex', 'all', 'overflow'), /limit/);
});

test('task ownership covers overlapping paths, owner-only changes, and safe retries', () => {
  const { ws } = workspace();
  for (const path of ['C:outside', '/outside', '../outside', './src', 'src//file']) {
    assert.throws(() => ws.create('Bad path', [path]), /project-relative/);
  }
  const edit = ws.create('Edit parser', ['src\\parser.ts']);
  const sibling = ws.create('Edit sibling', ['src/parser.ts.txt']);
  const same = ws.create('Edit same file', ['src/parser.ts']);
  const folder = ws.create('Edit folder', ['src/']);
  const alias = ws.create('Edit alias', ['SRC/PARSER.TS']);
  assert.deepEqual(edit.files, ['src/parser.ts']);
  if (process.platform === 'win32') {
    ws.claim('codex', alias.id);
    assert.throws(() => ws.claim('opencode', same.id), /overlap/);
    ws.release('codex', alias.id);
  }
  const owned = ws.claim('codex', edit.id);
  assert.deepEqual(ws.claim('codex', edit.id), owned);
  assert.throws(() => ws.claim('opencode', same.id), /overlap/);
  assert.throws(() => ws.claim('opencode', folder.id), /overlap/);
  if (process.platform === 'win32') assert.throws(() => ws.claim('opencode', alias.id), /overlap/);
  assert.equal(ws.claim('opencode', sibling.id).owner, 'opencode');
  assert.throws(() => ws.finish('opencode', edit.id, 'wrong owner'), /owner/);
  assert.throws(() => ws.release('opencode', edit.id), /owner/);
  assert.throws(() => ws.release('opencode', folder.id), /owner/);
  assert.equal(ws.release('codex', edit.id).owner, null);
  assert.equal(ws.claim('opencode', folder.id).owner, 'opencode');
  assert.throws(() => ws.claim('codex', same.id), /overlap/);
  const done = ws.finish('opencode', folder.id, 'Verified');
  assert.deepEqual(ws.finish('opencode', folder.id, 'Verified'), done);
  assert.throws(() => ws.finish('opencode', folder.id, 'Different'), /owner/);
  assert.throws(() => ws.finish('claude', folder.id, 'Verified'), /owner/);
  for (let i = 5; i < 32; i++) ws.create('Bounded task ' + i, []);
  assert.throws(() => ws.create('Overflow', []), /limit/);
});

test('review file references do not acquire edit reservations or expose unrelated requests', () => {
  const { ws } = workspace();
  const change = ws.requests.open('codex', { kind: 'delegate', to: 'opencode', brief: 'Edit the parser', files: ['src/parser.ts'] });
  const review = ws.requests.open('claude', { kind: 'review', to: 'codex', brief: 'Review the parser', files: ['src/parser.ts'] });
  assert.deepEqual(review.files, ['src/parser.ts']);
  assert.throws(() => ws.requests.read('claude', change.id), /Unknown team request/);
  ws.requests.start([change]);
  ws.requests.finish('opencode', change.id, 'completed', 'Implemented');
  const followUp = ws.create('Follow-up edit', ['src/parser.ts']);
  assert.equal(ws.claim('claude', followUp.id).owner, 'claude');
});

test('Antigravity participates in the authenticated MCP team and requests help from another harness', { timeout: 5000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-antigravity-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Analyze and review a proposal', lead: 'codex',
    members: ['codex', 'antigravity', 'opencode'], maxTurns: 2, signal: t.signal,
    async run(turn) {
      const client = await connect(turn);
      try {
        const { requests } = await call(client, 'status');
        if (turn.member === 'codex') {
          const review = await call(client, 'request_create', { kind: 'review', to: 'antigravity', brief: 'Review the proposal' });
          assert.equal((await call(client, 'request_wait', { id: review.id, timeout_ms: 1000 })).result, 'Reviewed with peer evidence');
        } else if (turn.member === 'antigravity') {
          const analysis = await call(client, 'request_create', { kind: 'analysis', brief: 'Check the assumptions' });
          assert.equal(analysis.to, 'opencode');
          assert.equal((await call(client, 'request_wait', { id: analysis.id, timeout_ms: 1000 })).status, 'completed');
          await call(client, 'request_finish', { id: requests[0].id, result: 'Reviewed with peer evidence' });
        } else {
          assert.equal(requests[0].from, 'antigravity');
          await call(client, 'request_finish', { id: requests[0].id, result: 'Assumptions checked' });
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
});

test('a lead starts peers on demand, waits through nested consultation and delegates a file', { timeout: 10_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-requests-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const calls: string[] = [];
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Plan and implement a parser', lead: 'claude',
    members: ['claude', 'codex', 'opencode'], maxTurns: 3, signal: t.signal,
    async run(turn) {
      calls.push(turn.member);
      const client = await connect(turn);
      try {
        if (turn.member === 'claude') {
          assert.deepEqual(calls, ['claude']);
          const plan = await call(client, 'request_create', { kind: 'brainstorm', brief: 'Propose a parsing strategy' });
          assert.equal(plan.to, 'codex');
          const answer = await call(client, 'request_wait', { id: plan.id, timeout_ms: 2000 });
          assert.equal(answer.result, 'Strategy verified');
          const task = await call(client, 'request_create', { kind: 'delegate', to: 'opencode', brief: 'Implement the parser', files: ['src/parser.ts'] });
          const done = await call(client, 'request_wait', { id: task.id, timeout_ms: 2000 });
          assert.equal(done.status, 'completed');
          assert.equal(done.result, 'Parser implemented');
        } else {
          const { requests } = await call(client, 'status');
          const own = requests.find((request: { to: string; status: string }) => request.to === turn.member && request.status === 'running');
          assert.match(turn.prompt, new RegExp(own.id));
          if (turn.member === 'codex') {
            const cycle = await client.callTool({ name: 'request_create', arguments: { kind: 'review', to: 'claude', brief: 'Would cause a waiting cycle' } });
            assert.equal(cycle.isError, true);
            const nested = await call(client, 'request_create', { kind: 'analysis', brief: 'Check the edge cases' });
            assert.equal(nested.to, 'opencode');
            const findings = await call(client, 'request_wait', { id: nested.id, timeout_ms: 2000 });
            assert.equal(findings.result, 'Edge cases identified');
          } else if (own.kind === 'delegate') {
            assert.equal(turn.session, 'opencode');
            assert.deepEqual(own.files, ['src/parser.ts']);
          }
          const result = turn.member === 'codex' ? 'Strategy verified' : own.kind === 'analysis' ? 'Edge cases identified' : 'Parser implemented';
          await call(client, 'request_finish', { id: own.id, result });
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(calls, ['claude', 'codex', 'opencode', 'opencode']);
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  engine.scan(Date.now());
  const team = toSnapshot(engine.state, Date.now()).sessions[0].team!;
  const [plan, nested, delegation] = team.requests!;
  assert.deepEqual(team.requests!.map(request => request.status), ['completed', 'completed', 'completed']);
  assert.deepEqual(team.dialogue, [
    { kind: 'request', id: plan.id }, { kind: 'request', id: nested.id }, { kind: 'reply', id: nested.id },
    { kind: 'reply', id: plan.id }, { kind: 'request', id: delegation.id }, { kind: 'reply', id: delegation.id },
  ]);
});

test('a peer reply resumes the requester without an extra message and records an explicit blocker', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-reply-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  let requestId = '';
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Delegate review of the parser', lead: 'claude',
    members: ['claude', 'codex'], maxTurns: 2, signal: t.signal,
    async run(turn) {
      const client = await connect(turn);
      try {
        if (turn.member === 'codex') {
          const { requests } = await call(client, 'status');
          const [request] = requests;
          assert.equal(request.status, 'running');
          const task = await call(client, 'task_create', { title: 'Proof', files: ['src'] });
          const denied = await client.callTool({ name: 'task_claim', arguments: { id: task.id } });
          assert.equal(denied.isError, undefined, 'delegation owner can reserve the same path');
          await call(client, 'task_finish', { id: task.id, result: 'Inspected' });
          await call(client, 'request_finish', { id: request.id, status: 'failed', result: 'Missing fixture' });
        } else if (turn.session) {
          assert.match(turn.prompt, /Missing fixture/);
          const answer = await call(client, 'request_status', { id: requestId });
          assert.equal(answer.status, 'failed');
        } else {
          const request = await call(client, 'request_create', { kind: 'delegate', brief: 'Run a proof', files: ['src/parser.ts'] });
          requestId = request.id;
          const task = await call(client, 'task_create', { title: 'Conflicting edit', files: ['src'] });
          const denied = await client.callTool({ name: 'task_claim', arguments: { id: task.id } });
          assert.equal(denied.isError, true);
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.failedRequests, 1);
  assert.equal(result.unobserved, 0);
  assert.equal(result.members[0].turns, 2);
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  engine.scan(Date.now());
  assert.deepEqual(toSnapshot(engine.state, Date.now()).sessions[0].team?.dialogue,
    [{ kind: 'request', id: requestId }, { kind: 'reply', id: requestId }]);
});

test('a request times out without being consumed and an incomplete worker turn returns a failure', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-timeout-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const proceed = Promise.withResolvers<void>();
  t.signal.addEventListener('abort', () => proceed.resolve(), { once: true });
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Review the parser', lead: 'claude',
    members: ['claude', 'codex', 'opencode'], maxTurns: 2, signal: t.signal,
    async run(turn) {
      const client = await connect(turn);
      try {
        if (turn.member === 'claude') {
          const request = await call(client, 'request_create', { kind: 'review', brief: 'Review a private proposal' });
          try {
            const pending = await call(client, 'request_wait', { id: request.id, timeout_ms: 100 });
            assert.equal(pending.status, 'running');
            const denied = await client.callTool({ name: 'request_finish', arguments: { id: request.id, result: 'Claimed by requester' } });
            assert.equal(denied.isError, true);
          } finally {
            proceed.resolve();
          }
          const failure = await call(client, 'request_wait', { id: request.id, timeout_ms: 1000 });
          assert.equal(failure.status, 'failed');
          assert.match(failure.result, /without returning/);
        } else {
          await call(client, 'status');
          await proceed.promise;
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.failedRequests, 1);
  assert.equal(result.unobserved, 0);
  assert.equal(result.members[0].turns, 1);
  assert.equal(result.members[2].turns, 0);
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  engine.scan(Date.now());
  assert.deepEqual(toSnapshot(engine.state, Date.now()).sessions[0].team?.dialogue?.map(ref => ref.kind), ['request']);
});

test('an attached conversational lead dispatches workers while its own native turn stays external', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-host-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const controller = new AbortController();
  const ready = Promise.withResolvers<void>();
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'interactive-host-test', version: '1' });
  const ran: string[] = [];
  const team = runTeam({
    cwd: spoolDir, spoolDir, goal: 'Ask a teammate', members: ['claude', 'opencode'], maxTurns: 2,
    signal: AbortSignal.any([controller.signal, t.signal]),
    external: {
      member: 'claude',
      async connect(ws) {
        const server = memberServer('claude', ws);
        await server.connect(serverSide);
        ready.resolve();
        return () => server.close();
      },
    },
    async run(turn) {
      ran.push(turn.member);
      const worker = await connect(turn);
      try {
        const { requests } = await call(worker, 'status');
        await call(worker, 'request_finish', { id: requests[0].id, result: 'Analysis returned' });
        const denied = await worker.callTool({ name: 'request_create', arguments: { kind: 'review', to: 'claude', brief: 'Would need a managed native turn' } });
        assert.equal(denied.isError, true);
        return { session: 'worker', output: 'Done' };
      } finally {
        await worker.close();
      }
    },
  });
  try {
    await ready.promise;
    await client.connect(clientSide);
    assert.deepEqual(ran, []);
    const request = await call(client, 'request_create', { kind: 'analysis', brief: 'Find edge cases' });
    assert.equal((await call(client, 'request_wait', { id: request.id, timeout_ms: 1000 })).result, 'Analysis returned');
    assert.deepEqual(ran, ['opencode']);
  } finally {
    await client.close();
    controller.abort();
    const result = await team;
    const worker = result.members.find(member => member.id === 'opencode');
    assert.equal(worker?.status, 'done', worker?.output);
  }
});
