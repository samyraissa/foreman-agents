import { randomUUID } from 'node:crypto';
import type {
  ConsensusStatus, Harness, PlanConsensus, TeamPlan, TeamTask, TeamView, TeamWarRoom, WarRoomReason,
} from '../../shared/team.ts';
import { pathsOverlap, projectPaths } from './paths.ts';

export const MAX_WAR_ROOMS = 8;
export const MAX_WAR_ROOM_NOTES = 24;

export interface PlanInput {
  approach: string;
  success: string;
  brainstorm_ids: string[];
  risks?: string;
  revision_reason?: string;
  war_room_id?: string;
}

export interface WarRoomOpenInput {
  topic: string;
  reason: WarRoomReason;
  context: string;
  files: string[];
  task_ids: string[];
}

export interface WarRoomNoteInput {
  id?: string;
  stance: string;
  proposal: string;
}

export interface WarRoomResolveInput {
  id?: string;
  decision: string;
  plan_approach?: string;
  plan_success?: string;
  plan_risks?: string;
}

export interface ConsensusInput {
  status: ConsensusStatus;
  note?: string;
}

export function activeWarRoom(view: TeamView): TeamWarRoom | undefined {
  return view.squad?.war_rooms?.find(room => room.status === 'open');
}

function samePlan(left: TeamPlan, right: Omit<TeamPlan, 'revision' | 'revision_reason' | 'consensus'>) {
  return left.author === right.author
    && left.approach === right.approach
    && left.success === right.success
    && (left.risks ?? undefined) === (right.risks ?? undefined)
    && (left.war_room_id ?? undefined) === (right.war_room_id ?? undefined)
    && JSON.stringify(left.brainstorm_ids) === JSON.stringify(right.brainstorm_ids);
}

export function draftPlan(view: TeamView, author: Harness, input: PlanInput): TeamPlan {
  if (view.squad?.coordinator !== author) throw new Error('Only the squad coordinator can publish the plan');
  const ideas = [...new Set(input.brainstorm_ids)].sort();
  const completed = view.requests?.filter(request => request.kind === 'brainstorm' && request.from === author && request.status === 'completed');
  if (ideas.some(id => !completed?.some(request => request.id === id))) {
    throw new Error('Reference only your completed brainstorm requests');
  }
  if (input.war_room_id) {
    const room = view.squad.war_rooms?.find(entry => entry.id === input.war_room_id);
    if (!room || room.status !== 'resolved') throw new Error('Reference only a resolved war room');
  }
  const base: Omit<TeamPlan, 'revision' | 'revision_reason' | 'consensus'> = {
    author,
    approach: input.approach,
    success: input.success,
    brainstorm_ids: ideas,
    ...(input.risks && { risks: input.risks }),
    ...(input.war_room_id && { war_room_id: input.war_room_id }),
  };
  const current = view.squad.plan;
  if (!current) return { ...base, revision: 1, consensus: [{ member: author, status: 'agreed', at: Date.now() }] };
  if (samePlan(current, base)) return current;
  const linkedNewWarRoom = !!input.war_room_id && input.war_room_id !== current.war_room_id;
  if (!input.revision_reason && !linkedNewWarRoom) {
    throw new Error('The squad already has a plan; provide revision_reason or a resolved war_room_id to revise it');
  }
  return {
    ...base,
    revision: (current.revision ?? 1) + 1,
    ...(input.revision_reason && { revision_reason: input.revision_reason }),
    consensus: [{ member: author, status: 'agreed', at: Date.now() }],
  };
}

export function recordConsensus(view: TeamView, member: Harness, input: ConsensusInput): {
  plan: TeamPlan; consensus: PlanConsensus; changed: boolean;
} {
  const plan = view.squad?.plan;
  if (!plan) throw new Error('Publish the squad plan before recording consensus');
  const existing = plan.consensus?.find(entry => entry.member === member);
  if (existing && existing.status === input.status && (existing.note ?? undefined) === (input.note ?? undefined)) {
    return { plan, consensus: existing, changed: false };
  }
  const consensus: PlanConsensus = {
    member,
    status: input.status,
    ...(input.note && { note: input.note }),
    at: Date.now(),
  };
  const next = [...(plan.consensus ?? []).filter(entry => entry.member !== member), consensus];
  return { plan: { ...plan, consensus: next }, consensus, changed: true };
}

export function consensusSummary(view: TeamView) {
  const plan = view.squad?.plan;
  if (!plan) return undefined;
  const live = view.members.filter(member => member.status !== 'failed').map(member => member.id);
  const votes = new Map((plan.consensus ?? []).map(entry => [entry.member, entry]));
  const agreed = live.filter(id => votes.get(id)?.status === 'agreed');
  const concerns = live.filter(id => votes.get(id)?.status === 'concern');
  const pending = live.filter(id => !votes.has(id));
  return { agreed, concerns, pending, reached: live.length > 0 && agreed.length === live.length };
}

export function assertWorkReady(view: TeamView): void {
  if (view.squad && !view.squad.plan) throw new Error('Publish the squad plan before starting implementation work');
  if (activeWarRoom(view)) throw new Error('Resolve the active war room before starting new implementation work');
}

