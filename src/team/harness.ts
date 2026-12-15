import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Harness } from '../../shared/team.ts';
import type { TeamResult, TeamTurn } from './run.ts';
import { antigravityResult, prepareAntigravity } from './antigravity.ts';
import { hermesTurn } from './hermes.ts';
import type { TurnUsage } from './router.ts';
import { addUsage, antigravityUsage, claudeUsage, codexUsage, openCodeUsage } from './usage.ts';

const TOKEN = 'FOREMAN_TEAM_TOKEN';
const MCP = 'foreman_team';
const TIMEOUT_MS = 15 * 60_000;
const OUTPUT_LIMIT = 3000;

function available(path: string) {
  try { accessSync(path, constants.X_OK); return statSync(path).isFile(); } catch { return false; }
}

function windowsCandidates(dir: string, member: Harness) {
  if (member === 'antigravity') return [join(dir, 'agy.exe')];
  const direct = join(dir, member + '.exe');
  if (member === 'claude' || member === 'hermes') return [direct];
  const modules = join(dir, 'node_modules');
  if (member === 'opencode') return [direct, join(modules, 'opencode-ai', 'bin', 'opencode.exe')];
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const target = arch === 'arm64' ? 'aarch64' : 'x86_64';
  const entry = ['@openai', 'codex-win32-' + arch, 'vendor', target + '-pc-windows-msvc', 'bin', 'codex.exe'];
  return [direct, join(modules, '@openai', 'codex', 'node_modules', ...entry), join(modules, ...entry)];
}

function executable(member: Harness) {
  const paths = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const dir of paths) {
    const path = dir.replace(/^"|"$/g, '');
    const candidates = process.platform === 'win32' ? windowsCandidates(path, member) : [join(path, member === 'antigravity' ? 'agy' : member)];
    const binary = candidates.find(available);
    if (binary) return binary;
  }
  throw new Error(member === 'antigravity' ? 'Antigravity CLI executable agy not found on PATH' : `${member} executable not found on PATH`);
}

export function codexArgs(turn: TeamTurn, model: string[]) {
  const args = [
    '-a', 'never', '-s', 'workspace-write', 'exec', ...(turn.session ? ['resume'] : []),
    '--json', '--skip-git-repo-check', ...model,
    '-c', `mcp_servers.${MCP}.url=${JSON.stringify(turn.url)}`,
    '-c', `mcp_servers.${MCP}.bearer_token_env_var=${JSON.stringify(TOKEN)}`,
    '-c', `mcp_servers.${MCP}.required=true`,
    '-c', `mcp_servers.${MCP}.default_tools_approval_mode="approve"`,
  ];
  return [...args, ...(turn.session ? [turn.session] : []), '-'];
}

function openCodeConfig(turn: TeamTurn, v2: boolean) {
  const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}');
  const remote = { type: 'remote', url: turn.url, oauth: false, headers: { Authorization: `Bearer ${turn.token}` } };
  const mcp = v2 ? { ...config.mcp, servers: { ...config.mcp?.servers, [MCP]: remote } }
    : { ...config.mcp, [MCP]: { ...remote, enabled: true } };
  return JSON.stringify({ ...config, mcp });
}

export function claudeArgs(turn: TeamTurn, model: string[]) {
  const remote = { type: 'http', url: turn.url, headers: { Authorization: 'Bearer ${FOREMAN_TEAM_TOKEN}' } };
  const config = JSON.stringify({ mcpServers: { [MCP]: remote } });
  return [
    '--print', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'default', ...model,
    '--mcp-config', config, '--allowedTools', `mcp__${MCP}__*`,
    ...(turn.session ? ['--resume', turn.session] : []),
  ];
}

export interface Output { session?: string; text: string; error?: string; failed?: boolean; usage?: TurnUsage; model?: string }

/** Codex and OpenCode report usage per step or turn: sum them. Claude Code reports the whole turn once. */
function addTurnUsage(out: Output, usage: TurnUsage | undefined) {
  if (usage) out.usage = addUsage(out.usage, usage);
}

function eventRecord(line: string): Record<string, unknown> {
  try {
    const event = JSON.parse(line);
    return event && typeof event === 'object' ? event : {};
  } catch { return {}; }
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
}

function noteCodex(out: Output, event: Record<string, unknown>) {
  if (event.type === 'thread.started') out.session = string(event.thread_id);
  if (event.type === 'error') out.error = string(event.message);
  if (event.type === 'turn.failed') {
    out.failed = true;
    out.error = string(field(event.error, 'message')) ?? out.error;
  }
  if (event.type === 'item.completed' && field(event.item, 'type') === 'agent_message') out.text = string(field(event.item, 'text')) ?? out.text;
  addTurnUsage(out, codexUsage(event));
}

function noteOpenCode(out: Output, event: Record<string, unknown>) {
  out.session ??= string(event.sessionID);
  if (event.type === 'text') {
    const text = string(field(event.part, 'text'));
    if (text) out.text = [out.text, text].filter(Boolean).join('\n').slice(-OUTPUT_LIMIT);
  }
  if (event.type === 'error') {
    out.failed = true;
    out.error = string(field(field(event.error, 'data'), 'message')) ?? string(field(event.error, 'name')) ?? 'OpenCode reported an error';
  }
  addTurnUsage(out, openCodeUsage(event));
}

