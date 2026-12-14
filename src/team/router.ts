import { TIERS, type Harness, type MemberRoute, type RequestKind, type Tier, type TokenUsage } from '../../shared/team.ts';

/** What the run knows about a member's next turn, before it starts. */
export interface TurnSignal {
  initial: boolean;
  coordinator: boolean;
  planPublished: boolean;
  ownsOpenTask: boolean;
  requests: RequestKind[];
  warRoom: boolean;
  concerns: boolean;
}

export interface Route extends MemberRoute { args: string[] }
/** A turn's usage plus how long the provider keeps its prompt cache (Claude Code reports 5 min or 1 h). */
export type TurnUsage = TokenUsage & { ttlMs?: number };
export type TierModels = Partial<Record<Tier, string>>;

export interface RouterOptions {
  /** false: no tier routing; only fixed models are passed (the behaviour before the router). */
  enabled?: boolean;
  /** --<harness>-model: one model for every turn of that harness. */
  fixed?: Partial<Record<Harness, string>>;
  /** --<harness>-models: a model per tier, merged over the defaults. */
  models?: Partial<Record<Harness, TierModels>>;
  now?: () => number;
}

const RANK: Record<Tier, number> = { light: 0, standard: 1, deep: 2 };
// Claude Code resolves these aliases to the current Opus, Sonnet and Haiku.
const DEFAULT_MODELS: Partial<Record<Harness, TierModels>> = { claude: { light: 'haiku', standard: 'sonnet', deep: 'opus' } };
// Codex keeps the user's configured model and spends reasoning by tier; the effort is not part of the cached prompt.
const CODEX_EFFORT: Record<Tier, string> = { light: 'low', standard: 'medium', deep: 'high' };
const DEFAULT_TTL_MS = 5 * 60_000;

const route = (tier: Tier, reason: string) => ({ tier, reason });

function coordinatorTier(s: TurnSignal) {
  if (s.warRoom) return route('deep', 'resolve the war room');
  if (s.concerns) return route('deep', 'reconcile plan concerns');
  if (!s.planPublished) return route('deep', 'plan the squad');
}

/** Quality first: reasoning-heavy turns get the deep tier, building and reviewing standard, and only pure inbox follow-ups light. */
export function classifyTurn(s: TurnSignal): { tier: Tier; reason: string } {
  const lead = s.coordinator ? coordinatorTier(s) : undefined;
  if (lead) return lead;
  if (s.requests.includes('brainstorm')) return route('deep', 'brainstorm request');
  if (s.requests.length) return route('standard', `${[...new Set(s.requests)].join(' + ')} request`);
  if (s.initial) return route('standard', 'first turn: claim and build');
  if (s.warRoom) return route('standard', 'war room note');
  if (s.ownsOpenTask) return route('standard', 'continue its claimed task');
  if (s.coordinator) return route('standard', 'integrate results');
  return route('light', 'inbox follow-up');
}

interface Warm { route: Route; at: number; ttlMs: number }

export class ModelRouter {
  private readonly enabled: boolean;
  private readonly fixed: Partial<Record<Harness, string>>;
  private readonly models: Partial<Record<Harness, TierModels>>;
  private readonly now: () => number;
  private readonly warm = new Map<Harness, Warm>();

  constructor(options: RouterOptions) {
    this.enabled = options.enabled ?? true;
    this.fixed = options.fixed ?? {};
    this.now = options.now ?? Date.now;
    this.models = { ...DEFAULT_MODELS };
    for (const [member, tiers] of Object.entries(options.models ?? {}) as [Harness, TierModels][]) {
      this.models[member] = { ...this.models[member], ...tiers };
    }
  }

  pick(member: Harness, signal: TurnSignal): Route {
    const { tier, reason } = classifyTurn(signal);
    const chosen = this.build(member, tier, reason);
    return this.keepWarm(member, chosen) ?? chosen;
  }

  /** Remember the model a finished turn ran on and how long its prompt cache stays warm. */
  settle(member: Harness, route: Route, usage?: TurnUsage) {
    this.warm.set(member, { route, at: this.now(), ttlMs: usage?.ttlMs ?? DEFAULT_TTL_MS });
  }

  /** A failed turn leaves no session to resume, so there is no cache to protect. */
  forget(member: Harness) {
    this.warm.delete(member);
  }

  private build(member: Harness, tier: Tier, reason: string): Route {
    const fixed = this.fixed[member];
    const model = fixed ?? (this.enabled ? this.models[member]?.[tier] : undefined);
    const effort = this.enabled && member === 'codex' ? ['-c', `model_reasoning_effort="${CODEX_EFFORT[tier]}"`] : [];
    const why = fixed ? `${reason}; model fixed by --${member}-model` : reason;
    return { tier, model, reason: why, args: [...(model ? ['--model', model] : []), ...effort] };
  }

  /**
   * Switching model drops the session's prompt cache. While it is warm, a cached read on the stronger model
   * (about 0.1× its input price) costs less than re-reading the whole context uncached on a cheaper one,
   * so a downgrade waits for the cache to expire. Upgrades always happen: quality comes first.
   */
  private keepWarm(member: Harness, chosen: Route): Route | undefined {
    const last = this.warm.get(member);
    if (!last || last.route.model === chosen.model || RANK[chosen.tier] >= RANK[last.route.tier]) return;
    if (this.now() - last.at >= last.ttlMs) return;
    const reason = `${chosen.reason}; kept ${last.route.model ?? 'the default model'} to reuse its warm prompt cache`;
    return { ...last.route, reason };
  }
}

/** Parses --<harness>-models "light=MODEL,standard=MODEL,deep=MODEL" (any subset). */
export function parseTierModels(value: string | undefined): TierModels | undefined {
  if (value === undefined) return;
  const usage = new Error('use light=MODEL,standard=MODEL,deep=MODEL (any of them, comma separated)');
  const models: TierModels = {};
  for (const part of value.split(',')) {
    const [tier, model, extra] = part.trim().split('=');
    const known = TIERS.find(name => name === tier);
    if (!known || !model || extra !== undefined || /\s/.test(model) || models[known]) throw usage;
    models[known] = model;
  }
  return models;
}
