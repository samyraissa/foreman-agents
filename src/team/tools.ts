// Every program team mode needs from outside: where it is looked up, whether it runs on this machine, and how to get it.
// No npm package is imported here, so the doctor can report from the plugin's folder, which has none.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { HARNESSES, type Harness } from '../../shared/team.ts';

const WINDOWS = process.platform === 'win32';
const PACKAGE = 'npm install -g https://github.com/samyraissa/foreman-agents/releases/latest/download/foreman-agents.tgz';
export const PACKAGES_MISSING = `Team mode needs npm packages that this folder does not have (the plugin does not install them). Get the foreman-agents command: ${PACKAGE}. In a clone, run npm ci --omit=dev.`;

const AGENTS: Record<Harness, { install: string; signIn: string; status?: string[] }> = {
  codex: { install: 'npm install -g @openai/codex', signIn: 'codex login', status: ['login', 'status'] },
  opencode: { install: 'npm install -g opencode-ai', signIn: 'opencode auth login' },
  claude: { install: 'npm install -g @anthropic-ai/claude-code', signIn: 'claude auth login', status: ['auth', 'status'] },
  antigravity: { install: 'get the Antigravity CLI from https://antigravity.google/docs/cli, then open agy once to sign in', signIn: 'open agy once' },
  hermes: { install: 'follow https://github.com/NousResearch/hermes-agent, then hermes model', signIn: 'hermes model' },
};

const pathFolders = (path: string) => path.split(delimiter).filter(Boolean).map(dir => dir.replace(/^"|"$/g, ''));

function available(path: string) {
  try { accessSync(path, constants.X_OK); return statSync(path).isFile(); } catch { return false; }
}

function onPath(name: string, path: string) {
  return pathFolders(path).map(dir => join(dir, WINDOWS ? `${name}.exe` : name)).find(available);
}

/** npm's global shims on Windows are .cmd files, which need a shell; the programs they start are here, beside them. */
function npmPrograms(member: Harness): string[][] {
  if (member === 'opencode') return [['opencode-ai', 'bin', 'opencode.exe']];
  if (member === 'claude') return [['@anthropic-ai', 'claude-code', 'bin', 'claude.exe']];
  if (member !== 'codex') return [];
  const [arch, target] = process.arch === 'arm64' ? ['arm64', 'aarch64'] : ['x64', 'x86_64'];
  const entry = ['@openai', `codex-win32-${arch}`, 'vendor', `${target}-pc-windows-msvc`, 'bin', 'codex.exe'];
  return [['@openai', 'codex', 'node_modules', ...entry], entry];
}

function candidates(dir: string, member: Harness) {
  const name = member === 'antigravity' ? 'agy' : member;
  if (!WINDOWS) return [join(dir, name)];
  return [join(dir, `${name}.exe`), ...npmPrograms(member).map(entry => join(dir, 'node_modules', ...entry))];
}

/** The agent's executable, or undefined. Antigravity's own folder is not always on PATH. */
export function findAgent(member: Harness, path = process.env.PATH ?? '', home = homedir()): string | undefined {
  const folders = [...pathFolders(path), ...(member === 'antigravity' ? [join(home, '.gemini', 'bin')] : [])];
  return folders.flatMap(dir => candidates(dir, member)).find(available);
}

/** Each member's executable; an error names every missing one, so they can be installed in one go. */
export function agentBinaries(members: Harness[], path?: string, home?: string): Map<Harness, string> {
  const found = members.map(member => [member, findAgent(member, path, home)] as const);
  const missing = found.filter(([, binary]) => !binary).map(([member]) => `- ${member}: ${AGENTS[member].install}`);
  if (missing.length) throw new Error(`These agents are not installed or not on PATH:\n${missing.join('\n')}`);
  return new Map(found as [Harness, string][]);
}

/**
 * The graft CLI, run without a shell so a teammate's query is never parsed by one: npm's global script on Windows
 * (where graft is a .cmd shim), or the executable it links to elsewhere. undefined turns the code graph off.
 */
export function graftCommand(path = process.env.PATH ?? ''): string[] | undefined {
  const scripts = pathFolders(path).map(dir => join(dir, 'node_modules', '@nanonets', 'graft', 'dist', 'bin', 'graft.js'));
  const script = scripts.find(file => statSync(file, { throwIfNoEntry: false })?.isFile());
  if (script) return [process.execPath, script];
  const binary = WINDOWS ? undefined : onPath('graft', path);
  return binary ? [binary] : undefined;
}

