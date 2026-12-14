import { realpathSync, statSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { HARNESSES, type Harness } from '../../shared/team.ts';
import { flag, num, type Config } from '../config.ts';
import { createHarnessRunner } from './harness.ts';
import { memberServer, memorySearchInput } from './mcp.ts';
import { RoomMemory } from './memory.ts';
import { runTeam } from './run.ts';
import type { TeamWorkspace } from './workspace.ts';

const USAGE = 'usage: node src/cli.ts team run --goal "…" [--lead HARNESS] [--agents LIST] | team mcp --lead HARNESS [--agents LIST] | team history [--project PATH] [--kind KIND] [--query TEXT] [--file PATH] [--id ID]';
const DEFAULT_WORKERS = ['codex', 'opencode'] as const;

function defaultMembers(lead: Harness | undefined) {
  if (!lead) return DEFAULT_WORKERS.join(',');
  const members = [...DEFAULT_WORKERS, 'claude', lead];
  return [...new Set(members)].join(',');
}

function parseMembers(input: string): Harness[] {
  const list = [...new Set(input.split(',').map(member => member.trim()))];
  if (list.length < 2 || list.some(member => !HARNESSES.some(harness => harness === member))) {
    throw new Error(`--agents needs at least two different harnesses from ${HARNESSES.join(', ')}`);
  }
  return list as Harness[];
}

function parseLead(value: string | undefined): Harness | undefined {
  if (value === undefined) return;
  const member = HARNESSES.find(member => member === value);
  if (!member) throw new Error(`--lead must be one of ${HARNESSES.join(', ')}`);
  return member;
}

function stdioLead(member: Harness, cancel: () => void) {
  return {
    member,
    async connect(workspace: TeamWorkspace) {
      const server = memberServer(member, workspace);
      await server.connect(new StdioServerTransport());
      process.stdin.once('end', cancel).once('close', cancel);
      if (process.stdin.readableEnded || process.stdin.destroyed) cancel();
      return async () => {
        process.stdin.removeListener('end', cancel).removeListener('close', cancel);
        await server.close();
      };
    },
  };
}

function history(config: Config, cwd: string, argv: string[]) {
  const id = flag(argv, 'id');
  const option = (key: string) => flag(argv, key);
  const numberOption = (key: string) => {
    const value = option(key);
    return value === undefined ? undefined : value.trim() ? Number(value) : NaN;
  };
  const search = memorySearchInput.parse({
    query: option('query'), file: option('file'), kind: option('kind'), related_to: option('related-to'),
    limit: numberOption('limit'), offset: numberOption('offset'), budget_bytes: numberOption('budget-bytes'),
  });
  const memory = new RoomMemory(config.spoolDir, cwd);
  try {
    console.log(JSON.stringify(id === undefined ? memory.search(search) : memory.get(id)));
  } finally {
    memory.close();
  }
}

export async function teamCommand(config: Config, [action, ...argv]: string[]) {
  if (action !== 'run' && action !== 'mcp' && action !== 'history') throw new Error(USAGE);
  const cwd = realpathSync(flag(argv, 'project') ?? process.cwd());
  if (!statSync(cwd).isDirectory()) throw new Error('--project must be a directory');
  if (action === 'history') return history(config, cwd, argv);
  const interactive = action === 'mcp';
  const lead = parseLead(flag(argv, 'lead')) ?? (interactive ? 'claude' : undefined);
  const goal = flag(argv, 'goal')?.trim() ?? (interactive ? 'Work on the current project within the scope and expected outcome of each request.' : undefined);
  if (!goal || goal.includes('\0') || goal.startsWith('--') || goal.length > 4000) throw new Error('--goal needs 1 to 4000 characters');
  const members = parseMembers(flag(argv, 'agents') ?? defaultMembers(lead));
  if (lead && !members.includes(lead)) throw new Error('--lead must be listed in --agents');
  const maxTurns = num('max-turns', flag(argv, 'max-turns'), 4, n => Number.isInteger(n) && n >= 1 && n <= 12);
  const models = Object.fromEntries(members.map(member => [member, flag(argv, `${member}-model`)]));
  const run = createHarnessRunner(members.filter(member => !interactive || member !== lead), models);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on('SIGINT', cancel).on('SIGTERM', cancel);
  try {
    const result = await runTeam({
      cwd, goal, members, lead, squad: true, maxTurns, spoolDir: config.spoolDir, signal: controller.signal, run,
      external: interactive ? stdioLead(lead!, cancel) : undefined,
      onStart: sid => (interactive ? console.error : console.log)(`Team ${sid}\nDashboard: http://127.0.0.1:${config.port}/?session=${sid}`),
    });
    if (interactive) return;
    for (const member of result.members) {
      const output = member.output.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
      console.log(`\n${member.id} · ${member.status} · ${member.turns} turn(s)\n${output}`);
    }
    if (result.needsPlan) console.error('The coordinator did not publish a squad plan.');
    if (result.openWarRoom) console.error('An active war room was left unresolved.');
    if (result.unfinished) console.error(`Unfinished tasks: ${result.unfinished}`);
    if (result.failedRequests) console.error(`Failed requests: ${result.failedRequests}`);
    if (result.unobserved) console.error(`Request results awaiting delivery: ${result.unobserved}`);
    if (result.undelivered) console.error(`Messages not delivered in a turn: ${result.undelivered}`);
    if (!result.ok) process.exitCode = controller.signal.aborted ? 130 : 1;
  } finally {
    process.removeListener('SIGINT', cancel).removeListener('SIGTERM', cancel);
  }
}
