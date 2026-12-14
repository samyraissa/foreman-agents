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
import { ModelRouter } from '../src/team/router.ts';
import { memberServer } from '../src/team/mcp.ts';
import { RoomMemory } from '../src/team/memory.ts';
import { applyTeamUpdate } from '../src/team/state.ts';
import { TeamWorkspace } from '../src/team/workspace.ts';
import { createEngine } from '../src/engine.ts';
import { toSnapshot } from '../src/view.ts';
import { dialogueLines } from '../web/src/logic/dialogue.ts';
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

async function denied(client: Client, name: string, args: Record<string, unknown>, reason: RegExp) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(result.isError, true, JSON.stringify(result));
  assert.match(JSON.stringify(result.content), reason);
}

test('the squad plans with a peer before starting dependent, verifiable work', { timeout: 10000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-plan-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const models: [string, string[] | undefined][] = [];
  const result = await runTeam({
    squad: true, cwd: spoolDir, spoolDir, goal: 'Speed up checkout', members: ['codex', 'opencode'], maxTurns: 2,
    router: new ModelRouter({}),
    async run(turn) {
      models.push([turn.member, turn.model]);
      const client = await connect(turn);
      try {
        if (turn.member === 'opencode') {
          const { requests } = await call(client, 'status');
          await denied(client, 'plan_publish', { approach: 'Profile checkout', success: 'Under 200 ms' }, /coordinator/i);
          await call(client, 'request_finish', { id: requests[0].id, result: 'Measure checkout before adding a cache.' });
        } else {
          const taskInput = { title: 'Profile checkout', acceptance: 'Record baseline p95' };
          await denied(client, 'task_create', taskInput, /publish.*plan/i);
          await denied(client, 'request_create', { kind: 'delegate', brief: 'Change the checkout', files: ['checkout.ts'] }, /publish.*plan/i);
          const idea = await call(client, 'request_create', { kind: 'brainstorm', brief: 'Compare profiling and caching.' });
          await call(client, 'request_wait', { id: idea.id, timeout_ms: 2000 });
          const draft = { approach: 'Profile and optimize the measured bottleneck', success: 'Checkout p95 under 200 ms', brainstorm_ids: [idea.id] };
          assert.deepEqual(await call(client, 'plan_publish', draft), await call(client, 'plan_publish', draft));
          const first = await call(client, 'task_create', taskInput);
          const second = await call(client, 'task_create', { title: 'Verify checkout speed', acceptance: 'Compare both p95 measurements', after: [first.id] });
          await denied(client, 'task_create', { ...taskInput, title: 'PROFILE CHECKOUT' }, /already exists/i);
          await denied(client, 'task_claim', { id: second.id }, /dependenc/i);
          await call(client, 'task_claim', { id: first.id });
          await denied(client, 'task_finish', { id: first.id, result: 'Measured' }, /verification/i);
          await call(client, 'task_finish', { id: first.id, result: 'Measured baseline', verification: 'p95 was 240 ms' });
          await call(client, 'task_claim', { id: second.id });
          await call(client, 'task_finish', { id: second.id, result: 'Compared checkout', verification: 'p95 fell from 240 to 180 ms' });
        }
        return { output: '', session: undefined };
      } finally { await client.close(); }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  engine.scan(Date.now());
  const team = toSnapshot(engine.state, Date.now()).sessions[0].team!;
  assert.equal(team.squad?.coordinator, 'codex');
  assert.equal(team.squad?.plan?.success, 'Checkout p95 under 200 ms');
  assert.equal(team.tasks[1].verification, 'p95 fell from 240 to 180 ms');
  // Planning without a plan and answering a brainstorm both need the deep tier; OpenCode keeps its own model.
  assert.deepEqual(models, [['codex', ['-c', 'model_reasoning_effort="high"']], ['opencode', []]]);
  assert.deepEqual(result.members.map(member => member.route?.tier), ['deep', 'deep']);
  assert.match(result.members[1].route!.reason, /brainstorm/);
});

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

test('squad cohesion enforces sequenced file edits, safe task cancellation, plan revisions, and war room guards', () => {
  const view = applyTeamUpdate(undefined, {
    kind: 'start', goal: 'Refactor cache cleanly', members: ['codex', 'opencode', 'claude'], coordinator: 'codex',
  }, true)!;
  const record = (event: TeamUpdate) => { applyTeamUpdate(view, event, true); };
  const ws = new TeamWorkspace(view, record, () => {});

  // Automatic brainstorm routing distributes across distinct teammates.
  const firstIdea = ws.requests.open('codex', { kind: 'brainstorm', brief: 'Idea A', files: [] });
  const secondIdea = ws.requests.open('codex', { kind: 'brainstorm', brief: 'Idea B', files: [] });
  assert.notEqual(firstIdea.to, secondIdea.to);
  ws.requests.start([firstIdea, secondIdea]);
  ws.requests.finish(firstIdea.to, firstIdea.id, 'completed', 'Use bounded LRU');
  ws.requests.finish(secondIdea.to, secondIdea.id, 'completed', 'Measure hit rate first');
  assert.throws(() => ws.requests.finish(secondIdea.to, secondIdea.id, 'completed', 'Changed my mind'), /not running/);

  const v1 = ws.publishPlan('codex', {
    approach: 'Measure then introduce bounded LRU',
    success: 'Hit rate > 90% and p95 < 50 ms',
    brainstorm_ids: [firstIdea.id, secondIdea.id],
    risks: 'Avoid memory growth under bursty keys',
  });
  assert.equal(v1.revision, 1);
  const notes = ws.requests.open('codex', { kind: 'delegate', brief: 'Write notes', files: ['docs/notes.md'] });
  ws.requests.start([notes]);
  assert.throws(() => ws.requests.finish(notes.to, notes.id, 'completed', 'Wrote notes'), /verification evidence/);
  assert.equal(ws.requests.finish(notes.to, notes.id, 'completed', 'Wrote notes', 'Rendered the page').status, 'completed');
  assert.throws(() => ws.publishPlan('codex', {
    approach: 'Silent change', success: 'p95 < 50 ms', brainstorm_ids: [],
  }), /revision_reason/);
  const v2 = ws.publishPlan('codex', {
    approach: 'Measure then add two-tier LRU',
    success: 'Hit rate > 90% and p95 < 40 ms',
    brainstorm_ids: [firstIdea.id],
    revision_reason: 'Tighter latency budget',
  });
  assert.equal(v2.revision, 2);

  // Cohesive tasks: overlapping files require merging or sequencing via after.
  const t1 = ws.create('Implement bounded LRU', ['src/cache.ts'], 'Unit tests pass');
  assert.throws(() => ws.create('Add metrics to cache', ['src/cache.ts'], 'Metrics exported'), /cohesive task or sequenced/);
  const t2 = ws.create('Add metrics to cache', ['src/cache.ts'], 'Metrics exported', [t1.id]);
  const t3 = ws.create('Benchmark cache', ['src/cache.ts'], 'p95 < 40 ms', [t2.id]);
  assert.equal(t3.after?.[0], t2.id);

  // Safe task cancellation respects coordinator ownership and DAG integrity.
  assert.throws(() => ws.cancel('opencode', t3.id, 'Not needed'), /coordinator/);
  assert.throws(() => ws.cancel('codex', t2.id, 'Drop middle step'), /dependent tasks/);
  const cancelled3 = ws.cancel('codex', t3.id, 'Covered by integration benchmark');
  assert.equal(cancelled3.status, 'cancelled');
  assert.deepEqual(ws.cancel('codex', t3.id, 'Covered by integration benchmark'), cancelled3);
  assert.throws(() => ws.create('Follow up', [], 'Check', [t3.id]), /cancelled task/);
  // Recreating a clean task with a previously cancelled title is allowed.
  const replacement = ws.create('Benchmark cache', ['bench/cache.ts'], 'Compare baseline vs LRU');
  assert.equal(replacement.status, 'open');

  // War room pauses new task creation/claims and write delegations until resolved.
  const room = ws.openWarRoom('opencode', {
    topic: 'LRU evicts hot entries under scan workload',
    reason: 'incident',
    context: 'Benchmark shows hit rate drops to 40% during sequential scan.',
    files: ['src/cache.ts'],
    task_ids: [t1.id],
  });
  assert.throws(() => ws.openWarRoom('claude', {
    topic: 'Another room', reason: 'decision', context: 'Duplicate', files: [], task_ids: [],
  }), /already open/);
  assert.throws(() => ws.create('Blocked task', [], 'Check'), /active war room/);
  assert.throws(() => ws.claim('codex', t1.id), /active war room/);
  assert.throws(() => ws.requests.open('codex', { kind: 'delegate', brief: 'Edit cache', files: ['src/cache.ts'] }), /active war room/);

  const noted = ws.noteWarRoom('claude', { stance: 'Prefer SLRU', proposal: 'Separate probation and protected segments.' });
  assert.equal(noted.notes.length, 2);
  assert.equal(ws.noteWarRoom('claude', { stance: 'Prefer SLRU', proposal: 'Separate probation and protected segments.' }).notes.length, 2);
  assert.throws(() => ws.resolveWarRoom('opencode', { decision: 'Switch to SLRU' }), /coordinator/);

  const resolved = ws.resolveWarRoom('codex', {
    decision: 'Switch to two-segment SLRU to resist scan pollution',
    plan_approach: 'Implement scan-resistant SLRU cache',
  });
  assert.equal(resolved.war_room.status, 'resolved');
  assert.equal(resolved.plan?.revision, 3);
  assert.equal(resolved.plan?.war_room_id, room.id);

  // Dialogue projects war room open, note, and resolve speech bubbles cleanly.
  const warLines = dialogueLines(view).filter(line => line.key.startsWith('war_room:'));
  assert.deepEqual(warLines.map(line => line.from), ['opencode', 'claude', 'codex']);
  assert.match(warLines[0].text, /War room:/);
  assert.match(warLines[1].text, /Prefer SLRU/);
  assert.match(warLines[2].text, /two-segment SLRU/);

  // Work resumes cleanly once the war room is resolved.
  assert.equal(ws.claim('codex', t1.id).owner, 'codex');
  ws.finish('codex', t1.id, 'Implemented SLRU', 'Hit rate 94% on scan benchmark');
  assert.throws(() => ws.cancel('codex', t1.id, 'Too late'), /Completed tasks/);
});

test('squad escalates a blocker to a war room, gathers peer input automatically, revises the plan, and archives it', { timeout: 10_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-warroom-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  let taskId = '';
  const result = await runTeam({
    squad: true, cwd: spoolDir, spoolDir, goal: 'Eliminate checkout cache thrashing',
    members: ['codex', 'opencode', 'claude'], maxTurns: 3, signal: t.signal,
    async run(turn) {
      const client = await connect(turn);
      try {
        const status = await call(client, 'status');
        const activeRoom = status.squad?.war_rooms?.find((room: { status: string }) => room.status === 'open');
        if (turn.member === 'codex') {
          if (!status.squad?.plan) {
            const b1 = await call(client, 'request_create', { kind: 'brainstorm', brief: 'Propose cache policy' });
            const b2 = await call(client, 'request_create', { kind: 'brainstorm', brief: 'Propose cache policy independently' });
            assert.notEqual(b1.to, b2.to, 'automatic brainstorm routing must pick distinct teammates');
            await call(client, 'request_wait', { id: b1.id, timeout_ms: 2000 });
            await call(client, 'request_wait', { id: b2.id, timeout_ms: 2000 });
            await call(client, 'plan_publish', {
              approach: 'Add bounded LRU cache to checkout',
              success: 'Checkout p95 under 120 ms with >90% hit rate',
              brainstorm_ids: [b1.id, b2.id],
              risks: 'Watch out for scan workloads',
            });
            const task = await call(client, 'task_create', {
              title: 'Implement cache policy', files: ['src/cache.ts'], acceptance: 'All cache and scan tests pass',
            });
            taskId = task.id;
            const obsolete = await call(client, 'task_create', {
              title: 'Legacy warm-up script', files: ['scripts/warmup.ts'], acceptance: 'Script runs',
            });
            await call(client, 'task_cancel', { id: obsolete.id, reason: 'Superseded by bounded cache policy' });
            await call(client, 'send', { to: 'opencode', text: `Please claim ${task.id} and implement the cache.` });
          } else if (activeRoom) {
            assert.equal(activeRoom.notes.length, 2, 'coordinator should wake after peer contributed to war room');
            assert.match(turn.prompt, /war_room_resolve/);
            const resolved = await call(client, 'war_room_resolve', {
              decision: 'Adopt SLRU with 20% probation segment',
              plan_approach: 'Implement scan-resistant SLRU cache in checkout',
            });
            assert.equal(resolved.plan.revision, 2);
            await call(client, 'task_claim', { id: taskId });
            await call(client, 'task_finish', {
              id: taskId, result: 'Implemented SLRU cache', verification: 'p95 dropped 210 ms -> 95 ms, scan hit rate 93%',
            });
          }
        } else if (turn.member === 'opencode') {
          const pending = status.requests.find((request: { to: string; status: string }) => request.to === 'opencode' && request.status === 'running');
          if (pending) {
            await call(client, 'request_finish', { id: pending.id, result: 'Start with LRU and benchmark scan workloads' });
          } else if (status.messages.length) {
            await call(client, 'ack', { through: status.next });
            await call(client, 'war_room_open', {
              topic: 'LRU hit rate collapses during batch scan',
              reason: 'incident',
              context: 'Observed 38% hit rate under batch scan fixture; plain LRU is insufficient.',
              files: ['src/cache.ts'],
              task_ids: [taskId],
            });
          }
        } else if (turn.member === 'claude') {
          const pending = status.requests.find((request: { to: string; status: string }) => request.to === 'claude' && request.status === 'running');
          if (pending) {
            await call(client, 'request_finish', { id: pending.id, result: 'Consider SLRU if scan pollution occurs' });
          } else if (activeRoom) {
            assert.match(turn.prompt, /war_room_note/);
            await denied(client, 'war_room_resolve', { decision: 'Cannot resolve as peer' }, /coordinator/i);
            await call(client, 'war_room_note', {
              stance: 'Adopt SLRU',
              proposal: 'Use 20% probation + 80% protected segments so batch scans never evict hot keys.',
            });
          }
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.openWarRoom, false);
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  engine.scan(Date.now());
  const team = toSnapshot(engine.state, Date.now()).sessions[0].team!;
  assert.equal(team.squad?.plan?.revision, 2);
  assert.equal(team.squad?.war_rooms?.[0].status, 'resolved');
  assert.equal(team.tasks.find(task => task.title === 'Legacy warm-up script')?.status, 'cancelled');
  const memory = new RoomMemory(spoolDir, spoolDir);
  try {
    const warRooms = memory.search({ kind: 'war_room', file: 'src/cache.ts' });
    assert.equal(warRooms.items.length, 1);
    assert.match(warRooms.items[0].summary, /SLRU/);
    const plans = memory.search({ kind: 'plan' });
    assert.equal(plans.items.length, 2, 'both initial and revised plans should be archived');
  } finally {
    memory.close();
  }
});

test('an unresolved war room terminates cleanly without looping and reports openWarRoom', { timeout: 10_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-open-warroom-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const result = await runTeam({
    squad: true, cwd: spoolDir, spoolDir, goal: 'Resolve schema conflict',
    members: ['codex', 'opencode'], maxTurns: 4, signal: t.signal,
    async run(turn) {
      const client = await connect(turn);
      try {
        const status = await call(client, 'status');
        if (turn.member === 'codex' && !status.squad?.plan) {
          await call(client, 'plan_publish', { approach: 'Draft schema', success: 'Migrations pass' });
          await call(client, 'war_room_open', {
            topic: 'Incompatible column type',
            reason: 'conflict',
            context: 'Existing data contains non-UUID IDs.',
            files: ['src/schema.ts'],
          });
        } else if (turn.member === 'opencode') {
          await call(client, 'war_room_note', { stance: 'Keep text IDs', proposal: 'Avoid lossy migration.' });
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.openWarRoom, true);
  assert.equal(result.members.find(member => member.id === 'codex')?.turns, 2);
  assert.equal(result.members.find(member => member.id === 'opencode')?.turns, 1);
});

test('live Kanban updates, interference radar, and team consensus align peers and wake the coordinator on concerns', { timeout: 10_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-team-consensus-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  let firstTaskId = '';
  let secondTaskId = '';
  let thirdTaskId = '';
  let concernAddressed = false;
  const result = await runTeam({
    squad: true, cwd: spoolDir, spoolDir, goal: 'Align cache & metrics tasks cleanly',
    members: ['codex', 'opencode', 'claude'], maxTurns: 4, signal: t.signal,
    async run(turn) {
      const client = await connect(turn);
      try {
        const status = await call(client, 'status');
        if (turn.member === 'codex') {
          if (!status.squad?.plan) {
            await call(client, 'plan_publish', {
              approach: 'Add cache layer and metrics hooks in src/cache',
              success: 'Both cache and metrics tests pass with zero interference',
            });
            const t1 = await call(client, 'task_create', {
              title: 'Build SLRU store', files: ['src/cache/store.ts'], acceptance: 'Store unit tests pass',
            });
            const t2 = await call(client, 'task_create', {
              title: 'Export cache metrics', files: ['src/cache/metrics.ts'], acceptance: 'Metrics snapshot verified',
            });
            const t3 = await call(client, 'task_create', {
              title: 'Benchmark store', files: ['src/cache/store.ts'], acceptance: 'p95 < 50 ms', after: [t1.id],
            });
            firstTaskId = t1.id;
            secondTaskId = t2.id;
            thirdTaskId = t3.id;
            await call(client, 'task_claim', { id: firstTaskId });
            const updated = await call(client, 'task_update', {
              id: firstTaskId, progress: 'Implementing probation & protected lists',
            });
            assert.equal(updated.task.progress, 'Implementing probation & protected lists');
            assert.ok(updated.interferences.some((item: { kind: string }) => item.kind === 'direct_overlap'));
            assert.ok(updated.interferences.some((item: { kind: string }) => item.kind === 'shared_area'));
            await call(client, 'send', { to: 'opencode', text: `Review plan and claim ${secondTaskId} if aligned.` });
          } else if (status.consensus?.concerns?.includes('opencode') && !concernAddressed) {
            concernAddressed = true;
            assert.match(turn.prompt, /plan_consensus concern/);
            await call(client, 'plan_publish', {
              approach: 'Keep shared cache stats interface immutable in src/cache/types.ts',
              success: 'Store and metrics build independently without interface drift',
              revision_reason: 'Aligned shared_area contract after opencode concern',
            });
            await call(client, 'task_finish', { id: firstTaskId, result: 'SLRU store done', verification: '20/20 store tests pass' });
            await call(client, 'send', { to: 'opencode', text: 'Plan revised with immutable stats contract; please confirm consensus and finish.' });
          } else if (status.messages.length) {
            await call(client, 'ack', { through: status.next });
            await call(client, 'task_claim', { id: thirdTaskId });
            await call(client, 'task_finish', { id: thirdTaskId, result: 'Benchmark complete', verification: 'p95 31 ms' });
          }
        } else if (turn.member === 'opencode') {
          if (status.messages.length) await call(client, 'ack', { through: status.next });
          // Peer sees codex's live progress and interferences via status.
          const codexActivity = status.peer_activity.find((entry: { id: string }) => entry.id === 'codex');
          assert.ok(codexActivity);
          if ((status.squad?.plan?.revision ?? 1) === 1) {
            assert.equal(codexActivity.active_tasks[0].progress, 'Implementing probation & protected lists');
            assert.ok(status.interferences.some((item: { kind: string }) => item.kind === 'shared_area'));
            await call(client, 'plan_consensus', {
              status: 'concern', note: 'Need stable CacheStats interface before editing src/cache/metrics.ts',
            });
          } else {
            await call(client, 'plan_consensus', { status: 'agreed', note: 'CacheStats contract looks clean' });
            await call(client, 'task_claim', { id: secondTaskId });
            await call(client, 'task_update', { id: secondTaskId, progress: 'Wired hit/miss counters' });
            await call(client, 'task_finish', { id: secondTaskId, result: 'Metrics exported', verification: 'Metrics tests pass' });
            await call(client, 'send', { to: 'codex', text: 'Consensus confirmed and metrics finished.' });
          }
        }
        return { session: turn.member, output: 'Done' };
      } finally {
        await client.close();
      }
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(concernAddressed, true);
  const engine = createEngine({ spoolDir, stateDir: spoolDir });
  engine.scan(Date.now());
  const team = toSnapshot(engine.state, Date.now()).sessions[0].team!;
  assert.equal(team.squad?.plan?.revision, 2);
  assert.equal(team.squad?.plan?.consensus?.find(entry => entry.member === 'opencode')?.status, 'agreed');
  const consensusLines = dialogueLines(team).filter(line => line.key.startsWith('consensus:'));
  assert.equal(consensusLines.length, 2);
  assert.equal(consensusLines[0].from, 'opencode');
  assert.match(consensusLines[0].text, /Plan concern/);
  assert.match(consensusLines[1].text, /Agreed on plan/);
});

test('the router picks a model per turn, keeps a warm cache and totals usage per member', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fa-team-router-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const models: Record<string, (string[] | undefined)[]> = { codex: [], claude: [] };
  const result = await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Report the build status', members: ['codex', 'claude'], maxTurns: 2,
    signal: t.signal, router: new ModelRouter({}),
    async run(turn) {
      models[turn.member].push(turn.model);
      if (turn.member === 'codex') {
        const client = await connect(turn);
        try { await call(client, 'send', { to: 'claude', text: 'The build passed' }); }
        finally { await client.close(); }
        return { session: 'c', output: 'Sent' };
      }
      const client = await connect(turn);
      try { await call(client, 'status'); }
      finally { await client.close(); }
      return { session: 's', output: 'Noted', model: 'claude-sonnet-x', usage: { input: 1000, cached: 800, cacheWrite: 100, output: 20, costUsd: 0.01, ttlMs: 3_600_000 } };
    },
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(models.codex, [['-c', 'model_reasoning_effort="medium"']]);
  // The reply turn alone would be light, but the sonnet cache is still warm, so it stays on sonnet.
  assert.deepEqual(models.claude, [['--model', 'sonnet'], ['--model', 'sonnet']]);
  const claude = result.members.find(member => member.id === 'claude')!;
  assert.equal(claude.route?.model, 'claude-sonnet-x');
  assert.match(claude.route!.reason, /warm prompt cache/);
  assert.deepEqual(claude.usage, { input: 2000, cached: 1600, cacheWrite: 200, output: 40, costUsd: 0.02 });
  assert.equal(result.cachedRequests, 0);
});
