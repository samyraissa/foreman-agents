import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { efficiencyGuide, rtkInstalled } from '../src/team/efficiency.ts';
import { teamHelpers } from '../src/team/cli.ts';
import { runTeam } from '../src/team/run.ts';

test('the efficiency guide asks every teammate to work lean, and to pipe shell output through rtk when it is installed', () => {
  assert.match(efficiencyGuide(false), /smallest complete change/);
  assert.doesNotMatch(efficiencyGuide(false), /rtk/);
  assert.match(efficiencyGuide(true), /rtk git status/);
});

test('rtk is found on PATH as rtk or rtk.exe', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fv-rtk-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(rtkInstalled(dir), false);
  writeFileSync(join(dir, process.platform === 'win32' ? 'rtk.exe' : 'rtk'), '');
  assert.equal(rtkInstalled(dir), true);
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
  const none = await teamHelpers(dir, dir, { graft: undefined, headroom: undefined, rtk: false });
  assert.deepEqual([none.graph, none.headroom, /rtk/.test(none.guide)], [undefined, undefined, false]);
  await none.close();
  const all = await teamHelpers(dir, dir, { graft: fixture('fake-graft.mjs'), headroom: fixture('fake-headroom.mjs'), rtk: true });
  assert.ok(all.graph && all.headroom);
  assert.match(all.guide, /rtk git status/);
  await all.close();
});
