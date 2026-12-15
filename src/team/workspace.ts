import { randomUUID } from 'node:crypto';
import { detectInterferences, routeOf, type Harness, type TeamTask, type TeamUpdate, type TeamView } from '../../shared/team.ts';
import type { CodeGraph } from './codegraph.ts';
import type { Headroom } from './headroom.ts';
import type { RoomMemory } from './memory.ts';
import {
  assertTaskCohesive, assertWorkReady, consensusSummary, draftPlan, noteWarRoom, openWarRoom, recordConsensus, resolveWarRoom,
  type ConsensusInput, type PlanInput, type WarRoomNoteInput, type WarRoomOpenInput, type WarRoomResolveInput,
} from './coordination.ts';
import { assertPathsAvailable, projectPaths } from './paths.ts';
import { TeamRequests, type RequestOptions } from './requests.ts';
import { inbox } from './state.ts';

const MAX_MESSAGES = 160;
const MAX_TASKS = 32;
export const MESSAGE_SIZE = 1500;

export class TeamWorkspace {
  readonly view: TeamView;
  private readonly record: (update: TeamUpdate) => void;
  private readonly wake: () => void;
  private readonly cursors = new Map<Harness, number>();
  readonly connected = new Set<Harness>();
  readonly requests: TeamRequests;
  /** Shared across turns and teammates: room memory for decisions, the code graph when graft is installed, and Headroom compression. */
  readonly room?: { memory: RoomMemory; run: string; graph?: CodeGraph; headroom?: Headroom };

  constructor(view: TeamView, record: (update: TeamUpdate) => void, wake: () => void,
    options: RequestOptions = { maxTurns: 12 }, room?: TeamWorkspace['room']) {
    this.view = view;
    this.record = record;
    this.wake = wake;
    this.room = room;
    this.requests = new TeamRequests(view, record, wake, options);
  }

  cursor(member: Harness) {
    return this.cursors.get(member) ?? 0;
  }

  status(member: Harness, after = this.cursor(member)) {
    const unread = inbox(this.view, member, after);
    const messages = unread.slice(0, 5);
    const members = this.view.members.map(({ id, status, turns }) => ({ id, status, turns }));
    const card = (task: TeamTask) => ({
      id: task.id, title: task.title, owner: task.owner, files: task.files,
      ...(task.progress && { progress: task.progress }), ...(task.after?.length && { after: task.after }),
    });
    const kanban = {
      open: this.view.tasks.filter(task => task.status === 'open').map(card),
      claimed: this.view.tasks.filter(task => task.status === 'claimed').map(card),
      done: this.view.tasks.filter(task => task.status === 'done').map(card),
      cancelled: this.view.tasks.filter(task => task.status === 'cancelled').map(card),
    };
    const peer_activity = this.view.members.map(({ id, status }) => ({
      id,
      status,
      active_tasks: this.view.tasks.filter(task => task.status === 'claimed' && task.owner === id)
        .map(task => ({ id: task.id, title: task.title, files: task.files, ...(task.progress && { progress: task.progress }) })),
      active_requests: this.requests.all.filter(request => request.to === id && (request.status === 'queued' || request.status === 'running'))
        .map(request => ({ id: request.id, kind: request.kind, brief: request.brief.slice(0, 140), files: request.files })),
    }));
    const interferences = detectInterferences(this.view.tasks);
    const consensus = consensusSummary(this.view);
    return {
      goal: this.view.goal, members, squad: this.view.squad, tasks: this.view.tasks,
      kanban, peer_activity, interferences, ...(consensus && { consensus }),
      requests: this.requests.visible(member), messages,
      next: messages.at(-1)?.id ?? after, more: unread.length > messages.length,
    };
  }

  acknowledge(member: Harness, through: number) {
    const cursor = this.cursor(member);
    if (through <= cursor) return { through: cursor };
    if (inbox(this.view, member, through - 1)[0]?.id !== through) throw new Error('Unknown inbox message ID');
    this.cursors.set(member, through);
    return { through };
  }

  send(from: Harness, to: Harness | 'all', text: string) {
    const others = this.view.members.some(member => member.id !== from &&
      (to === 'all' || to === member.id) && member.status !== 'failed');
    if (!others) throw new Error('Choose a teammate who can receive messages');
    if (this.view.messages.length >= MAX_MESSAGES) throw new Error('Team message limit reached');
    const message = { id: this.view.messages.length + 1, at: Date.now(), from, to, text };
    this.record({ kind: 'message', message });
    this.wake();
    return message;
  }

  publishPlan(member: Harness, input: PlanInput) {
    const plan = draftPlan(this.view, member, input);
    if (plan !== this.view.squad?.plan) this.record({ kind: 'plan', plan });
    return plan;
  }

  consensus(member: Harness, input: ConsensusInput) {
    const { plan, consensus, changed } = recordConsensus(this.view, member, input);
    if (changed) {
      this.record({ kind: 'consensus', consensus, revision: plan.revision ?? 1 });
      if (consensus.status === 'concern') this.wake();
    }
    return { plan: this.view.squad?.plan ?? plan, consensus: consensusSummary(this.view), interferences: detectInterferences(this.view.tasks) };
  }

