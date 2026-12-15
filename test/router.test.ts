import { applyTeamUpdate } from '../src/team/state.ts';
import { turnSignal } from '../src/team/run.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTurn, ModelRouter, parseTierModels, routeReason, type TurnSignal } from '../src/team/router.ts';

const signal = (over: Partial<TurnSignal> = {}): TurnSignal => ({
  initial: false, coordinator: false, planPublished: true, ownsOpenTask: false, requests: [], warRoom: false, concerns: false, ...over,
});

test('classifyTurn: planning, brainstorms and synthesis are deep; building and reviewing standard; inbox follow-ups light', () => {
  const cases: [Partial<TurnSignal>, string, string][] = [
    [{ initial: true, coordinator: true, planPublished: false }, 'deep', 'plan'],
    [{ coordinator: true, planPublished: false }, 'deep', 'plan'],   // collecting brainstorms to publish the plan
    [{ coordinator: true, warRoom: true }, 'deep', 'warRoom'],
    [{ coordinator: true, concerns: true }, 'deep', 'concerns'],
    [{ requests: ['brainstorm'] }, 'deep', 'brainstorm'],
    [{ requests: ['review', 'brainstorm'] }, 'deep', 'brainstorm'],
    [{ requests: ['review'] }, 'standard', 'request'],
    [{ requests: ['analysis'] }, 'standard', 'request'],
    [{ requests: ['delegate'] }, 'standard', 'request'],
    [{ initial: true }, 'standard', 'firstTurn'],
    [{ warRoom: true }, 'standard', 'warRoomNote'],                  // a teammate's note, not the resolution
    [{ ownsOpenTask: true }, 'standard', 'ownTask'],                 // still building its claimed task
    [{ coordinator: true }, 'standard', 'integrate'],                // integrating after the plan
    [{}, 'light', 'inbox'],
  ];
  for (const [over, tier, reason] of cases) {
    const got = classifyTurn(signal(over));
    assert.deepEqual([got.tier, got.reason], [tier, reason], JSON.stringify(over));
  }
  assert.deepEqual(classifyTurn(signal({ requests: ['review', 'brainstorm'] })), { tier: 'deep', reason: 'brainstorm' });
  assert.deepEqual(classifyTurn(signal({ requests: ['review', 'analysis', 'review'] })), { tier: 'standard', reason: 'request', requests: ['review', 'analysis'] });
  assert.deepEqual(classifyTurn(signal({ coordinator: true, planPublished: false })), { tier: 'deep', reason: 'plan' });
});

test('ModelRouter: Claude Code gets a model per tier, Codex and Antigravity a reasoning effort, OpenCode keeps its default', () => {
  const router = new ModelRouter({});
  const deep = signal({ initial: true, coordinator: true, planPublished: false });
  assert.deepEqual(router.pick('claude', deep).args, ['--model', 'opus']);
  assert.deepEqual(router.pick('claude', signal({ requests: ['review'] })).args, ['--model', 'sonnet']);
  assert.deepEqual(router.pick('claude', signal()).args, ['--model', 'haiku']);
  assert.deepEqual(router.pick('codex', deep).args, ['-c', 'model_reasoning_effort="high"']);
  assert.deepEqual(router.pick('codex', signal()).args, ['-c', 'model_reasoning_effort="low"']);
  assert.deepEqual(router.pick('antigravity', deep).args, ['--effort', 'high']);
  assert.deepEqual(router.pick('antigravity', signal({ requests: ['review'] })).args, ['--effort', 'medium']);
  assert.equal(router.pick('codex', deep).effort, 'high');
  assert.equal(router.pick('claude', deep).effort, undefined);
  const route = router.pick('opencode', deep);
  assert.deepEqual([route.args, route.model, route.effort, route.tier], [[], undefined, undefined, 'deep']);
});

