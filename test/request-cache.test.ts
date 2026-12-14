import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TeamUpdate } from '../shared/team.ts';
import { fileFingerprint } from '../src/team/requests.ts';
import { applyTeamUpdate } from '../src/team/state.ts';
import { TeamWorkspace } from '../src/team/workspace.ts';

function workspace(fingerprint: (files: string[]) => string | undefined) {
  const view = applyTeamUpdate(undefined, { kind: 'start', goal: 'Cache answers', members: ['codex', 'opencode', 'claude'] })!;
  const record = (event: TeamUpdate) => { applyTeamUpdate(view, event); };
  return new TeamWorkspace(view, record, () => {}, { maxTurns: 12, fingerprint });
}

function answer(ws: TeamWorkspace, id: string, result = 'The parser is fine') {
  const [request] = ws.requests.start(ws.requests.all.filter(request => request.id === id));
  return ws.requests.finish(request.to, id, 'completed', result);
}

test('a repeated analysis of unchanged files reuses the earlier answer', () => {
  const ws = workspace(() => 'v1');
  const first = ws.requests.open('codex', { kind: 'analysis', brief: 'Explain the parser', files: ['src/b.ts', 'src/a.ts'] });
  answer(ws, first.id);
  const again = ws.requests.open('claude', { kind: 'analysis', brief: '  explain   the PARSER ', files: ['src/a.ts', 'src/b.ts'] });
  assert.equal(again.status, 'completed');
  assert.equal(again.cachedFrom, first.id);
  assert.equal(again.result, 'The parser is fine');
  assert.equal(again.to, first.to);
  assert.deepEqual(ws.requests.queued(first.to), []);
  // The answer came back from open itself, so the next turn does not resend it.
  assert.deepEqual(ws.requests.responses('claude'), []);
});

test('changed files, a changed brief or another kind ask the team again', () => {
  let version = 'v1';
  const ws = workspace(() => version);
  const first = ws.requests.open('codex', { kind: 'review', brief: 'Review the parser', files: ['src/a.ts'] });
  answer(ws, first.id);
  assert.equal(ws.requests.open('claude', { kind: 'analysis', brief: 'Review the parser', files: ['src/a.ts'] }).status, 'queued');
  assert.equal(ws.requests.open('claude', { kind: 'review', brief: 'Review the lexer', files: ['src/a.ts'] }).status, 'queued');
  assert.equal(ws.requests.open('claude', { kind: 'review', brief: 'Review the parser', files: ['src/a.ts', 'src/c.ts'] }).status, 'queued');
  version = 'v2';
  assert.equal(ws.requests.open('claude', { kind: 'review', brief: 'Review the parser', files: ['src/a.ts'] }).status, 'queued');
});

test('only finished answers about files that stayed unchanged are cached', () => {
  let version = 'v1';
  const ws = workspace(() => version);
  const input = { kind: 'analysis' as const, brief: 'Explain the parser', files: ['src/a.ts'] };
  const edited = ws.requests.open('codex', input);
  version = 'v2';
  answer(ws, edited.id);
  assert.equal(ws.requests.open('claude', input).status, 'queued');

  const failed = workspace(() => 'v1');
  const request = failed.requests.open('codex', input);
  const [running] = failed.requests.start([request]);
  failed.requests.finish(running.to, request.id, 'failed', 'Could not read it');
  assert.equal(failed.requests.open('claude', input).status, 'queued');
});

test('directed, write, brainstorm, file-less and unfingerprinted requests are never cached', () => {
  const ws = workspace(files => files.includes('src') ? undefined : 'v1');
  const cases = [
    { kind: 'analysis' as const, brief: 'Directed', files: ['src/a.ts'], to: 'opencode' as const },
    { kind: 'brainstorm' as const, brief: 'Ideas', files: ['src/a.ts'] },
    { kind: 'analysis' as const, brief: 'No files', files: [] },
    { kind: 'analysis' as const, brief: 'A folder', files: ['src'] },
  ];
  for (const input of cases) {
    const first = ws.requests.open('codex', input);
    answer(ws, first.id);
    assert.equal(ws.requests.open('codex', input).status, 'queued', input.brief);
  }
});

test('the file fingerprint follows file contents and skips folders and missing files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fa-cache-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src', 'a.ts'), 'one');
  writeFileSync(join(dir, 'b.ts'), 'two');
  const fingerprint = fileFingerprint(dir);
  const before = fingerprint(['src/a.ts', 'b.ts']);
  assert.match(before!, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint(['b.ts', 'src/a.ts']), before);
  writeFileSync(join(dir, 'b.ts'), 'three');
  assert.notEqual(fingerprint(['src/a.ts', 'b.ts']), before);
  assert.equal(fingerprint(['src']), undefined);
  assert.equal(fingerprint(['missing.ts']), undefined);
});
