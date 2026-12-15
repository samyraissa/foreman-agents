import { TIERS, type Effort, type Harness, type MemberRoute, type RequestKind, type RouteReason, type Tier, type TokenUsage } from '../../shared/team.ts';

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
// Codex and Antigravity keep the user's configured model and spend reasoning by tier; the effort is not part of the cached prompt.
const EFFORT: Record<Tier, Effort> = { light: 'low', standard: 'medium', deep: 'high' };
const EFFORT_ARGS: Partial<Record<Harness, (effort: string) => string[]>> = {
  codex: effort => ['-c', `model_reasoning_effort="${effort}"`],
  antigravity: effort => ['--effort', effort],
};
const DEFAULT_TTL_MS = 5 * 60_000;

type Classified = Pick<MemberRoute, 'tier' | 'reason' | 'requests'>;
const route = (tier: Tier, reason: RouteReason): Classified => ({ tier, reason });

function coordinatorTier(s: TurnSignal) {
  if (s.warRoom) return route('deep', 'warRoom');
  if (s.concerns) return route('deep', 'concerns');
  if (!s.planPublished) return route('deep', 'plan');
}

/** Quality first: reasoning-heavy turns get the deep tier, building and reviewing standard, and only pure inbox follow-ups light. */
export function classifyTurn(s: TurnSignal): Classified {
  const lead = s.coordinator ? coordinatorTier(s) : undefined;
  if (lead) return lead;
  if (s.requests.includes('brainstorm')) return route('deep', 'brainstorm');
  if (s.requests.length) return { tier: 'standard', reason: 'request', requests: [...new Set(s.requests)] };
  if (s.initial) return route('standard', 'firstTurn');
  if (s.warRoom) return route('standard', 'warRoomNote');
  if (s.ownsOpenTask) return route('standard', 'ownTask');
  if (s.coordinator) return route('standard', 'integrate');
  return route('light', 'inbox');
}

const REASON_TEXT: Record<RouteReason, string> = {
  warRoom: 'resolve the war room', concerns: 'reconcile plan concerns', plan: 'plan the squad', brainstorm: 'brainstorm request',
  request: 'request', firstTurn: 'first turn: claim and build', warRoomNote: 'war room note', ownTask: 'continue its claimed task',
  integrate: 'integrate results', inbox: 'inbox follow-up',
};

/** The route's reason in English, for the CLI; the dashboard words it in the chosen language. */
export function routeReason(r: MemberRoute) {
  const base = r.requests ? `${r.requests.join(' + ')} request` : REASON_TEXT[r.reason];
  const kept = r.kept && `kept ${r.model ?? 'the default model'} to reuse its warm prompt cache`;
  return [base, r.fixed && 'model fixed by flag', kept].filter(Boolean).join('; ');
}

interface Warm { route: Route; at: number; ttlMs: number }

const modelArgs = (model: string | undefined) => (model ? ['--model', model] : []);
/** Only the fields that are set, so a route compares and serializes without undefined keys. */
const defined = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as Partial<T>;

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
    const chosen = this.build(member, classifyTurn(signal));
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

  private build(member: Harness, classified: Classified): Route {
    const fixed = this.fixed[member];
    const model = fixed ?? this.tierModel(member, classified.tier);
    const effort = this.effort(member, classified.tier);
    const shown = defined({ model, effort: effort?.level, fixed: fixed ? true as const : undefined });
    return { ...classified, ...shown, args: [...modelArgs(model), ...(effort?.args ?? [])] };
  }

  private tierModel(member: Harness, tier: Tier) {
    return this.enabled ? this.models[member]?.[tier] : undefined;
  }

  /** Codex and Antigravity spend reasoning by tier; other harnesses have no effort flag. */
  private effort(member: Harness, tier: Tier) {
    const toArgs = this.enabled ? EFFORT_ARGS[member] : undefined;
    return toArgs && { level: EFFORT[tier], args: toArgs(EFFORT[tier]) };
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
    const { requests: _, ...warm } = last.route;
    return { ...warm, reason: chosen.reason, ...(chosen.requests && { requests: chosen.requests }), kept: true };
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