test('ModelRouter: a fixed --<harness>-model wins over the tier, and routing off keeps only fixed models', () => {
  const fixed = new ModelRouter({ fixed: { claude: 'claude-sonnet-5-5' } });
  const route = fixed.pick('claude', signal());
  assert.deepEqual([route.args, route.model, route.tier], [['--model', 'claude-sonnet-5-5'], 'claude-sonnet-5-5', 'light']);
  assert.deepEqual([route.reason, route.fixed], ['inbox', true]);
  const off = new ModelRouter({ enabled: false, fixed: { codex: 'gpt-x' } });
  assert.deepEqual(off.pick('claude', signal({ initial: true, coordinator: true, planPublished: false })).args, []);
  assert.deepEqual(off.pick('codex', signal()).args, ['--model', 'gpt-x']);
});

test('ModelRouter: --<harness>-models routes any harness per tier and falls back to its default for a missing tier', () => {
  const router = new ModelRouter({ models: { opencode: { deep: 'anthropic/claude-opus', light: 'openai/gpt-mini' } } });
  assert.deepEqual(router.pick('opencode', signal({ requests: ['brainstorm'] })).args, ['--model', 'anthropic/claude-opus']);
  assert.deepEqual(router.pick('opencode', signal({ requests: ['review'] })).args, []);
  const codex = new ModelRouter({ models: { codex: { deep: 'gpt-big' } } });
  assert.deepEqual(codex.pick('codex', signal({ requests: ['brainstorm'] })).args, ['--model', 'gpt-big', '-c', 'model_reasoning_effort="high"']);
});

test('ModelRouter: a warm session keeps its stronger model instead of downgrading, so the prompt cache is reused', () => {
  const start = Date.UTC(2026, 0, 1);
  let now = start;
  const router = new ModelRouter({ now: () => now });
  const plan = router.pick('claude', signal({ initial: true, coordinator: true, planPublished: false }));
  router.settle('claude', plan, { input: 90_000, cached: 0, cacheWrite: 90_000, output: 500, ttlMs: 3_600_000 });
  now = start + 10 * 60_000;
  const followUp = router.pick('claude', signal());
  assert.deepEqual([followUp.args, followUp.tier], [['--model', 'opus'], 'deep']);
  assert.deepEqual([followUp.reason, followUp.kept, 'requests' in followUp], ['inbox', true, false]);
  const review = router.pick('claude', signal({ requests: ['review'] }));
  assert.deepEqual([review.model, review.reason, review.requests, review.kept], ['opus', 'request', ['review'], true]);
  now = start + 3_600_000;                                           // the cache expired: a cold start costs the same on any model
  assert.deepEqual(router.pick('claude', signal()).args, ['--model', 'haiku']);
});

test('ModelRouter: a warm default model is kept for a harness with only some tiers configured', () => {
  const router = new ModelRouter({ now: () => 0, models: { opencode: { light: 'small' } } });
  const deep = router.pick('opencode', signal({ requests: ['brainstorm'] }));
  assert.deepEqual(deep.args, []);
  router.settle('opencode', deep);
  const kept = router.pick('opencode', signal());
  assert.deepEqual([kept.args, kept.tier], [[], 'deep']);
  assert.equal(kept.kept, true);
});

test('ModelRouter: quality wins on upgrades, the TTL defaults to five minutes, and a failed turn forgets the session', () => {
  let now = 0;
  const router = new ModelRouter({ now: () => now });
  const light = router.pick('claude', signal());
  router.settle('claude', light, { input: 1000, cached: 0, cacheWrite: 1000, output: 10 });
  assert.deepEqual(router.pick('claude', signal({ requests: ['brainstorm'] })).args, ['--model', 'opus']);
  const deep = router.pick('claude', signal({ requests: ['brainstorm'] }));
  router.settle('claude', deep);
  now = 4 * 60_000;
  assert.equal(router.pick('claude', signal()).tier, 'deep');
  now = 6 * 60_000;
  assert.equal(router.pick('claude', signal()).tier, 'light');
  router.settle('claude', deep, { input: 1, cached: 0, cacheWrite: 0, output: 1 });
  router.forget('claude');
  assert.equal(router.pick('claude', signal()).tier, 'light');
});

