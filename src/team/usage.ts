import { usageFigures, type TokenUsage } from '../../shared/team.ts';
import type { TurnUsage } from './router.ts';

type Event = Record<string, unknown>;

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const obj = (value: unknown): Event => (value && typeof value === 'object' ? value as Event : {});

/** Claude Code also calls a small model for helper work: the turn ran on the one that cost the most. */
const mainModel = (models: Event) => Object.keys(models).sort((a, b) => num(obj(models[b]).costUSD) - num(obj(models[a]).costUSD))[0];

/** Claude Code's final `result` event: input_tokens leaves out the cache reads and writes, so they are added back. */
export function claudeUsage(event: Event): (TurnUsage & { model?: string }) | undefined {
  if (event.type !== 'result' || !event.usage) return;
  const u = obj(event.usage);
  const cached = num(u.cache_read_input_tokens), cacheWrite = num(u.cache_creation_input_tokens);
  const hour = num(obj(u.cache_creation).ephemeral_1h_input_tokens) > 0;
  const model = mainModel(obj(event.modelUsage));
  return {
    input: num(u.input_tokens) + cached + cacheWrite, cached, cacheWrite, output: num(u.output_tokens),
    ...(typeof event.total_cost_usd === 'number' && { costUsd: event.total_cost_usd }),
    ttlMs: hour ? 3_600_000 : 300_000, ...(model && { model }),
  };
}

/** Codex's `turn.completed`: input_tokens already includes cached_input_tokens. */
export function codexUsage(event: Event): TurnUsage | undefined {
  if (event.type !== 'turn.completed' || !event.usage) return;
  const u = obj(event.usage);
  return { input: num(u.input_tokens), cached: num(u.cached_input_tokens), cacheWrite: num(u.cache_write_input_tokens), output: num(u.output_tokens) };
}

/** OpenCode's `step_finish` part, one per model step; its input leaves out the cache like Anthropic's. */
export function openCodeUsage(event: Event): TurnUsage | undefined {
  if (event.type !== 'step_finish') return;
  const part = obj(event.part), tokens = obj(part.tokens), cache = obj(tokens.cache);
  const cached = num(cache.read), cacheWrite = num(cache.write);
  return {
    input: num(tokens.input) + cached + cacheWrite, cached, cacheWrite, output: num(tokens.output),
    ...(typeof part.cost === 'number' && { costUsd: part.cost }),
  };
}

/** Antigravity's `result` event sums the turn; its input leaves out the cache reads, and its output already counts thinking. */
export function antigravityUsage(event: Event): TurnUsage | undefined {
  const u = obj(obj(event.result).usage);
  if (event.event !== 'result' || !('input_tokens' in u)) return;
  const cached = num(u.cache_read_tokens);
  return { input: num(u.input_tokens) + cached, cached, cacheWrite: 0, output: num(u.output_tokens) };
}

export function addUsage(a: TokenUsage | undefined, b: TokenUsage | undefined): TokenUsage | undefined {
  if (!a || !b) return a ?? b;
  const cost = a.costUsd === undefined && b.costUsd === undefined ? undefined : (a.costUsd ?? 0) + (b.costUsd ?? 0);
  return {
    input: a.input + b.input, cached: a.cached + b.cached, cacheWrite: a.cacheWrite + b.cacheWrite, output: a.output + b.output,
    ...(cost !== undefined && { costUsd: cost }),
  };
}

/** "92.1k in (25% cached) · 4 out · $0.0141" */
export function usageText(u: TokenUsage) {
  const { input, cached, output, cost } = usageFigures(u);
  return `${input} in (${cached}% cached) · ${output} out${cost && ` · ${cost}`}`;
}
