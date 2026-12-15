import { realpathSync, statSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { HARNESSES, type Harness } from '../../shared/team.ts';
import { flag, num, type Config } from '../config.ts';
import { createHarnessRunner } from './harness.ts';
import { memberServer, memorySearchInput } from './mcp.ts';
import { RoomMemory } from './memory.ts';
import { CodeGraph } from './codegraph.ts';
import { efficiencyGuide } from './efficiency.ts';
import { Headroom } from './headroom.ts';
import { ModelRouter, parseTierModels, routeReason } from './router.ts';
import { runTeam } from './run.ts';
import { graftCommand, headroomCommand, rtkInstalled } from './tools.ts';
import { addUsage, usageText } from './usage.ts';
import type { TeamWorkspace } from './workspace.ts';
import type { MemberRoute, TeamMember, TeamTask, TokenUsage } from '../../shared/team.ts';

const USAGE = 'usage: node src/cli.ts team run --goal "…" [--lead HARNESS] [--agents LIST] [--route on|off] [--HARNESS-model MODEL] [--HARNESS-models light=…,standard=…,deep=…] | team mcp --lead HARNESS [--agents LIST] | team history [--project PATH] [--kind KIND] [--query TEXT] [--file PATH] [--id ID]';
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

/** --route on|off, --<harness>-model (fixed) and --<harness>-models (per tier) for the selected members. */
export function routerFrom(argv: string[], members: Harness[]) {
  const route = flag(argv, 'route') ?? 'on';
  if (route !== 'on' && route !== 'off') throw new Error('--route must be on or off');
  const each = <T>(read: (member: Harness) => T | undefined) =>
    Object.fromEntries(members.flatMap(member => { const value = read(member); return value === undefined ? [] : [[member, value]]; }));
  return new ModelRouter({
    enabled: route === 'on',
    fixed: each(member => flag(argv, `${member}-model`)),
    models: each(member => parseTierModels(flag(argv, `${member}-models`))),
  });
}

/** "deep default model, high effort (plan the squad)" */
export function routeLine(route: MemberRoute) {
  const effort = route.effort ? `, ${route.effort} effort` : '';
  return `${route.tier} ${route.model ?? 'default model'}${effort} (${routeReason(route)})`;
}

/** Titles and model names come from the agents: without control characters they can neither drive the terminal nor fake a line. */
const oneLine = (parts: unknown[], separator: string) => parts.filter(Boolean).join(separator).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');

export function memberLine(member: TeamMember) {
  return oneLine([member.id, member.status, `${member.turns} turn(s)`, member.route && routeLine(member.route), member.usage && usageText(member.usage)], ' · ');
}

const taskLine = (task: TeamTask) => '- ' + oneLine([task.status, task.title, task.owner, task.route && routeLine(task.route)], ' · ');

type TeamOutcome = Awaited<ReturnType<typeof runTeam>>;

const WARNINGS: [keyof TeamOutcome, (count: unknown) => string][] = [
  ['needsPlan', () => 'The coordinator did not publish a squad plan.'],
  ['openWarRoom', () => 'An active war room was left unresolved.'],
  ['unfinished', count => `Unfinished tasks: ${count}`],
  ['failedRequests', count => `Failed requests: ${count}`],
  ['unobserved', count => `Request results awaiting delivery: ${count}`],
  ['undelivered', count => `Messages not delivered in a turn: ${count}`],
];

export function printResult(result: TeamOutcome) {
  for (const member of result.members) {
    const output = member.output.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
    console.log(`\n${memberLine(member)}\n${output}`);
  }
  const total = result.members.reduce<TokenUsage | undefined>((sum, member) => addUsage(sum, member.usage), undefined);
  if (total) console.log(`\nTeam usage: ${usageText(total)}`);
  if (result.cachedRequests) console.log(`Request results reused from cache: ${result.cachedRequests}`);
  if (result.tasks.length) console.log('\nTasks:');
  for (const task of result.tasks) console.log(taskLine(task));
  for (const [key, text] of WARNINGS) if (result[key]) console.error(text(result[key]));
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

function parseGoal(value: string | undefined, interactive: boolean) {
  const goal = value?.trim() ?? (interactive ? 'Work on the current project within the scope and expected outcome of each request.' : undefined);
  if (!goal || goal.includes('\0') || goal.startsWith('--') || goal.length > 4000) throw new Error('--goal needs 1 to 4000 characters');
  return goal;
}

export function teamOptions(argv: string[], interactive: boolean) {
  const lead = parseLead(flag(argv, 'lead')) ?? (interactive ? 'claude' : undefined);
  const goal = parseGoal(flag(argv, 'goal'), interactive);
  const members = parseMembers(flag(argv, 'agents') ?? defaultMembers(lead));
  if (lead && !members.includes(lead)) throw new Error('--lead must be listed in --agents');
  const maxTurns = num('max-turns', flag(argv, 'max-turns'), 4, n => Number.isInteger(n) && n >= 1 && n <= 12);
  return { lead, goal, members, maxTurns, router: routerFrom(argv, members) };
}

function projectDir(argv: string[]) {
  const cwd = realpathSync(flag(argv, 'project') ?? process.cwd());
  if (!statSync(cwd).isDirectory()) throw new Error('--project must be a directory');
  return cwd;
}

export async function teamCommand(config: Config, [action, ...argv]: string[]) {
  if (action !== 'run' && action !== 'mcp' && action !== 'history') throw new Error(USAGE);
  const cwd = projectDir(argv);
  if (action === 'history') return history(config, cwd, argv);
  const interactive = action === 'mcp';
  return runCommand(config, cwd, interactive, teamOptions(argv, interactive));
}

/** An interactive lead reports in its own conversation; a CLI run prints its summary and exits 1, or 130 when cancelled. */
export function reportRun(result: TeamOutcome, interactive: boolean, aborted: boolean) {
  if (interactive) return;
  printResult(result);
  if (!result.ok) process.exitCode = aborted ? 130 : 1;
}

/** "Token savings: code graph, rtk · off: Headroom (…)": a run says at its start what it has, not only the docs. */
function helpersSummary(helpers: Record<string, boolean>) {
  const names = (on: boolean) => Object.keys(helpers).filter(name => helpers[name] === on).join(', ');
  return `Token savings: ${names(true) || 'none'}${names(false) && ` · off: ${names(false)} (the doctor command says how to add them)`}`;
}

/** What every teammate shares to spend fewer tokens: the code graph, Headroom and the efficiency guide, closed together. */
export function teamHelpers(spoolDir: string, cwd: string, commands = { graft: graftCommand(), headroom: headroomCommand(), rtk: rtkInstalled() }) {
  const graph = CodeGraph.open(spoolDir, cwd, commands.graft);
  const headroom = Headroom.start(commands.headroom);
  let closing = false;
  headroom?.ready.then(ready => {
    if (!ready && !closing) console.error('Headroom did not start, so large outputs are not compressed. Run the doctor command to see why.');
  });
  const close = async () => { closing = true; await graph?.close(); await headroom?.close(); };
  const summary = helpersSummary({ 'code graph': Boolean(graph), Headroom: Boolean(headroom), rtk: commands.rtk });
  return { graph, headroom, guide: efficiencyGuide(commands.rtk), summary, close };
}

/** Runs the team; harnesses start through runners, which tests replace with fakes. */
export async function runCommand(config: Config, cwd: string, interactive: boolean, { lead, goal, members, maxTurns, router }: ReturnType<typeof teamOptions>,
  runners: (members: Harness[]) => Parameters<typeof runTeam>[0]['run'] = createHarnessRunner) {
  const run = runners(members.filter(member => !interactive || member !== lead));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on('SIGINT', cancel).on('SIGTERM', cancel);
  const { graph, headroom, guide, summary, close } = teamHelpers(config.spoolDir, cwd);
  try {
    const result = await runTeam({
      cwd, goal, members, lead, squad: true, maxTurns, spoolDir: config.spoolDir, signal: controller.signal, run, router,
      graph, headroom, guide,
      external: interactive ? stdioLead(lead!, cancel) : undefined,
      onStart: sid => (interactive ? console.error : console.log)(`Team ${sid}\nDashboard: http://127.0.0.1:${config.port}/?session=${sid}\n${summary}`),
    });
    reportRun(result, interactive, controller.signal.aborted);
  } finally {
    process.removeListener('SIGINT', cancel).removeListener('SIGTERM', cancel);
    await close();
  }
}
