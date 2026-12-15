export const HARNESSES = ['codex', 'opencode', 'claude', 'antigravity', 'hermes'] as const;
export type Harness = typeof HARNESSES[number];
export type MemberStatus = 'queued' | 'working' | 'idle' | 'done' | 'failed';

/** How much model a turn gets: light for inbox follow-ups, standard for building and reviewing, deep for planning and synthesis. */
export const TIERS = ['light', 'standard', 'deep'] as const;
export type Tier = typeof TIERS[number];

/** Tokens a member's turns used. input counts every prompt token, cached the part read from the provider's prompt cache. */
export interface TokenUsage { input: number; cached: number; cacheWrite: number; output: number; costUsd?: number }

const tokenCount = (n: number) => (n < 1000 ? String(n) : n < 1_000_000 ? `${(n / 1000).toFixed(1)}k` : `${(n / 1_000_000).toFixed(1)}M`);

/** Display figures for token usage: compact counts, the cached share of input in percent, and cost when known. */
export function usageFigures(u: TokenUsage) {
  return {
    input: tokenCount(u.input),
    cached: u.input ? Math.round((u.cached / u.input) * 100) : 0,
    output: tokenCount(u.output),
    cost: u.costUsd === undefined ? '' : `$${u.costUsd.toFixed(u.costUsd >= 1 ? 2 : 4)}`,
  };
}

export const EFFORTS = ['low', 'medium', 'high'] as const;
export type Effort = typeof EFFORTS[number];

/** Why the router gave a turn its tier. The dashboard and the CLI word it; request carries the request kinds. */
export const ROUTE_REASONS = ['warRoom', 'concerns', 'plan', 'brainstorm', 'request', 'firstTurn', 'warRoomNote', 'ownTask', 'integrate', 'inbox'] as const;
export type RouteReason = typeof ROUTE_REASONS[number];

/**
 * The model the router picked for a turn, and why. model is undefined when the harness keeps its own default;
 * effort is the reasoning effort it gets instead. fixed: a --<harness>-model flag chose the model;
 * kept: a stronger model stayed on to reuse its warm prompt cache.
 */
export interface MemberRoute {
  tier: Tier;
  model?: string;
  effort?: Effort;
  reason: RouteReason;
  requests?: RequestKind[];
  fixed?: true;
  kept?: true;
}

/** The member's current route, as a spreadable field: a task or request worked in that turn records it. */
export function routeOf(view: { members: TeamMember[] }, id: Harness): { route?: MemberRoute } {
  const route = view.members.find(member => member.id === id)?.route;
  return route ? { route } : {};
}

export interface TeamMember {
  id: Harness;
  status: MemberStatus;
  turns: number;
  output: string;
  interrupted?: true;
  route?: MemberRoute;
  usage?: TokenUsage;
}

export interface TeamMessage {
  id: number;
  at: number;
  from: Harness;
  to: Harness | 'all';
  text: string;
}

export interface TeamTask {
  id: string;
  title: string;
  files: string[];
  owner: Harness | null;
  status: 'open' | 'claimed' | 'done' | 'cancelled';
  result: string;
  acceptance?: string;
  after?: string[];
  verification?: string;
  progress?: string;
  updated_at?: number;
  /** The model route of the turn that last claimed, updated or finished it. */
  route?: MemberRoute;
}

export const REQUEST_KINDS = ['analysis', 'brainstorm', 'review', 'delegate'] as const;
export type RequestKind = typeof REQUEST_KINDS[number];
export type RequestStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface TeamRequest {
  id: string;
  from: Harness;
  to: Harness;
  kind: RequestKind;
  brief: string;
  files: string[];
  status: RequestStatus;
  result: string;
  verification?: string;
  /** Set when the result was reused from an earlier identical request on unchanged files. */
  cachedFrom?: string;
  /** The model route of the turn that answered it. */
  route?: MemberRoute;
}

export const CONSENSUS_STATUSES = ['agreed', 'concern'] as const;
export type ConsensusStatus = typeof CONSENSUS_STATUSES[number];

export interface PlanConsensus {
  member: Harness;
  status: ConsensusStatus;
  note?: string;
  at: number;
}

export interface TeamPlan {
  author: Harness;
  approach: string;
  success: string;
  brainstorm_ids: string[];
  risks?: string;
  revision?: number;
  revision_reason?: string;
  war_room_id?: string;
  consensus?: PlanConsensus[];
}

export type InterferenceKind = 'direct_overlap' | 'dependency' | 'shared_area';

