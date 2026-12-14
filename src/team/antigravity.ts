import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TeamTurn } from './run.ts';

const SETTINGS_PATH = join(homedir(), '.gemini', 'antigravity-cli', 'settings.json');

function sessionPermissions(settingsPath: string, server: string) {
  let settings: { permissions?: { allow?: string[] } } = {};
  try {
    settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Could not read Antigravity CLI permissions', { cause: error });
  }
  const permissions = settings.permissions ?? {};
  return { ...permissions, allow: [...new Set([...(permissions.allow ?? []), `mcp(${server}/*)`])] };
}

export function prepareAntigravity(turn: TeamTurn, model: string[], settingsPath = SETTINGS_PATH) {
  const server = 'foreman_team_' + randomBytes(8).toString('hex');
  const permissions = sessionPermissions(settingsPath, server);
  const root = mkdtempSync(join(tmpdir(), 'foreman-agy-'));
  const dispose = () => rmSync(root, { recursive: true, force: true });
  const discovery = join(root, '.agents');
  const settings = join(root, 'foreman-settings.json');
  try {
    mkdirSync(discovery, { mode: 0o700 });
    writeFileSync(join(discovery, 'mcp_config.json'), JSON.stringify({
      mcpServers: { [server]: { serverUrl: turn.url, headers: { Authorization: `Bearer ${turn.token}` } } },
    }), { mode: 0o600 });
    writeFileSync(settings, JSON.stringify({ permissions }), { mode: 0o600 });
  } catch (error) {
    dispose();
    throw error;
  }
  const args = [
    '--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands',
    '--add-dir', root, '--settings', settings, ...model,
    ...(turn.session ? ['--conversation', turn.session] : []),
  ];
  const content = `The Foreman MCP tools for this turn are on server ${server}. Use that server wherever the task refers to foreman_team.\n\n${turn.prompt}`;
  const input = JSON.stringify({ event: 'user', message: { content } }) + '\n';
  return { args, input, dispose };
}

export function antigravityResult(event: Record<string, unknown>): { session: string; text: string } | { error: string } | undefined {
  if (event.event !== 'result') return;
  const data = event.result;
  if (typeof data !== 'object' || !data) return { error: 'Invalid Antigravity result event' };
  const result = data as Record<string, unknown>;
  if (result.status !== 'SUCCESS') {
    return { error: typeof result.error === 'string' && result.error ? result.error : `Antigravity ended with status ${String(result.status)}` };
  }
  if (typeof result.conversation_id !== 'string' || !result.conversation_id) {
    return { error: 'Antigravity did not return a conversation ID' };
  }
  return { session: result.conversation_id, text: typeof result.response === 'string' ? result.response : '' };
}
