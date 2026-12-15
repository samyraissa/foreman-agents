import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { TeamUpdate } from '../shared/team.ts';
import { Headroom } from '../src/team/headroom.ts';
import { memberServer } from '../src/team/mcp.ts';
import { RoomMemory } from '../src/team/memory.ts';
import { applyTeamUpdate } from '../src/team/state.ts';
import { TeamWorkspace } from '../src/team/workspace.ts';

const fake = [process.execPath, join(import.meta.dirname, 'fixtures', 'fake-headroom.mjs')];

test('large outputs come back compressed with a hash to retrieve the original; small or barely smaller ones stay as they are', async t => {
  const headroom = Headroom.start(fake, 1000)!;
  assert.equal(await headroom.ready, true);
  t.after(() => headroom.close());
  assert.equal(await headroom.shrink('short'), 'short');
  const big = 'x'.repeat(5000);
  const shrunk = await headroom.shrink(big);
  assert.equal(shrunk, `${'x'.repeat(100)}\n[Compressed by Headroom: call headroom_retrieve with hash=h1 for the original.]`);
  assert.equal(JSON.parse(await headroom.retrieve('h1')).original_content, big);
  const barely = 'BARELY' + 'y'.repeat(5000);
  assert.equal(await headroom.shrink(barely), barely);
  for (const reply of ['NOHASH', 'NOTEXT']) assert.equal(await headroom.shrink(reply.padEnd(5000, 'z')), reply.padEnd(5000, 'z'));
  assert.match(await headroom.shrink('a'.repeat(1000)), /Compressed by Headroom/, 'the threshold itself is compressed');
});

test('a Headroom that is missing, cannot start or hangs leaves outputs as they are and never holds the team up', { timeout: 20_000 }, async () => {
  const big = 'x'.repeat(5000);
  assert.equal(Headroom.start(undefined), undefined);
  const broken = Headroom.start([join(tmpdir(), 'no-such-headroom-binary')], 1000)!;
  assert.equal(await broken.ready, false);
  assert.equal(await broken.shrink(big), big);
  await broken.close();
  const hung = Headroom.start([process.execPath, '-e', 'setInterval(() => {}, 1000)'], 1000)!;
  assert.equal(await hung.shrink(big), big, 'not ready yet: the output goes out whole at once');
  await hung.close();
  assert.equal(await hung.ready, false);
});

test('a compression that gets stuck gives the output back whole after its time limit', { timeout: 10_000 }, async t => {
  const headroom = Headroom.start(fake, 1000, 100)!;
  t.after(() => headroom.close());
  await headroom.ready;
  const stuck = 'STUCK'.padEnd(5000, 'z');
  assert.equal(await headroom.shrink(stuck), stuck);
});

test('team tool outputs past the threshold reach teammates compressed, and headroom_retrieve returns the original', async t => {
  const spool = mkdtempSync(join(tmpdir(), 'fv-headroom-mcp-'));
  const headroom = Headroom.start(fake, 300)!;
  await headroom.ready;
  const view = applyTeamUpdate(undefined, { kind: 'start', goal: 'Compress', members: ['codex', 'hermes'] })!;
  const memory = new RoomMemory(spool, spool);
  const ws = new TeamWorkspace(view, (update: TeamUpdate) => { applyTeamUpdate(view, update); }, () => {}, { maxTurns: 4 }, { memory, run: 'r', headroom });
  for (let i = 0; i < 5; i++) ws.send('codex', 'hermes', `Progress note ${i} `.repeat(10));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = memberServer('hermes', ws);
  await server.connect(serverSide);
  const client = new Client({ name: 'headroom-test', version: '1' });
  await client.connect(clientSide);
  try {
    const status = (await client.callTool({ name: 'status', arguments: {} })).content as { text: string }[];
    const hash = /hash=(\w+)/.exec(status[0]!.text)?.[1];
    assert.ok(hash, status[0]!.text);
    const original = (await client.callTool({ name: 'headroom_retrieve', arguments: { hash } })).content as { text: string }[];
    assert.match(JSON.parse(JSON.parse(original[0]!.text).original).original_content, /Progress note 4/);
  } finally {
    await client.close(); await server.close(); memory.close(); await headroom.close();
    rmSync(spool, { recursive: true, force: true });
  }
});