export interface TaskInterference {
  kind: InterferenceKind;
  tasks: [string, string];
  titles: [string, string];
  owners: [Harness | null, Harness | null];
  files: string[];
}

export const WAR_ROOM_REASONS = ['blocker', 'conflict', 'incident', 'decision'] as const;
export type WarRoomReason = typeof WAR_ROOM_REASONS[number];
export type WarRoomStatus = 'open' | 'resolved';

export interface WarRoomNote {
  from: Harness;
  stance: string;
  proposal: string;
  at: number;
}

export interface TeamWarRoom {
  id: string;
  topic: string;
  reason: WarRoomReason;
  opened_by: Harness;
  status: WarRoomStatus;
  files: string[];
  task_ids: string[];
  notes: WarRoomNote[];
  decision?: string;
  resolved_by?: Harness;
  opened_at: number;
  resolved_at?: number;
}

export interface SquadView {
  coordinator: Harness;
  plan?: TeamPlan;
  war_rooms?: TeamWarRoom[];
}

export type TeamDialogueRef =
  | { kind: 'message'; id: number }
  | { kind: 'request' | 'reply'; id: string }
  | { kind: 'consensus'; member: Harness; status: ConsensusStatus; revision: number }
  | { kind: 'war_room'; id: string; event: 'open' | 'note' | 'resolve'; actor: Harness; noteIndex?: number };

export interface TeamView {
  goal: string;
  members: TeamMember[];
  messages: TeamMessage[];
  tasks: TeamTask[];
  requests?: TeamRequest[];
  dialogue?: TeamDialogueRef[];
  squad?: SquadView;
}

export type TeamUpdate =
  | { kind: 'start'; goal: string; members: Harness[]; coordinator?: Harness }
  | { kind: 'plan'; plan: TeamPlan }
  | { kind: 'consensus'; consensus: PlanConsensus; revision: number }
  | { kind: 'war_room'; war_room: TeamWarRoom; event: 'open' | 'note' | 'resolve'; actor: Harness }
  | { kind: 'member'; member: TeamMember }
  | { kind: 'message'; message: TeamMessage }
  | { kind: 'task'; task: TeamTask }
  | { kind: 'request'; request: TeamRequest; reply?: true } // explicit response from the assignee, including a reported blocker
  | { kind: 'pulse' };

function normPath(path: string): string {
  return path.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();
}

function parentDir(path: string): string {
  const clean = path.replaceAll('\\', '/').replace(/\/$/, '');
  const idx = clean.lastIndexOf('/');
  return idx > 0 ? clean.slice(0, idx) : '';
}

function pathTouches(a: string, b: string): boolean {
  const left = normPath(a), right = normPath(b);
  return left === right || left.startsWith(right + '/') || right.startsWith(left + '/');
}

/** Detect active task pairs that interfere via overlapping files, dependencies, or shared directories. */
export function detectInterferences(tasks: TeamTask[]): TaskInterference[] {
  const active = tasks.filter(task => task.status === 'open' || task.status === 'claimed');
  const out: TaskInterference[] = [];
  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      const overlapping = [...new Set([
        ...a.files.filter(fa => b.files.some(fb => pathTouches(fa, fb))),
        ...b.files.filter(fb => a.files.some(fa => pathTouches(fa, fb))),
      ])];
      if (overlapping.length) {
        out.push({ kind: 'direct_overlap', tasks: [a.id, b.id], titles: [a.title, b.title], owners: [a.owner, b.owner], files: overlapping });
        continue;
      }
      if (b.after?.includes(a.id) || a.after?.includes(b.id)) {
        out.push({ kind: 'dependency', tasks: [a.id, b.id], titles: [a.title, b.title], owners: [a.owner, b.owner], files: [] });
        continue;
      }
      const dirsA = new Map<string, string>();
      for (const file of a.files) {
        const dir = parentDir(file);
        if (dir) dirsA.set(normPath(dir), dir);
      }
      const sharedDirs: string[] = [];
      for (const file of b.files) {
        const dir = parentDir(file);
        if (!dir) continue;
        const match = dirsA.get(normPath(dir));
        if (match && !sharedDirs.includes(match)) sharedDirs.push(match);
      }
      if (sharedDirs.length) {
        out.push({ kind: 'shared_area', tasks: [a.id, b.id], titles: [a.title, b.title], owners: [a.owner, b.owner], files: sharedDirs });
      }
    }
  }
  return out;
}
