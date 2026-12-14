import type { Harness, TeamView } from '../../../shared/team.ts';
import { speechPreview } from './speech-preview.ts';

export const HARNESS_NAMES: Record<Harness, string> = { codex: 'Codex', opencode: 'OpenCode', claude: 'Claude Code', antigravity: 'Google Antigravity' };

export interface DialogueLine { key: string; from: Harness; to: Harness | 'all'; text: string }

export function dialogueLines(team?: TeamView): DialogueLine[] {
  if (!team?.dialogue?.length) return [];
  const messages = new Map(team.messages.map(message => [message.id, message]));
  const requests = new Map(team.requests?.map(request => [request.id, request]));
  return team.dialogue.flatMap(ref => {
    const key = `${ref.kind}:${ref.id}`;
    if (ref.kind === 'message') {
      const message = messages.get(ref.id);
      return message ? [{ key, from: message.from, to: message.to, text: speechPreview(message.text) }] : [];
    }
    const request = requests.get(ref.id);
    if (!request) return [];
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
