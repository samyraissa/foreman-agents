import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { routeOf, type Harness, type RequestKind, type TeamRequest, type TeamUpdate, type TeamView } from '../../shared/team.ts';
import { assertPathsAvailable, projectPaths } from './paths.ts';
import { isPending } from './state.ts';
import { assertWorkReady } from './coordination.ts';

const ROUTES: Record<RequestKind, Harness[]> = {
  analysis: ['opencode', 'antigravity', 'hermes', 'claude', 'codex'],
  brainstorm: ['claude', 'antigravity', 'codex', 'hermes', 'opencode'],
  review: ['codex', 'opencode', 'claude', 'hermes', 'antigravity'],
  delegate: ['codex', 'opencode', 'claude', 'antigravity', 'hermes'],
};
const MAX_REQUESTS = 32;
export const REQUEST_BATCH = 2;
const CACHEABLE = new Set<RequestKind>(['analysis', 'review']);

export interface RequestInput {
  kind: RequestKind;
  brief: string;
  files: string[];
  to?: Harness;
}

export interface RequestOptions {
  maxTurns: number;
  external?: Harness;
  /** Content hash of project files; undefined when they cannot be hashed, which turns the cache off for them. */
  fingerprint?: (files: string[]) => string | undefined;
}

/** Hashes the contents of project files under cwd, in a stable order. */
export function fileFingerprint(cwd: string) {
  return (files: string[]) => {
    const hash = createHash('sha256');
    for (const file of [...files].sort()) {
      const path = join(cwd, file);
      // shortcut: folders are not hashed, so a request about a folder is never cached; walk them if folder reviews repeat often
      if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return undefined;
      hash.update(file).update('\0').update(readFileSync(path)).update('\0');
    }
    return hash.digest('hex');
  };
}

export class TeamRequests {
  private readonly events = new EventEmitter();
  private readonly observed = new Set<string>();
  /** Cache key of each open request, and the request that answers each key. */
  private readonly keys = new Map<string, { key: string; fingerprint: string }>();
  private readonly answers = new Map<string, TeamRequest>();
  private readonly view: TeamView;
  private readonly record: (update: TeamUpdate) => void;
  private readonly wake: () => void;
  private readonly options: RequestOptions;

  constructor(view: TeamView, record: (update: TeamUpdate) => void, wake: () => void, options: RequestOptions) {
    this.view = view;
    this.record = record;
    this.wake = wake;
    this.options = options;
  }

  get all() { return this.view.requests ?? []; }

  visible(member: Harness) {
    return this.all.filter(request => request.from === member || request.to === member);
  }

  queued(member: Harness) {
    return this.all.filter(request => request.to === member && request.status === 'queued');
  }

  responses(member: Harness) {
    return this.all.filter(request => request.from === member && !isPending(request) && !this.observed.has(request.id));
  }

  delivered(ids: string[]) {
    for (const id of ids) this.observed.add(id);
  }

  open(from: Harness, input: RequestInput) {
    if (this.all.length >= MAX_REQUESTS) throw new Error('Team request limit reached');
    const files = projectPaths(input.files);
    if (input.kind === 'delegate') {
      assertWorkReady(this.view);
      if (this.view.squad && !files.length) throw new Error('Reserve the paths that this write delegation may edit');
      assertPathsAvailable(this.view, files);
    }
    const cache = this.cacheKey(input, files);
    const hit = cache && this.answers.get(cache.key + cache.fingerprint);
    if (hit) {
      // The caller reads the answer from this return value, so later turns do not resend it.
      const id = randomUUID();
      this.observed.add(id);
      return this.save({ id, from, to: hit.to, kind: input.kind, brief: input.brief, files, status: 'completed', result: hit.result, cachedFrom: hit.id });
    }
    const to = this.route(from, input);
    const request = this.save({ id: randomUUID(), from, to, kind: input.kind, brief: input.brief, files, status: 'queued', result: '' });
    if (cache) this.keys.set(request.id, cache);
    return request;
  }

  start(requests: TeamRequest[]) {
    return requests.map(request => this.save({ ...request, status: 'running' }));
  }

  read(member: Harness, id: string) {
    const request = this.find(member, id);
    if (request.from === member && !isPending(request)) this.delivered([id]);
    return request;
  }

