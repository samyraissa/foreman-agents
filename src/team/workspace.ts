import { randomUUID } from 'node:crypto';
import type { Harness, TeamTask, TeamUpdate, TeamView } from '../../shared/team.ts';
import type { RoomMemory } from './memory.ts';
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
  readonly room?: { memory: RoomMemory; run: string };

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
    return { goal: this.view.goal, members, tasks: this.view.tasks, requests: this.requests.visible(member), messages,
      next: messages.at(-1)?.id ?? after, more: unread.length > messages.length };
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

  create(title: string, files: string[]) {
    if (this.view.tasks.length >= MAX_TASKS) throw new Error('Team task limit reached');
    const task: TeamTask = {
      id: randomUUID(), title, files: projectPaths(files), owner: null, status: 'open', result: '',
    };
    return this.save(task);
  }

  claim(member: Harness, id: string) {
    const task = this.task(id);
    if (task.status === 'claimed' && task.owner === member) return task;
    if (task.status !== 'open') throw new Error('Task is unavailable');
    assertPathsAvailable(this.view, task.files, member);
    return this.save({ ...task, status: 'claimed', owner: member });
  }

  finish(member: Harness, id: string, result: string) {
    const task = this.task(id);
    if (task.status === 'done' && task.owner === member && task.result === result) return task;
    if (task.status !== 'claimed' || task.owner !== member) throw new Error('Only the task owner can finish it');
    return this.save({ ...task, status: 'done', result });
  }

  release(member: Harness, id: string) {
    const task = this.task(id);
    if (task.status !== 'claimed' || task.owner !== member) throw new Error('Only the task owner can release it');
    return this.save({ ...task, status: 'open', owner: null });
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
