import { execFile, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { delimiter, join } from 'node:path';
import { projectPaths } from './paths.ts';

const ANSWER_LIMIT = 6000;
const TRUNCATED = '… (truncated)';
// graft otherwise leaves a telemetry id in the project's graft/ and edits its .gitignore, even with the index elsewhere.
const CLEAN = { DO_NOT_TRACK: '1', GRAFT_NO_GITIGNORE: '1' };

/**
 * The graft CLI, run without a shell so a teammate's query is never parsed by one: npm's global script on Windows
 * (where graft is a .cmd shim), or the executable it links to elsewhere. undefined turns the code graph off.
 */
export function graftCommand(path = process.env.PATH ?? ''): string[] | undefined {
  for (const dir of path.split(delimiter).filter(Boolean).map(dir => dir.replace(/^"|"$/g, ''))) {
    const script = join(dir, 'node_modules', '@nanonets', 'graft', 'dist', 'bin', 'graft.js');
    if (existsSync(script)) return [process.execPath, script];
    const binary = join(dir, 'graft');
    if (process.platform !== 'win32' && existsSync(binary) && statSync(binary).isFile()) return [binary];
  }
}

/** graft starts each answer with a savings line addressed to whoever reads it; teammates get only the answer. */
function answer(stdout: string) {
  const text = stdout.split('\n').filter(line => !line.startsWith('[graft]')).join('\n').trim();
  return text.length > ANSWER_LIMIT ? text.slice(0, ANSWER_LIMIT - TRUNCATED.length) + TRUNCATED : text;
}

/**
 * One code graph per project, shared by every teammate: symbols, call edges and file APIs from graft, built once per
 * run and refreshed by graft itself as files change. The index lives in Foreman's spool, never in the project.
 */
export class CodeGraph {
  readonly dir: string;
  private readonly command: string[];
  private readonly cwd: string;
  private built?: Promise<void>;
  private readonly running = new Set<ChildProcess>();

  private constructor(command: string[], dir: string, cwd: string) {
    this.command = command;
    this.dir = dir;
    this.cwd = cwd;
  }

  static open(spoolDir: string, cwd: string, command: string[] | undefined) {
    if (!command) return;
    const project = createHash('sha256').update(realpathSync(cwd)).digest('hex').slice(0, 16);
    return new CodeGraph(command, join(spoolDir, 'code-graph', project), cwd);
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
    await this.build().catch(() => {});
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
        (error, stdout, stderr) => error ? reject(new Error(stderr.trim() || error.message, { cause: error })) : resolve(answer(stdout)));
      this.running.add(child);
      child.once('close', () => this.running.delete(child));
    });
  }
}
