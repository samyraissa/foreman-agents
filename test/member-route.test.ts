import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memberRouteText, requestStateText, setLang } from '../web/src/logic/i18n.ts';

const member = { id: 'claude' as const, status: 'idle' as const, output: '', turns: 1 };
const usage = { input: 92138, cached: 23446, cacheWrite: 68690, output: 4, costUsd: 0.01410526 };

test('a member line shows its tier, model and usage in the chosen language', t => {
  t.after(() => setLang('en'));
  setLang('en');
  assert.equal(memberRouteText(member), '');
  assert.equal(memberRouteText({ ...member, route: { tier: 'deep', reason: 'plan' } }), 'Deep');
  assert.equal(memberRouteText({ ...member, route: { tier: 'standard', reason: 'build', model: 'claude-sonnet-x' }, usage }),
    'Standard · claude-sonnet-x · 92.1k in (25% cached) · 4 out · $0.0141');
  assert.equal(memberRouteText({ ...member, usage: { ...usage, costUsd: undefined } }), '92.1k in (25% cached) · 4 out');
  setLang('pt-BR');
  assert.equal(memberRouteText({ ...member, route: { tier: 'light', reason: 'reply' }, usage }),
    'Leve · 92.1k de entrada (25% do cache) · 4 de saída · $0.0141');
});

test('a request answered from the cache says so after its state', t => {
  t.after(() => setLang('en'));
  setLang('en');
  const request = { id: 'r2', from: 'claude' as const, to: 'codex' as const, kind: 'analysis' as const, brief: 'b', files: [], status: 'completed' as const, result: 'x' };
  assert.equal(requestStateText('team.state.done', request), 'Done');
  assert.equal(requestStateText('team.state.done', { ...request, cachedFrom: 'r1' }), 'Done · from cache');
  setLang('pt-BR');
  assert.equal(requestStateText('team.state.done', { ...request, cachedFrom: 'r1' }), 'Concluído · do cache');
});