test('ModelRouter: an effort-only change keeps the same model, so Codex follows the tier without stickiness', () => {
  let now = 0;
  const router = new ModelRouter({ now: () => now });
  const deep = router.pick('codex', signal({ requests: ['brainstorm'] }));
  router.settle('codex', deep, { input: 50_000, cached: 0, cacheWrite: 0, output: 100 });
  now = 60_000;
  assert.deepEqual(router.pick('codex', signal()).args, ['-c', 'model_reasoning_effort="low"']);
});

test('parseTierModels reads light=…,standard=…,deep=… and rejects anything else', () => {
  assert.deepEqual(parseTierModels('deep=a/b, light=c'), { deep: 'a/b', light: 'c' });
  assert.equal(parseTierModels(undefined), undefined);
  for (const bad of ['', 'huge=x', 'deep=', 'deep', 'deep=a,deep=b', 'deep=a b'])
    assert.throws(() => parseTierModels(bad), /light=|standard=|deep=/, bad);
});

test('a turn signal reads the coordinator, plan, claimed tasks, requests, war room and concerns from the board', () => {
  const view = applyTeamUpdate(undefined, { kind: 'start', goal: 'g', members: ['codex', 'claude'], coordinator: 'codex' }, true)!;
  const member = (id: 'codex' | 'claude', turns = 1) => ({ id, status: 'idle' as const, output: '', turns });
  const idle = { messages: [], requests: [], responses: [] };
  const base = { initial: false, coordinator: false, planPublished: false, ownsOpenTask: false, requests: [], warRoom: false, concerns: false };
  assert.deepEqual(turnSignal(view, member('claude', 0), idle, []), { ...base, initial: true });
  assert.deepEqual(turnSignal(view, member('codex'), idle, []), { ...base, coordinator: true });
  view.squad!.plan = { approach: 'a', success: 's', revision: 1 } as never;
  view.tasks.push(
    { id: 't1', title: 'Mine', owner: 'claude', status: 'claimed', files: [] } as never,
    { id: 't2', title: 'Done', owner: 'codex', status: 'done', files: [] } as never,
    { id: 't3', title: 'Open', status: 'open', files: [] } as never,
  );
  assert.deepEqual(turnSignal(view, member('claude'), idle, []), { ...base, planPublished: true, ownsOpenTask: true });
  assert.equal(turnSignal(view, member('codex'), idle, []).ownsOpenTask, false);
  const busy = { ...idle, warRoom: {} as never, concerns: [{}] as never };
  const review = { kind: 'review' } as never;
  assert.deepEqual(turnSignal(view, member('codex'), busy, [review]), { ...base, coordinator: true, planPublished: true, requests: ['review'], warRoom: true, concerns: true });
  assert.equal(turnSignal(view, member('codex'), { ...idle, concerns: [] }, []).concerns, false);
});

test('routeReason words a route for the CLI, with a fixed model or a kept warm cache', () => {
  assert.equal(routeReason({ tier: 'deep', reason: 'plan' }), 'plan the squad');
  assert.equal(routeReason({ tier: 'standard', reason: 'request', requests: ['review', 'analysis'] }), 'review + analysis request');
  assert.equal(routeReason({ tier: 'light', reason: 'inbox', fixed: true }), 'inbox follow-up; model fixed by flag');
  assert.equal(routeReason({ tier: 'deep', reason: 'inbox', model: 'opus', kept: true }), 'inbox follow-up; kept opus to reuse its warm prompt cache');
  assert.equal(routeReason({ tier: 'deep', reason: 'inbox', kept: true }), 'inbox follow-up; kept the default model to reuse its warm prompt cache');
});