function parseCommand(configured: string): string[] {
  let command: unknown;
  try { command = JSON.parse(configured); } catch { /* reported below */ }
  if (!Array.isArray(command) || !command.length || !command.every(part => typeof part === 'string')) {
    throw new Error('FOREMAN_HEADROOM must be off or a JSON array such as ["headroom","mcp","serve"]');
  }
  return command;
}

/**
 * The command of a Headroom MCP server: FOREMAN_HEADROOM as a JSON array (for example a Python adapter), or
 * `headroom mcp serve` from PATH. FOREMAN_HEADROOM=off turns compression off.
 */
export function headroomCommand(env: NodeJS.ProcessEnv = process.env, path = env.PATH ?? ''): string[] | undefined {
  const configured = env.FOREMAN_HEADROOM?.trim();
  if (configured === 'off') return;
  if (configured) return parseCommand(configured);
  const binary = onPath('headroom', path);
  return binary ? [binary, 'mcp', 'serve'] : undefined;
}

export const rtkInstalled = (path = process.env.PATH ?? '') => onPath('rtk', path) !== undefined;

export interface Probe { ok: boolean; text: string }

/** Runs a command to see that it works here: a program can be installed and still be blocked by the system's policy. */
export function probe([binary, ...args]: string[]): Probe {
  const { error, status, stdout, stderr } = spawnSync(binary!, args, { encoding: 'utf8', timeout: 20_000, windowsHide: true });
  if (error) return { ok: false, text: error.message };
  const line = (text: string) => text.trim().split(/\r?\n/)[0]!;
  return status === 0 ? { ok: true, text: line(stdout) } : { ok: false, text: line(stderr) || `exit code ${status}` };
}

/** Whether the npm packages of team mode can be loaded from this folder. */
export function packagesInstalled() {
  try { return Boolean(import.meta.resolve('@modelcontextprotocol/sdk/client/index.js') && import.meta.resolve('zod')); } catch { return false; }
}

function agentLine(member: Harness, binary: string | undefined, run: typeof probe) {
  const { install, signIn, status } = AGENTS[member];
  if (!binary) return `not installed: ${install}`;
  const version = run([binary, '--version']);
  if (!version.ok) return `DOES NOT RUN: ${version.text} (${binary})`;
  if (!status) return `${version.text} (${binary}); sign-in not checked: ${signIn}`;
  return `${version.text}, ${run([binary, ...status]).ok ? 'signed in' : `NOT SIGNED IN: ${signIn}`} (${binary})`;
}

function helperLine(command: string[] | undefined, install: string, run: typeof probe) {
  if (!command) return `not installed: ${install}`;
  const { ok, text } = run([...command, '--version']);
  return ok ? text : `DOES NOT RUN: ${text}`;
}

function headroomLine(env: NodeJS.ProcessEnv, run: typeof probe) {
  try {
    const command = headroomCommand(env);
    if (!env.FOREMAN_HEADROOM?.trim()) return helperLine(command?.slice(0, 1), 'uv tool install "headroom-ai[all]"', run);
    return `${command?.join(' ') ?? 'off'} (FOREMAN_HEADROOM)`;
  } catch (error) {
    return (error as Error).message;
  }
}

/** One line per dependency of team mode, for the doctor: what works here, and what to do about the rest. */
export function teamReport(env: NodeJS.ProcessEnv = process.env, home = homedir(), run = probe): string[] {
  const path = env.PATH ?? '';
  const rtk = onPath('rtk', path);
  return [
    `packages: ${packagesInstalled() ? 'installed' : `MISSING. ${PACKAGES_MISSING}`}`,
    ...HARNESSES.map(member => `${member}: ${agentLine(member, findAgent(member, path, home), run)}`),
    `code graph, optional: ${helperLine(graftCommand(path), 'npm install -g @nanonets/graft', run)}`,
    `Headroom, optional: ${headroomLine(env, run)}`,
    `rtk, optional: ${helperLine(rtk ? [rtk] : undefined, 'see https://github.com/rtk-ai/rtk', run)}`,
  ];
}
