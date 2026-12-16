import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { TeamUpdate } from '../shared/team.ts';
import { CodeGraph } from '../src/team/codegraph.ts';
import { memberServer } from '../src/team/mcp.ts';
import { RoomMemory } from '../src/team/memory.ts';
import { applyTeamUpdate } from '../src/team/state.ts';
import { TeamWorkspace } from '../src/team/workspace.ts';

const fake = [process.execPath, join(import.meta.dirname, 'fixtures', 'fake-graft.mjs')];

function setup(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), 'fv-graph-'));
  const cwd = join(root, 'project'), spool = join(root, 'spool');
  mkdirSync(cwd);
  process.env.FAKE_GRAFT_LOG = join(root, 'log.jsonl');
  t.after(() => { delete process.env.FAKE_GRAFT_LOG; rmSync(root, { recursive: true, force: true }); });
  const calls = () => readFileSync(process.env.FAKE_GRAFT_LOG!, 'utf8').trim().split('\n').map(line => JSON.parse(line) as string[]);
  return { cwd, spool, calls, graph: CodeGraph.open(spool, cwd, fake)! };
}

test('the code graph indexes the project once, outside it, and every teammate queries the same index', async t => {
  const { cwd, calls, graph } = setup(t);
  const dir = graph.dir;
  assert.equal(dir.startsWith(cwd), false);
  await Promise.all([graph.build(), graph.build()]);
  const found = await graph.find('parse the board', 5);
  assert.equal(found, `graft --dir ${dir} ask --source -n 5 -- parse the board ${cwd}`);
  assert.equal(await graph.callers('parseBoard'), `graft --dir ${dir} callers --direction in --depth 1 -- parseBoard ${cwd}`);
  assert.equal(await graph.callers('run', 'out', 'all'), `graft --dir ${dir} callers --direction out --depth all -- run ${cwd}`);
  assert.equal(await graph.skeleton('src\\a.ts'), `graft --dir ${dir} skeleton -- src/a.ts ${cwd}`);
  assert.deepEqual(calls().map(args => args[2]), ['build', 'ask', 'callers', 'callers', 'skeleton']);
  assert.deepEqual(readdirSync(cwd), [], 'graft leaves nothing in the project');
});

test('a query that starts like a flag stays a query, paths stay inside the project, and long answers are cut', async t => {
  const { cwd, graph } = setup(t);
  assert.match(await graph.find('--dir /etc'), new RegExp(`-- --dir /etc ${cwd.replaceAll('\\', '\\\\')}$`));
  await assert.rejects(graph.skeleton('../secrets.ts'), /project-relative/);
  const huge = await graph.find('HUGE');
  assert.equal(huge.length, 6000);
  assert.ok(huge.endsWith('x… (truncated)'));
  const fit = await graph.find('FIT');
  assert.equal(fit.length, 6000);
  assert.ok(fit.endsWith('x'), 'an answer at the limit is whole');
  await assert.rejects(graph.find('BOOM'), { message: '✗ no symbol "BOOM" in the graph — check spelling' }, 'a teammate is never told to index the project itself');
  await assert.rejects(graph.find('MUTE'), /Command failed/);
});

async function connected(spool: string, cwd: string, graph: CodeGraph | undefined) {
  const view = applyTeamUpdate(undefined, { kind: 'start', goal: 'Explore', members: ['codex', 'hermes'] })!;
  const memory = new RoomMemory(spool, cwd);
  const ws = new TeamWorkspace(view, (update: TeamUpdate) => { applyTeamUpdate(view, update); }, () => {}, { maxTurns: 4 }, { memory, run: 'r', graph });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = memberServer('hermes', ws);
  await server.connect(serverSide);
  const client = new Client({ name: 'graph-test', version: '1' });
  await client.connect(clientSide);
  const close = async () => { await client.close(); await server.close(); memory.close(); };
  return { client, close };
}

test('teammates reach the shared code graph through the team MCP tools, and only when graft is there', async t => {
  const { spool, cwd, graph } = setup(t);
  const { client, close } = await connected(spool, cwd, graph);
  assert.match(client.getInstructions() ?? '', /code_find, code_callers and code_skeleton/);
  const reply = await client.callTool({ name: 'code_find', arguments: { query: 'parse the board' } });
  const { answer } = JSON.parse((reply.content as { text: string }[])[0]!.text);
  assert.equal(answer, `graft --dir ${graph.dir} ask --source -n 8 -- parse the board ${cwd}`);
  const callers = await client.callTool({ name: 'code_callers', arguments: { symbol: 'run', direction: 'out', depth: 'all' } });
  assert.match((callers.content as { text: string }[])[0]!.text, /callers --direction out --depth all/);
  const skeleton = await client.callTool({ name: 'code_skeleton', arguments: { file: 'src/a.ts' } });
  assert.match((skeleton.content as { text: string }[])[0]!.text, /skeleton -- src\/a.ts/);
  const plain = await connected(join(spool, 'other'), cwd, undefined);
  const names = (await plain.client.listTools()).tools.map(tool => tool.name);
  await plain.close();
  await close();
  assert.equal(names.includes('code_find'), false);
  assert.equal(names.includes('memory_search'), true);
});

test('a query during a long first indexing says so instead of holding the teammate, and works once it is done', async t => {
  const { spool, cwd } = setup(t);
  process.env.FAKE_GRAFT_BUILD_MS = '1500';
  t.after(() => { delete process.env.FAKE_GRAFT_BUILD_MS; });
  const graph = CodeGraph.open(spool, cwd, fake, 50)!;
  await assert.rejects(graph.find('early'), /still being indexed/);
  await graph.build();
  assert.match(await graph.find('later'), /-- later/);
});

test('a failed indexing still lets graft answer from what it has', async t => {
  const { graph } = setup(t);
  process.env.FAKE_GRAFT_BUILD_FAILS = '1';
  t.after(() => { delete process.env.FAKE_GRAFT_BUILD_FAILS; });
  assert.match(await graph.find('anyway'), /-- anyway/);
});

test('closing the code graph stops graft processes still running, so none outlives the run', async t => {
  const { graph } = setup(t);
  await graph.build();
  const slow = graph.find('SLOW');
  await new Promise(resolve => setTimeout(resolve, 300));
  await graph.close();
  await assert.rejects(slow);
});
