import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MemberRoute, TeamUpdate } from '../shared/team.ts';
import { applyTeamUpdate } from '../src/team/state.ts';
import { TeamWorkspace } from '../src/team/workspace.ts';

function workspace() {
  const view = applyTeamUpdate(undefined, { kind: 'start', goal: 'Show routes', members: ['codex', 'claude'] })!;
  const record = (event: TeamUpdate) => { applyTeamUpdate(view, event); };
  const ws = new TeamWorkspace(view, record, () => {});
  const route = (id: 'codex' | 'claude', value: MemberRoute) => record({ kind: 'member', member: { id, status: 'working', turns: 1, output: '', route: value } });
  return { ws, route };
}

test('a task carries the route of the turn that claimed, updated or finished it', () => {
  const { ws, route } = workspace();
  const task = ws.create('Fix the parser', ['src/a.ts']);
  const build: MemberRoute = { tier: 'standard', reason: 'firstTurn', effort: 'medium' };
  route('codex', build);
  assert.deepEqual(ws.claim('codex', task.id).route, build);
  const deep: MemberRoute = { tier: 'deep', reason: 'plan', effort: 'high' };
  route('codex', deep);
  assert.deepEqual(ws.updateTask('codex', task.id, 'Half done').task.route, deep);
  route('codex', build);
  assert.deepEqual(ws.finish('codex', task.id, 'Fixed').route, build);
});

test('a request carries the route of the teammate that answered it, and a member without one leaves none', () => {
  const { ws, route } = workspace();
  const review: MemberRoute = { tier: 'standard', reason: 'request', requests: ['review'], model: 'sonnet' };
  const request = ws.requests.open('codex', { kind: 'review', brief: 'Review the parser', files: [], to: 'claude' });
  ws.requests.start([request]);
  route('claude', review);
  assert.deepEqual(ws.requests.finish('claude', request.id, 'completed', 'Looks right').route, review);
  const task = ws.create('Unrouted', ['src/b.ts']);
  assert.equal('route' in ws.claim('claude', task.id), true);
  const plain = ws.create('No router', ['src/c.ts']);
  assert.equal('route' in ws.claim('codex', plain.id), false);
});
