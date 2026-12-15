import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addUsage, antigravityUsage, claudeUsage, codexUsage, openCodeUsage, usageText } from '../src/team/usage.ts';
import { usageFigures } from '../shared/team.ts';

// Recorded from `claude --print --output-format stream-json --verbose --model haiku` (Claude Code 2.1.345).
const CLAUDE_RESULT = {
  type: 'result', total_cost_usd: 0.01410526,
  usage: {
    input_tokens: 2, cache_creation_input_tokens: 68690, cache_read_input_tokens: 23446, output_tokens: 4,
    cache_creation: { ephemeral_1h_input_tokens: 68690, ephemeral_5m_input_tokens: 0 },
  },
  modelUsage: { 'claude-haiku-5-5': { inputTokens: 1208, outputTokens: 24, costUSD: 0.01410526 } },
};
// Recorded from `codex exec --json` (codex-cli 0.169.0).
const CODEX_DONE = { type: 'turn.completed', usage: { input_tokens: 33636, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 5, reasoning_output_tokens: 0 } };

test('claudeUsage counts every prompt token, the cached share, the cost, the 1 h cache TTL and the model that ran', () => {
  assert.deepEqual(claudeUsage(CLAUDE_RESULT), {
    input: 92138, cached: 23446, cacheWrite: 68690, output: 4, costUsd: 0.01410526, ttlMs: 3_600_000, model: 'claude-haiku-5-5',
  });
  const fiveMinutes = { ...CLAUDE_RESULT, usage: { ...CLAUDE_RESULT.usage, cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 9 } } };
  assert.equal(claudeUsage(fiveMinutes)?.ttlMs, 300_000);
  assert.equal(claudeUsage({ type: 'assistant' }), undefined);
  assert.equal(claudeUsage({ type: 'result' }), undefined);
});

test('codexUsage reads turn.completed, whose input already includes the cached tokens', () => {
  assert.deepEqual(codexUsage(CODEX_DONE), { input: 33636, cached: 0, cacheWrite: 0, output: 5 });
  assert.deepEqual(codexUsage({ type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 7 } }),
    { input: 100, cached: 80, cacheWrite: 0, output: 7 });
  assert.equal(codexUsage({ type: 'item.completed' }), undefined);
});

test('openCodeUsage reads a step_finish part: input excludes the cache, so the cache is added back', () => {
  const event = { type: 'step_finish', part: { cost: 0.002, tokens: { input: 10, output: 3, reasoning: 0, cache: { read: 90, write: 5 } } } };
  assert.deepEqual(openCodeUsage(event), { input: 105, cached: 90, cacheWrite: 5, output: 3, costUsd: 0.002 });
  assert.equal(openCodeUsage({ type: 'text' }), undefined);
});

test('addUsage sums turns, keeps the cost only when known, and a missing side is no usage', () => {
  const a = { input: 100, cached: 50, cacheWrite: 10, output: 5, costUsd: 0.5 };
  assert.deepEqual(addUsage(a, { input: 10, cached: 0, cacheWrite: 0, output: 1, costUsd: 0.25 }), { input: 110, cached: 50, cacheWrite: 10, output: 6, costUsd: 0.75 });
  assert.deepEqual(addUsage(a, { input: 10, cached: 0, cacheWrite: 0, output: 1 }), { input: 110, cached: 50, cacheWrite: 10, output: 6, costUsd: 0.5 });
  assert.deepEqual(addUsage({ input: 1, cached: 0, cacheWrite: 0, output: 1 }, { input: 1, cached: 0, cacheWrite: 0, output: 1 }), { input: 2, cached: 0, cacheWrite: 0, output: 2 });
  assert.deepEqual(addUsage(undefined, a), a);
  assert.deepEqual(addUsage(a, undefined), a);
  assert.equal(addUsage(undefined, undefined), undefined);
});

test('usage figures and usageText summarise a member', () => {
  assert.equal(usageFigures({ input: 0, cached: 0, cacheWrite: 0, output: 0 }).cached, 0);
  assert.equal(usageFigures({ input: 200, cached: 150, cacheWrite: 0, output: 0 }).cached, 75);
  assert.equal(usageText({ input: 92138, cached: 23446, cacheWrite: 68690, output: 4, costUsd: 0.01410526 }), '92.1k in (25% cached) · 4 out · $0.0141');
  assert.equal(usageText({ input: 950, cached: 0, cacheWrite: 0, output: 1500 }), '950 in (0% cached) · 1.5k out');
  assert.equal(usageText({ input: 2_500_000, cached: 2_000_000, cacheWrite: 0, output: 0, costUsd: 3.5 }), '2.5M in (80% cached) · 0 out · $3.50');
});

test('malformed usage fields count as zero, and events without usage report none', () => {
  const event = (usage: unknown) => ({ type: 'result', usage, modelUsage: null });
  assert.deepEqual(claudeUsage(event({ input_tokens: '5', cache_read_input_tokens: Infinity, cache_creation_input_tokens: -3, output_tokens: NaN, cache_creation: null })),
    { input: 0, cached: 0, cacheWrite: 0, output: 0, ttlMs: 300_000 });
  assert.equal(claudeUsage(event({ input_tokens: 1, cache_creation: { ephemeral_1h_input_tokens: 1 } }))?.ttlMs, 3_600_000);
  assert.equal(codexUsage({ type: 'turn.completed' }), undefined);
  assert.equal(codexUsage({ type: 'item.completed', usage: { input_tokens: 1 } }), undefined);
  const priced = { input: 1, cached: 0, cacheWrite: 0, output: 1, costUsd: 0.25 };
  const unpriced = { input: 1, cached: 0, cacheWrite: 0, output: 1 };
  assert.equal(addUsage(priced, unpriced)?.costUsd, 0.25);
  assert.equal(addUsage(unpriced, priced)?.costUsd, 0.25);
});

test('the turn model is the one that cost the most, not a helper model Claude Code also called', () => {
  const event = {
    type: 'result', usage: { input_tokens: 10, output_tokens: 10 },
    modelUsage: {
      'claude-haiku-5-5': { inputTokens: 900, outputTokens: 30, costUSD: 0.002 },
      'claude-sonnet-5-5': { inputTokens: 5000, outputTokens: 480, costUSD: 0.41 },
      broken: null,
    },
  };
  assert.equal(claudeUsage(event)?.model, 'claude-sonnet-5-5');
});

// Recorded from `agy -p … --output-format stream-json` (Antigravity CLI 1.5.30): total is input + output, so thinking is
// part of the output, and turns with more cache reads than input show that the cache reads are not part of the input.
test('antigravityUsage reads the result event, adding the cache reads to the input and leaving thinking inside the output', () => {
  const usage = { input_tokens: 79591, output_tokens: 811, thinking_tokens: 594, cache_read_tokens: 71625, total_tokens: 80402 };
  assert.deepEqual(antigravityUsage({ event: 'result', result: { status: 'SUCCESS', usage } }), { input: 151216, cached: 71625, cacheWrite: 0, output: 811 });
  assert.equal(antigravityUsage({ event: 'step_update', step_update: { usage } }), undefined);
  assert.equal(antigravityUsage({ event: 'result', result: { status: 'SUCCESS' } }), undefined);
});