  async wait(member: Harness, id: string, ms: number, signal: AbortSignal) {
    const request = this.read(member, id);
    if (request.from !== member || !isPending(request)) return request;
    const timeout = AbortSignal.timeout(ms);
    try {
      await once(this.events, id, { signal: AbortSignal.any([signal, timeout]) });
    } catch (error) {
      if (!timeout.aborted || signal.aborted) throw error;
    }
    return this.read(member, id);
  }

  finish(member: Harness, id: string, status: 'completed' | 'failed', result: string, verification?: string) {
    const request = this.find(member, id);
    if (request.to !== member) throw new Error('Only the assigned teammate can finish this request');
    if (request.status === status && request.result === result && request.verification === verification) return request;
    this.assertFinishable(request, status, verification);
    const finished = this.save({ ...request, status, result, ...(verification && { verification }), ...routeOf(this.view, member) }, true);
    if (status === 'completed') this.remember(finished);
    return finished;
  }

  failUnfinished(ids: string[], result: string) {
    for (const request of this.all.filter(request => ids.includes(request.id) && isPending(request))) {
      this.save({ ...request, status: 'failed', result });
    }
  }

  private route(from: Harness, input: RequestInput) {
    const preferences = input.to ? [input.to] : ROUTES[input.kind];
    const pending = this.all.filter(isPending);
    const eligible = preferences.filter(candidate => this.hasCapacity(candidate) && !reaches(pending, candidate, from));
    if (!eligible.length) throw new Error('No eligible teammate for this request. Check active requests and remaining turns.');
    if (input.to) return eligible[0];
    const activeLoad = (candidate: Harness) => pending.filter(request => request.to === candidate).length;
    const priorBrainstorms = (candidate: Harness) => input.kind === 'brainstorm'
      ? this.all.filter(request => request.kind === 'brainstorm' && request.from === from && request.to === candidate).length
      : 0;
    return eligible.sort((a, b) =>
      priorBrainstorms(a) - priorBrainstorms(b)
      || activeLoad(a) - activeLoad(b)
      || preferences.indexOf(a) - preferences.indexOf(b))[0];
  }

  private assertFinishable(request: TeamRequest, status: 'completed' | 'failed', verification: string | undefined) {
    if (request.status !== 'running') throw new Error('Request is not running');
    if (this.view.squad && request.kind === 'delegate' && status === 'completed' && !verification) {
      throw new Error('Record verification evidence before finishing the delegation');
    }
  }

  private cacheKey(input: RequestInput, files: string[]) {
    if (!CACHEABLE.has(input.kind) || input.to || !files.length || !this.options.fingerprint) return undefined;
    const fingerprint = this.options.fingerprint(files);
    if (!fingerprint) return undefined;
    const brief = input.brief.trim().replace(/\s+/g, ' ').toLowerCase();
    return { key: JSON.stringify([input.kind, brief, [...files].sort()]), fingerprint };
  }

  /** Caches an answer only when its files did not change while the teammate worked on it. */
  private remember(request: TeamRequest) {
    const cache = this.keys.get(request.id);
    this.keys.delete(request.id);
    if (cache && this.options.fingerprint!(request.files) === cache.fingerprint) this.answers.set(cache.key + cache.fingerprint, request);
  }

  private hasCapacity(candidate: Harness) {
    if (candidate === this.options.external) return false;
    const member = this.view.members.find(member => member.id === candidate);
    if (!member || member.status === 'failed') return false;
    return this.queued(candidate).length < (this.options.maxTurns - member.turns) * REQUEST_BATCH;
  }

  private find(member: Harness, id: string) {
    const request = this.visible(member).find(request => request.id === id);
    if (!request) throw new Error('Unknown team request');
    return request;
  }

  private save(request: TeamRequest, reply?: true) {
    this.record({ kind: 'request', request, reply });
    if (!isPending(request)) this.events.emit(request.id);
    this.wake();
    return request;
  }
}

function reaches(requests: TeamRequest[], start: Harness, target: Harness, seen = new Set<Harness>()): boolean {
  if (start === target) return true;
  if (seen.has(start)) return false;
  seen.add(start);
  return requests.some(request => request.from === start && reaches(requests, request.to, target, seen));
}
