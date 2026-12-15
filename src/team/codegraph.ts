import { execFile, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { projectPaths } from './paths.ts';

const ANSWER_LIMIT = 6000;
const TRUNCATED = '… (truncated)';
// A large project takes graft over a minute, longer than harnesses wait for a tool.
const INDEX_WAIT_MS = 20_000;
// graft otherwise leaves a telemetry id in the project's graft/ and edits its .gitignore, even with the index elsewhere.
const CLEAN = { DO_NOT_TRACK: '1', GRAFT_NO_GITIGNORE: '1' };

/** graft starts each answer with a savings line addressed to whoever reads it; teammates get only the answer. */
function answer(stdout: string) {
  const text = stdout.split('\n').filter(line => !line.startsWith('[graft]')).join('\n').trim();
  return text.length > ANSWER_LIMIT ? text.slice(0, ANSWER_LIMIT - TRUNCATED.length) + TRUNCATED : text;
}

/** graft's own error, without its advice to run graft build: that would write an index into the project. */
const failure = (stderr: string) => stderr.trim().replace(/,? or run graft build$/, '');

/**
 * One code graph per project, shared by every teammate: symbols, call edges and file APIs from graft, built once per
 * run and refreshed by graft itself as files change. The index lives in Foreman's spool, never in the project.
 */
export class CodeGraph {
  readonly dir: string;
  private readonly command: string[];
  private readonly cwd: string;
  private readonly waitMs: number;
  private built?: Promise<void>;
  private readonly running = new Set<ChildProcess>();

  private constructor(command: string[], dir: string, cwd: string, waitMs: number) {
    this.command = command;
    this.dir = dir;
    this.cwd = cwd;
    this.waitMs = waitMs;
  }

  static open(spoolDir: string, cwd: string, command: string[] | undefined, waitMs = INDEX_WAIT_MS) {
    if (!command) return;
    const project = createHash('sha256').update(realpathSync(cwd)).digest('hex').slice(0, 16);
    return new CodeGraph(command, join(spoolDir, 'code-graph', project), cwd, waitMs);
  }

  build() {
    this.built ??= this.graft(['build', this.cwd], 300_000).then(() => {});
    return this.built;
  }

  /** Ranked symbols for a plain-words question, with file:line and the source excerpt. */
  find(query: string, limit = 8) {
    return this.query(['ask', '--source', '-n', String(limit), '--', query, this.cwd]);
  }

  /** Who calls a symbol (in) or what it calls (out), up to depth hops or all. */
  callers(symbol: string, direction: 'in' | 'out' = 'in', depth = '1') {
    return this.query(['callers', '--direction', direction, '--depth', depth, '--', symbol, this.cwd]);
  }

  /** A file's signatures and line spans, far cheaper than reading it. */
  async skeleton(file: string) {
    const [path] = projectPaths([file]);
    return this.query(['skeleton', '--', path!, this.cwd]);
  }

  private async query(args: string[]) {
    // A failed build still leaves graft able to answer from whatever it indexed; the query reports its own error.
    const indexed = await Promise.race([this.build().then(() => true, () => true), setTimeout(this.waitMs, false, { ref: false })]);
    if (!indexed) throw new Error('The project is still being indexed. Read the files you need for now and use the code graph later.');
    return this.graft(args, 60_000);
  }

  /** Stops graft processes still running and waits for them to exit, so none outlives the run or holds the project. */
  async close() {
    await Promise.all([...this.running].map(child => {
      const exited = once(child, 'close');
      child.kill();
      return exited;
    }));
  }

  private graft(args: string[], timeout: number) {
    const [file, ...prefix] = this.command;
    return new Promise<string>((resolve, reject) => {
      const child = execFile(file!, [...prefix, '--dir', this.dir, ...args], { cwd: this.cwd, env: { ...process.env, ...CLEAN }, timeout, windowsHide: true, maxBuffer: 8 << 20 },
        (error, stdout, stderr) => error ? reject(new Error(failure(stderr) || error.message, { cause: error })) : resolve(answer(stdout)));
      this.running.add(child);
      child.once('close', () => this.running.delete(child));
    });
  }
}
