import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { efficiencyGuide } from '../src/team/efficiency.ts';
import { teamHelpers } from '../src/team/cli.ts';
import { runTeam } from '../src/team/run.ts';

test('the efficiency guide asks every teammate to work lean, and to pipe shell output through rtk when it is installed', () => {
  assert.match(efficiencyGuide(false), /smallest complete change/);
  assert.doesNotMatch(efficiencyGuide(false), /rtk/);
  assert.match(efficiencyGuide(true), /rtk git status/);
});

test('a first turn carries the efficiency guide, and later turns do not repeat it', { timeout: 5_000 }, async t => {
  const spoolDir = mkdtempSync(join(tmpdir(), 'fv-guide-'));
  t.after(() => rmSync(spoolDir, { recursive: true, force: true }));
  const prompts: string[] = [];
  await runTeam({
    cwd: spoolDir, spoolDir, goal: 'Stay lean', members: ['codex', 'opencode'], maxTurns: 1, guide: 'GUIDE-LINE',
    async run(turn) {
      prompts.push(turn.prompt);
      throw new Error('stop here');
    },
  });
  assert.equal(prompts.length, 2);
  for (const prompt of prompts) assert.match(prompt, /GUIDE-LINE/);
});

test('the team helpers start the code graph and Headroom when they are there, and close both together', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'fv-helpers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = (name: string) => [process.execPath, join(import.meta.dirname, 'fixtures', name)];
  const none = teamHelpers(dir, dir, { graft: undefined, headroom: undefined, rtk: false });
  assert.deepEqual([none.graph, none.headroom, /rtk/.test(none.guide)], [undefined, undefined, false]);
  assert.equal(none.summary, 'Token savings: none · off: code graph, Headroom, rtk (the doctor command says how to add them)');
  await none.close();
  const all = teamHelpers(dir, dir, { graft: fixture('fake-graft.mjs'), headroom: fixture('fake-headroom.mjs'), rtk: true });
  assert.ok(all.graph && all.headroom);
  assert.match(all.guide, /rtk git status/);
  assert.equal(all.summary, 'Token savings: code graph, Headroom, rtk');
  await all.close();
});

test('a Headroom that does not start is reported once, and closing a healthy one is not', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'fv-helpers-warn-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const warnings: string[] = [];
  t.mock.method(console, 'error', (text: string) => warnings.push(text));
  const broken = teamHelpers(dir, dir, { graft: undefined, headroom: [join(dir, 'nothing')], rtk: false });
  await broken.headroom!.ready;
  await broken.close();
  assert.deepEqual(warnings, ['Headroom did not start, so large outputs are not compressed. Run the doctor command to see why.']);
  const closed = teamHelpers(dir, dir, { graft: undefined, headroom: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], rtk: false });
  await closed.close();
  await closed.headroom!.ready;
  assert.equal(warnings.length, 1);
});
