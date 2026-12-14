import type { Harness, TeamMessage, TeamRequest, TeamUpdate, TeamView } from '../../shared/team.ts';

export const TEAM_PREFIX = 'team-';
export const TEAM_STALE_MS = 120_000;

export function applyTeamUpdate(view: TeamView | undefined, update: TeamUpdate, trackDialogue = false): TeamView | undefined {
  if (update.kind === 'start') {
    return {
      goal: update.goal,
      members: update.members.map(id => ({ id, status: 'queued', turns: 0, output: '' })),
      messages: [],
      tasks: [],
      requests: [],
      ...(trackDialogue && { dialogue: [] }),
    };
  }
  if (!view) return;
  switch (update.kind) {
    case 'member':
      view.members = view.members.map(member => member.id === update.member.id ? update.member : member);
      break;
    case 'message':
      view.messages.push(update.message);
      view.dialogue?.push({ kind: 'message', id: update.message.id });
      break;
    case 'task': {
      const index = view.tasks.findIndex(task => task.id === update.task.id);
      if (index < 0) view.tasks.push(update.task);
      else view.tasks[index] = update.task;
      break;
    }
    case 'request': {
      const requests = view.requests ??= [];
      const index = requests.findIndex(request => request.id === update.request.id);
      const { id, status } = update.request;
      if (index < 0 && status === 'queued') view.dialogue?.push({ kind: 'request', id });
      if (requests[index]?.status !== status && (update.reply || status === 'completed')) view.dialogue?.push({ kind: 'reply', id });
      if (index < 0) requests.push(update.request);
      else requests[index] = update.request;
      break;
    }
  }
  return view;
}

export const isPending = (request: TeamRequest) => request.status === 'queued' || request.status === 'running';

export function inbox(view: TeamView, member: Harness, after: number): TeamMessage[] {
  return view.messages.filter(message => message.id > after && message.from !== member &&
    (message.to === 'all' || message.to === member));
}
