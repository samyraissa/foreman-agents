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
      ...(update.coordinator && { squad: { coordinator: update.coordinator } }),
      ...(trackDialogue && { dialogue: [] }),
    };
  }
  if (!view) return;
  switch (update.kind) {
    case 'plan':
      if (view.squad) view.squad = { ...view.squad, plan: update.plan };
      break;
    case 'consensus': {
      const squad = view.squad;
      const plan = squad?.plan;
      if (!squad || !plan) break;
      const next = [...(plan.consensus ?? []).filter(entry => entry.member !== update.consensus.member), update.consensus];
      view.squad = { ...squad, plan: { ...plan, consensus: next } };
      view.dialogue?.push({ kind: 'consensus', member: update.consensus.member, status: update.consensus.status, revision: update.revision });
      break;
    }
    case 'war_room': {
      if (!view.squad) break;
      const rooms = view.squad.war_rooms ? [...view.squad.war_rooms] : [];
      const index = rooms.findIndex(room => room.id === update.war_room.id);
      if (index < 0) rooms.push(update.war_room);
      else rooms[index] = update.war_room;
      view.squad = { ...view.squad, war_rooms: rooms };
      view.dialogue?.push({
        kind: 'war_room',
        id: update.war_room.id,
        event: update.event,
        actor: update.actor,
        ...(update.event === 'note' ? { noteIndex: Math.max(0, update.war_room.notes.length - 1) } : {}),
      });
      break;
    }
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
