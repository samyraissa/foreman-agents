import type { Harness, TeamView } from '../../../shared/team.ts';
import { speechPreview } from './speech-preview.ts';

export const HARNESS_NAMES: Record<Harness, string> = { codex: 'Codex', opencode: 'OpenCode', claude: 'Claude Code', antigravity: 'Google Antigravity', hermes: 'Hermes Agent' };

export interface DialogueLine { key: string; from: Harness; to: Harness | 'all'; text: string }

export function dialogueLines(team?: TeamView): DialogueLine[] {
  if (!team?.dialogue?.length) return [];
  const messages = new Map(team.messages.map(message => [message.id, message]));
  const requests = new Map(team.requests?.map(request => [request.id, request]));
  const warRooms = new Map(team.squad?.war_rooms?.map(room => [room.id, room]));
  return team.dialogue.flatMap(ref => {
    if (ref.kind === 'message') {
      const message = messages.get(ref.id);
      return message ? [{ key: `message:${ref.id}`, from: message.from, to: message.to, text: speechPreview(message.text) }] : [];
    }
    if (ref.kind === 'consensus') {
      const vote = team.squad?.plan?.consensus?.find(entry => entry.member === ref.member);
      const label = ref.status === 'agreed' ? 'Agreed on plan' : 'Plan concern';
      const detail = vote?.note ? `${label}: ${vote.note}` : label;
      return [{ key: `consensus:${ref.revision}:${ref.member}:${ref.status}`, from: ref.member, to: 'all', text: speechPreview(detail) }];
    }
    if (ref.kind === 'war_room') {
      const room = warRooms.get(ref.id);
      if (!room) return [];
      if (ref.event === 'open') {
        return [{ key: `war_room:${ref.id}:open`, from: ref.actor, to: 'all', text: speechPreview(`War room: ${room.topic}`) }];
      }
      if (ref.event === 'note') {
        const note = room.notes[ref.noteIndex ?? -1];
        if (!note) return [];
        return [{ key: `war_room:${ref.id}:note:${ref.noteIndex ?? 0}`, from: note.from, to: 'all', text: speechPreview(`${note.stance}: ${note.proposal}`) }];
      }
      return [{ key: `war_room:${ref.id}:resolve`, from: ref.actor, to: 'all', text: speechPreview(room.decision ?? room.topic) }];
    }
    const request = requests.get(ref.id);
    if (!request) return [];
    const key = `${ref.kind}:${ref.id}`;
    return ref.kind === 'reply' ? [{ key, from: request.to, to: request.from, text: speechPreview(request.result) }]
      : [{ key, from: request.from, to: request.to, text: speechPreview(request.brief) }];
  });
}

interface Playback {
  lastKey: string | null | undefined;
  current: DialogueLine | null;
  remaining: number;
  pending: DialogueLine[];
}

export const dialoguePlayback = (): Playback => ({ lastKey: undefined, current: null, remaining: 0, pending: [] });

/** A floor opens on its latest line. Subsequent snapshots feed only new lines into playback. */
export function receiveDialogue(state: Playback, lines: DialogueLine[]): void {
  const latest = lines.at(-1);
  if (state.lastKey === undefined) {
    state.current = latest ?? null;
    state.lastKey = latest?.key ?? null;
    return;
  }
  if (!latest || latest.key === state.lastKey) return;
  const after = lines.findLastIndex(line => line.key === state.lastKey);
  state.pending.push(...lines.slice(after + 1));
  state.lastKey = latest.key;
}

/** Keep the last line on screen while the room is quiet. `elapsed` counts visible animation time. */
export function stepDialogue(state: Playback, elapsed: number): DialogueLine | null {
  state.remaining = Math.max(0, state.remaining - elapsed);
  if (state.remaining === 0 && state.pending.length) {
    state.current = state.pending.shift()!;
    state.remaining = Math.min(8000, Math.max(3500, 1700 + state.current.text.length * 35));
  }
  return state.current;
}
