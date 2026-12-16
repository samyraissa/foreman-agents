import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { TeamTurn } from './run.ts';
import type { TurnUsage } from './router.ts';

type Message = Record<string, unknown>;
interface Pending { resolve(result: Message): void; reject(error: Error): void }
/** What one Hermes turn produced, in the shape the harness settles every turn from. */
export interface HermesOutput { session: string; text: string; usage?: TurnUsage; model?: string }

const OUTPUT_LIMIT = 3000;
const record = (value: unknown): Message => (value && typeof value === 'object' ? value as Message : {});
const count = (value: unknown) => (typeof value === 'number' && value >= 0 ? value : 0);

/** The error an ACP response carries, with the agent's own details when it gives them. */
function rpcError(error: unknown) {
  const { message, data } = record(error);
  const details = record(data).details;
  return new Error(typeof details === 'string' ? details : String(message ?? 'Hermes ACP error'));
}

/** Answers what Hermes asks of its client: a risky command is refused (edits are already allowed by the session mode). */
function answer(method: unknown, params: Message): { result: Message } | { error: Message } {
  if (method !== 'session/request_permission') return { error: { code: -32601, message: 'Not supported by Foreman' } };
  const options = Array.isArray(params.options) ? params.options.map(record) : [];
  const reject = options.find(option => option.kind === 'reject_once');
  return { result: { outcome: reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } } };
}

/** A minimal ACP client over the agent's stdio: JSON-RPC calls, the agent's text, and its client requests. */
export class AcpClient {
  text = '';
  private next = 0;
  /** Why the agent is gone, once it is: later calls fail with it instead of waiting for an answer that cannot come. */
  private gone?: Error;
  private readonly pending = new Map<number, Pending>();
  private readonly child: ChildProcessWithoutNullStreams;

  constructor(child: ChildProcessWithoutNullStreams) {
    this.child = child;
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (data: string) => { stderr = (stderr + data).slice(-OUTPUT_LIMIT); });
    child.stdin.on('error', () => {});
    createInterface({ input: child.stdout }).on('line', line => this.receive(line));
    child.once('close', code => this.failAll(new Error(stderr.trim() || `Hermes exited with code ${code}`)));
    child.once('error', error => this.failAll(error));
  }

  call(method: string, params: Message) {
    const id = ++this.next;
    return new Promise<Message>((resolve, reject) => {
      if (this.gone) return reject(this.gone);
      this.pending.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  /** Ends the agent and waits for it to exit, so nothing still holds the project directory. */
  async close() {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    const exited = new Promise(resolve => this.child.once('close', resolve));
    this.child.stdin.end();
    this.child.kill();
    await exited;
  }

  private write(message: Message) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }

  private receive(line: string) {
    let message: Message;
    try { message = record(JSON.parse(line)); } catch { return; }
    if (message.method === 'session/update') return this.note(record(record(message.params).update));
    if (message.method !== undefined && message.id !== undefined) return this.write({ id: message.id, ...answer(message.method, record(message.params)) });
    this.settle(message);
  }

  private note(update: Message) {
    const content = record(update.content);
    if (update.sessionUpdate === 'agent_message_chunk' && typeof content.text === 'string') this.text = (this.text + content.text).slice(-OUTPUT_LIMIT);
  }

  private settle(message: Message) {
    const pending = this.pending.get(message.id as number);
    if (!pending) return;
    this.pending.delete(message.id as number);
    if (message.error) pending.reject(rpcError(message.error));
    else pending.resolve(record(message.result));
  }

  private failAll(error: Error) {
    this.gone ??= error;
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}

/** ACP's prompt usage: inputTokens already include the cache reads. */
export function hermesUsage(usage: unknown): TurnUsage | undefined {
  const u = record(usage);
  if (!('inputTokens' in u)) return;
  return { input: count(u.inputTokens), cached: count(u.cachedReadTokens), cacheWrite: count(u.cachedWriteTokens), output: count(u.outputTokens) };
}

function modelArg(args: string[]) {
  const at = args.indexOf('--model');
  return at < 0 ? undefined : args[at + 1];
}

/**
 * One Hermes turn over ACP (`hermes acp`): the only headless Hermes surface that takes an MCP server per session,
 * so Foreman's turn token never lands in Hermes' config.yaml. Edits are accepted for the session; risky commands are refused.
 */
export async function hermesTurn(command: string[], turn: TeamTurn, model: string[]): Promise<HermesOutput> {
  const [binary, ...args] = command;
  const child = spawn(binary!, args, { cwd: turn.cwd, env: { ...process.env, FA_TEAM_MANAGED: '1' }, signal: turn.signal, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const acp = new AcpClient(child);
  try {
    await acp.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
    const mcpServers = [{ type: 'http', name: 'foreman_team', url: turn.url, headers: [{ name: 'Authorization', value: `Bearer ${turn.token}` }] }];
    const opened = turn.session
      ? await acp.call('session/load', { sessionId: turn.session, cwd: turn.cwd, mcpServers })
      : await acp.call('session/new', { cwd: turn.cwd, mcpServers });
    const session = turn.session ?? String(opened.sessionId);
    const wanted = modelArg(model);
    if (wanted) await acp.call('session/set_model', { sessionId: session, modelId: wanted });
    await acp.call('session/set_mode', { sessionId: session, modeId: 'accept_edits' });
    acp.text = '';                                                    // session/load replays the history as agent text
    const reply = await acp.call('session/prompt', { sessionId: session, prompt: [{ type: 'text', text: turn.prompt }] });
    // Loading a session Hermes no longer has succeeds with an empty result; only the prompt is refused.
    if (reply.stopReason === 'refusal') throw new Error(`Hermes refused the turn${turn.session ? `, or no longer has session ${turn.session}` : ''}`);
    const usage = hermesUsage(reply.usage);
    const current = wanted ?? record(opened.models).currentModelId;
    return { session, text: acp.text.trim(), ...(usage && { usage }), ...(typeof current === 'string' && { model: current }) };
  } finally {
    await acp.close();
  }
}