function taskTitle(title: string): string {
  return title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function dependsOn(tasks: TeamTask[], after: string[], targetId: string, seen = new Set<string>()): boolean {
  for (const id of after) {
    if (id === targetId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const parent = tasks.find(task => task.id === id);
    if (parent?.after?.length && dependsOn(tasks, parent.after, targetId, seen)) return true;
  }
  return false;
}

export function assertTaskCohesive(view: TeamView, title: string, files: string[], after: string[], excludeId?: string): void {
  if (!view.squad) return;
  const normalized = taskTitle(title);
  if (view.tasks.some(task => task.id !== excludeId && task.status !== 'cancelled' && taskTitle(task.title) === normalized)) {
    throw new Error('A task with this title already exists');
  }
  if (after.some(id => view.tasks.find(task => task.id === id)?.status === 'cancelled')) {
    throw new Error('Cannot depend on a cancelled task');
  }
  if (!files.length) return;
  const overlap = view.tasks.find(task =>
    task.id !== excludeId
    && (task.status === 'open' || task.status === 'claimed')
    && task.files.length > 0
    && pathsOverlap(task.files, files)
    && !dependsOn(view.tasks, after, task.id)
    && !(excludeId && dependsOn(view.tasks, task.after ?? [], excludeId)));
  if (overlap) {
    throw new Error(`Tasks touching overlapping files must be combined into one cohesive task or sequenced with after (${overlap.title})`);
  }
}

function findWarRoom(view: TeamView, id?: string): TeamWarRoom {
  const rooms = view.squad?.war_rooms ?? [];
  const room = id ? rooms.find(entry => entry.id === id) : activeWarRoom(view);
  if (!room) throw new Error(id ? 'Unknown war room' : 'No active war room');
  return room;
}

export function openWarRoom(view: TeamView, member: Harness, input: WarRoomOpenInput): TeamWarRoom {
  if (!view.squad) throw new Error('War rooms are only available in squad mode');
  if (activeWarRoom(view)) throw new Error('An active war room is already open; resolve it before opening another');
  if ((view.squad.war_rooms?.length ?? 0) >= MAX_WAR_ROOMS) throw new Error('War room limit reached');
  const files = projectPaths(input.files);
  const taskIds = [...new Set(input.task_ids)];
  for (const taskId of taskIds) {
    if (!view.tasks.some(task => task.id === taskId)) throw new Error('Unknown task');
  }
  const now = Date.now();
  return {
    id: randomUUID(),
    topic: input.topic,
    reason: input.reason,
    opened_by: member,
    status: 'open',
    files,
    task_ids: taskIds,
    notes: [{ from: member, stance: input.reason, proposal: input.context, at: now }],
    opened_at: now,
  };
}

export function noteWarRoom(view: TeamView, member: Harness, input: WarRoomNoteInput): { warRoom: TeamWarRoom; changed: boolean } {
  if (!view.squad) throw new Error('War rooms are only available in squad mode');
  const room = findWarRoom(view, input.id);
  if (room.status !== 'open') throw new Error('War room is already resolved');
  const lastOwn = [...room.notes].reverse().find(note => note.from === member);
  if (lastOwn && lastOwn.stance === input.stance && lastOwn.proposal === input.proposal) {
    return { warRoom: room, changed: false };
  }
  if (room.notes.length >= MAX_WAR_ROOM_NOTES) throw new Error('War room note limit reached');
  const note = { from: member, stance: input.stance, proposal: input.proposal, at: Date.now() };
  return { warRoom: { ...room, notes: [...room.notes, note] }, changed: true };
}

export function resolveWarRoom(view: TeamView, member: Harness, input: WarRoomResolveInput): {
  warRoom: TeamWarRoom; changed: boolean; plan?: TeamPlan;
} {
  if (view.squad?.coordinator !== member) throw new Error('Only the squad coordinator can resolve a war room');
  const room = findWarRoom(view, input.id);
  const hasPlanUpdate = !!(input.plan_approach || input.plan_success || input.plan_risks);
  if (room.status === 'resolved') {
    if (room.decision === input.decision && !hasPlanUpdate) return { warRoom: room, changed: false };
    throw new Error('War room is already resolved');
  }
  const resolved: TeamWarRoom = {
    ...room,
    status: 'resolved',
    decision: input.decision,
    resolved_by: member,
    resolved_at: Date.now(),
  };
  if (!hasPlanUpdate) return { warRoom: resolved, changed: true };
  const current = view.squad.plan;
  const approach = input.plan_approach ?? current?.approach;
  const success = input.plan_success ?? current?.success;
  if (!approach || !success) {
    throw new Error('Provide both plan_approach and plan_success when publishing the initial plan from a war room');
  }
  const risks = input.plan_risks ?? current?.risks;
  const plan: TeamPlan = {
    author: member,
    approach,
    success,
    brainstorm_ids: current?.brainstorm_ids ?? [],
    ...(risks && { risks }),
    revision: (current?.revision ?? 0) + 1,
    revision_reason: input.decision,
    war_room_id: room.id,
    consensus: [{ member, status: 'agreed', at: Date.now() }],
  };
  return { warRoom: resolved, changed: true, plan };
}