  openWarRoom(member: Harness, input: WarRoomOpenInput) {
    const war_room = openWarRoom(this.view, member, input);
    this.record({ kind: 'war_room', war_room, event: 'open', actor: member });
    this.wake();
    return war_room;
  }

  noteWarRoom(member: Harness, input: WarRoomNoteInput) {
    const { warRoom, changed } = noteWarRoom(this.view, member, input);
    if (changed) {
      this.record({ kind: 'war_room', war_room: warRoom, event: 'note', actor: member });
      this.wake();
    }
    return warRoom;
  }

  resolveWarRoom(member: Harness, input: WarRoomResolveInput) {
    const { warRoom, changed, plan } = resolveWarRoom(this.view, member, input);
    if (changed) {
      this.record({ kind: 'war_room', war_room: warRoom, event: 'resolve', actor: member });
      if (plan) this.record({ kind: 'plan', plan });
      this.wake();
    }
    return plan ? { war_room: warRoom, plan } : { war_room: warRoom };
  }

  create(title: string, files: string[], acceptance?: string, after: string[] = []) {
    assertWorkReady(this.view);
    if (this.view.tasks.length >= MAX_TASKS) throw new Error('Team task limit reached');
    if (this.view.squad && !acceptance) throw new Error('Describe how this task will be verified with acceptance');
    const normalizedFiles = projectPaths(files);
    const dependencies = [...new Set(after)];
    for (const id of dependencies) this.task(id);
    assertTaskCohesive(this.view, title, normalizedFiles, dependencies);
    const task: TeamTask = {
      id: randomUUID(), title, files: normalizedFiles, owner: null, status: 'open', result: '',
      ...(acceptance && { acceptance }), ...(dependencies.length && { after: dependencies }),
    };
    return this.save(task);
  }

  claim(member: Harness, id: string) {
    const task = this.task(id);
    if (task.status === 'claimed' && task.owner === member) return task;
    assertWorkReady(this.view);
    if (task.status !== 'open') throw new Error('Task is unavailable');
    if (task.after?.some(dependency => this.task(dependency).status !== 'done')) throw new Error('Finish the task dependencies before claiming it');
    assertPathsAvailable(this.view, task.files, member);
    return this.save({ ...task, status: 'claimed', owner: member, updated_at: Date.now(), ...routeOf(this.view, member) });
  }

  updateTask(member: Harness, id: string, progress: string, files?: string[]) {
    const task = this.task(id);
    if (task.status !== 'claimed' || task.owner !== member) throw new Error('Only the task owner can update progress');
    const normalized = files ? projectPaths(files) : task.files;
    if (files) {
      assertPathsAvailable(this.view, normalized, member);
      assertTaskCohesive(this.view, task.title, normalized, task.after ?? [], task.id);
    }
    const unchanged = task.progress === progress && JSON.stringify(task.files) === JSON.stringify(normalized);
    const saved = unchanged ? task : this.save({ ...task, files: normalized, progress, updated_at: Date.now(), ...routeOf(this.view, member) });
    return { task: saved, interferences: detectInterferences(this.view.tasks).filter(item => item.tasks.includes(id)) };
  }

  finish(member: Harness, id: string, result: string, verification?: string) {
    const task = this.task(id);
    if (task.status === 'done' && task.owner === member && task.result === result && task.verification === verification) return task;
    if (task.status !== 'claimed' || task.owner !== member) throw new Error('Only the task owner can finish it');
    if (this.view.squad && !verification) throw new Error('Record verification evidence before finishing the task');
    return this.save({ ...task, status: 'done', result, ...(verification && { verification }), ...routeOf(this.view, member) });
  }

  release(member: Harness, id: string) {
    const task = this.task(id);
    if (task.status !== 'claimed' || task.owner !== member) throw new Error('Only the task owner can release it');
    return this.save({ ...task, status: 'open', owner: null });
  }

  cancel(member: Harness, id: string, reason: string) {
    const task = this.task(id);
    if (this.view.squad && this.view.squad.coordinator !== member) {
      throw new Error('Only the squad coordinator can cancel tasks');
    }
    if (task.status === 'cancelled' && task.result === reason) return task;
    if (task.status === 'done') throw new Error('Completed tasks cannot be cancelled');
    if (task.status === 'cancelled') throw new Error('Task is already cancelled');
    const dependent = this.view.tasks.find(other => other.status !== 'cancelled' && other.after?.includes(id));
    if (dependent) throw new Error(`Cancel dependent tasks before cancelling this task (${dependent.title})`);
    return this.save({ ...task, status: 'cancelled', owner: null, result: reason });
  }

  private task(id: string) {
    const task = this.view.tasks.find(task => task.id === id);
    if (!task) throw new Error('Unknown task');
    return task;
  }

  private save(task: TeamTask) {
    this.record({ kind: 'task', task });
    return task;
  }
}
