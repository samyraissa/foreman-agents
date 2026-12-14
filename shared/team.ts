export const HARNESSES = ['codex', 'opencode', 'claude', 'antigravity'] as const;
export type Harness = typeof HARNESSES[number];
export type MemberStatus = 'queued' | 'working' | 'idle' | 'done' | 'failed';

export interface TeamMember {
  id: Harness;
  status: MemberStatus;
  turns: number;
  output: string;
  interrupted?: true;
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
  status: 'open' | 'claimed' | 'done';
  result: string;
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
}

export type TeamDialogueRef = { kind: 'message'; id: number } | { kind: 'request' | 'reply'; id: string };

export interface TeamView {
  goal: string;
  members: TeamMember[];
  messages: TeamMessage[];
  tasks: TeamTask[];
  requests?: TeamRequest[];
  dialogue?: TeamDialogueRef[];
}

export type TeamUpdate =
  | { kind: 'start'; goal: string; members: Harness[] }
  | { kind: 'member'; member: TeamMember }
  | { kind: 'message'; message: TeamMessage }
  | { kind: 'task'; task: TeamTask }
  | { kind: 'request'; request: TeamRequest; reply?: true } // explicit response from the assignee, including a reported blocker
  | { kind: 'pulse' };
