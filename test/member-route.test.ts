import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestStateText, routeText, setLang, usageLine } from '../web/src/logic/i18n.ts';

const usage = { input: 92138, cached: 23446, cacheWrite: 68690, output: 4, costUsd: 0.01410526 };

test('a route tag shows the tier, the model or effort, and why the router chose it, in the chosen language', t => {
  t.after(() => setLang('en'));
  setLang('en');
  assert.equal(routeText({ tier: 'deep', reason: 'plan', model: 'claude-opus-x' }), 'Deep · claude-opus-x · reason: plan the squad');
  assert.equal(routeText({ tier: 'deep', reason: 'plan', effort: 'high' }), 'Deep · default model, high effort · reason: plan the squad');
  assert.equal(routeText({ tier: 'standard', reason: 'request', requests: ['review', 'analysis'], model: 'sonnet', kept: true }),
    'Standard · sonnet · reason: Review + Analysis request; kept sonnet to reuse its warm prompt cache');
  assert.equal(routeText({ tier: 'light', reason: 'inbox', model: 'm', fixed: true }), 'Light · m · reason: inbox follow-up; model fixed by flag');
  setLang('pt-BR');
  assert.equal(routeText({ tier: 'deep', reason: 'plan', effort: 'high' }), 'Profundo · modelo padrão, esforço alto · motivo: planejar a squad');
  assert.equal(routeText({ tier: 'light', reason: 'inbox', kept: true }),
    'Leve · modelo padrão · motivo: responder o inbox; manteve modelo padrão para reaproveitar o cache de prompt');
});

test('a run recorded before reasons had codes still shows its tag, with the reason as it was written', () => {
  const old = { tier: 'deep', model: 'opus', reason: 'plan the squad; kept' } as unknown as Parameters<typeof routeText>[0];
  assert.equal(routeText(old), 'Deep · opus · reason: plan the squad; kept');
});

test('a usage line shows tokens, the cached share and the cost when known', t => {
  t.after(() => setLang('en'));
  setLang('en');
  assert.equal(usageLine(usage), '92.1k in (25% cached) · 4 out · $0.0141');
  assert.equal(usageLine({ ...usage, costUsd: undefined }), '92.1k in (25% cached) · 4 out');
  setLang('pt-BR');
  assert.equal(usageLine(usage), '92.1k de entrada (25% do cache) · 4 de saída · $0.0141');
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