function noteClaude(out: Output, event: Record<string, unknown>) {
  out.session ??= string(event.session_id);
  if (event.type !== 'result') return;
  const { model, ...usage } = claudeUsage(event) ?? {};
  out.model = model;
  if ('input' in usage) out.usage = usage as TurnUsage;
  out.text = string(event.result) ?? '';
  if (event.is_error) {
    out.failed = true;
    out.error = out.text || string(event.subtype) || 'Claude Code reported an error';
  }
}

function noteAntigravity(out: Output, event: Record<string, unknown>) {
  addTurnUsage(out, antigravityUsage(event));
  const result = antigravityResult(event);
  if (!result) return;
  if ('error' in result) { out.error = result.error; out.failed = true; }
  else { out.session = result.session; out.text = result.text; }
}

// Hermes speaks ACP (hermes.ts), not line events.
const readEvent = { codex: noteCodex, opencode: noteOpenCode, claude: noteClaude, antigravity: noteAntigravity, hermes: () => {} };

/** Folds one stdout line of a harness into its turn output; lines that are not JSON events are ignored. */
export function noteLine(member: Harness, output: Output, line: string) {
  readEvent[member](output, eventRecord(line));
}

function startLegacy(binary: string, turn: TeamTurn, model: string[], openCodeV2: boolean, signal: AbortSignal) {
  const env: NodeJS.ProcessEnv = { ...process.env, [TOKEN]: turn.token, FA_TEAM_MANAGED: '1' };
  let args: string[];
  if (turn.member === 'codex') args = codexArgs(turn, model);
  else if (turn.member === 'claude') args = claudeArgs(turn, model);
  else {
    env.OPENCODE_CONFIG_CONTENT = openCodeConfig(turn, openCodeV2);
    args = ['run', '--format', 'json', '--dir', turn.cwd, ...model, ...(turn.session ? ['--session', turn.session] : [])];
  }
  return spawn(binary, args, { cwd: turn.cwd, env, signal, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
}

export async function collect(child: ChildProcessWithoutNullStreams, turn: TeamTurn, input: string, signal: AbortSignal, deadline: AbortSignal): Promise<TeamResult> {
  const output: Output = { text: '', session: turn.member === 'antigravity' ? undefined : turn.session };
  let stderr = '', spawnError: Error | undefined;
  child.on('error', error => { spawnError = error; });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  child.stderr.setEncoding('utf8').on('data', (data: string) => { stderr = (stderr + data).slice(-OUTPUT_LIMIT); });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => noteLine(turn.member, output, line));
  const exit = await new Promise<number | null>(resolve => child.once('close', resolve));
  const clean = (text: string) => text.replaceAll(turn.token, '[redacted]').trim();
  if (signal.aborted) throw stopped(deadline);
  if (spawnError) throw spawnError;
  return settleTurn(output, exit, stderr, clean);
}

const stopped = (deadline: AbortSignal) => new Error(deadline.aborted ? 'Turn timed out after 15 minutes' : 'Team run cancelled');

/** The turn's result once the harness exits, or an Error carrying the harness's own failure text. */
export function settleTurn(output: Output, exit: number | null, stderr: string, clean: (text: string) => string): TeamResult {
  const failed = failure(exit, output, stderr);
  if (failed) throw new Error(clean(failed));
  return turnResult(output, clean);
}

function failure(exit: number | null, output: Output, stderr: string): string | undefined {
  if (exit === 0 && !output.failed && !(output.error && !output.text) && output.session) return;
  return output.error || stderr || `Harness exited with code ${exit} without a session`;
}

function turnResult(output: Output, clean: (text: string) => string): TeamResult {
  return {
    session: output.session, output: clean(output.text).slice(0, OUTPUT_LIMIT),
    ...(output.usage && { usage: output.usage }), ...(output.model && { model: output.model }),
  };
}

/** A Hermes turn over ACP, settled like every other turn: its failure text redacted, a stop reported as such. */
export async function executeHermes(command: string[], turn: TeamTurn, model: string[], deadline: AbortSignal): Promise<TeamResult> {
  const clean = (text: string) => text.replaceAll(turn.token, '[redacted]').trim();
  try {
    return settleTurn(await hermesTurn(command, turn, model), 0, '', clean);
  } catch (error) {
    if (turn.signal.aborted) throw stopped(deadline);
    throw new Error(clean(error instanceof Error ? error.message : String(error)), { cause: error });
  }
}

async function execute(binary: string, turn: TeamTurn, model: string[], openCodeV2: boolean): Promise<TeamResult> {
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  const signal = AbortSignal.any([turn.signal, deadline]);
  if (turn.member === 'hermes') return executeHermes([binary, 'acp'], { ...turn, signal }, model, deadline);
  if (turn.member !== 'antigravity') {
    return collect(startLegacy(binary, turn, model, openCodeV2, signal), turn, turn.prompt, signal, deadline);
  }
  const launch = prepareAntigravity(turn, model);
  try {
    const child = spawn(binary, launch.args, { cwd: turn.cwd, signal, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    return await collect(child, turn, launch.input, signal, deadline);
  } finally {
    launch.dispose();
  }
}

/** Each turn carries the model arguments the router picked for it (turn.model). */
export function createHarnessRunner(members: Harness[]) {
  const binaries = new Map(members.map(member => [member, executable(member)]));
  const opencode = binaries.get('opencode');
  const version = opencode ? spawnSync(opencode, ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true }).stdout : '';
  const openCodeV2 = Number.parseInt(version?.trim() ?? '', 10) >= 2;
  return (turn: TeamTurn) => execute(binaries.get(turn.member)!, turn, turn.model ?? [], openCodeV2);
}
