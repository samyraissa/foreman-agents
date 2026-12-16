import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { agentBinaries, findAgent, graftCommand, headroomCommand, probe, rtkInstalled, teamReport } from '../src/team/tools.ts';

const exe = (name: string) => process.platform === 'win32' ? `${name}.exe` : name;

function folder(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'fa-tools-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const add = (...path: string[]) => {
    const file = join(dir, ...path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '');
    chmodSync(file, 0o755);
    return file;
  };
  return { dir, add };
}

test('an agent is found on PATH under its own executable name, quoted folders included', t => {
  const { dir, add } = folder(t);
  for (const member of ['codex', 'opencode', 'claude', 'hermes'] as const) {
    assert.equal(findAgent(member, dir, dir), undefined);
    const file = add(exe(member));
    assert.equal(findAgent(member, `"${dir}"`, dir), file);
  }
});

test('an agent installed with npm on Windows is found behind its .cmd shim', { skip: process.platform !== 'win32' }, t => {
  const [arch, target] = process.arch === 'arm64' ? ['arm64', 'aarch64'] : ['x64', 'x86_64'];
  const vendor = ['@openai', `codex-win32-${arch}`, 'vendor', `${target}-pc-windows-msvc`, 'bin', 'codex.exe'];
  const installs = [
    ['opencode', 'opencode-ai', 'bin', 'opencode.exe'],
    ['claude', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'],
    ['codex', ...vendor],
    ['codex', '@openai', 'codex', 'node_modules', ...vendor],
  ] as const;
  for (const [member, ...path] of installs) {
    const { dir, add } = folder(t);
    const file = add('node_modules', ...path);
    assert.equal(findAgent(member as 'codex', dir, dir), file);
    assert.equal(findAgent('hermes', dir, dir), undefined);
  }
});

test('Antigravity is also found in ~/.gemini/bin, with PATH first', t => {
  const { dir, add } = folder(t);
  const home = add('home', '.gemini', 'bin', exe('agy'));
  assert.equal(findAgent('antigravity', join(dir, 'bin'), join(dir, 'home')), home);
  const onPath = add('bin', exe('agy'));
  assert.equal(findAgent('antigravity', join(dir, 'bin'), join(dir, 'home')), onPath);
});

test('every missing agent is named at once, each with how to install it', t => {
  const { dir, add } = folder(t);
  const codex = add(exe('codex'));
  assert.deepEqual([...agentBinaries(['codex'], dir, dir)], [['codex', codex]]);
  assert.throws(() => agentBinaries(['codex', 'opencode', 'hermes'], dir, dir), (error: Error) => {
    assert.match(error.message, /opencode: npm install -g opencode-ai/);
    assert.match(error.message, /hermes: .*hermes-agent/);
    assert.doesNotMatch(error.message, /codex:/);
    return true;
  });
});

test('graft is found as an npm global script, and its absence turns the graph off', t => {
  const { dir, add } = folder(t);
  assert.equal(graftCommand(dir), undefined);
  const script = add('node_modules', '@nanonets', 'graft', 'dist', 'bin', 'graft.js');
  assert.deepEqual(graftCommand(dir), [process.execPath, script]);
});

test('the Headroom command comes from FOREMAN_HEADROOM, else headroom mcp serve on PATH, and off turns it off', t => {
  const { dir, add } = folder(t);
  assert.deepEqual(headroomCommand({ FOREMAN_HEADROOM: '["py","adapter.py"]' }, dir), ['py', 'adapter.py']);
  assert.equal(headroomCommand({ FOREMAN_HEADROOM: 'off' }, dir), undefined);
  for (const wrong of ['{"x":1}', '[]', '["py",1]', 'oops']) assert.throws(() => headroomCommand({ FOREMAN_HEADROOM: wrong }, dir), /JSON array/);
  assert.equal(headroomCommand({}, dir), undefined);
  const binary = add(exe('headroom'));
  assert.deepEqual(headroomCommand({}, dir), [binary, 'mcp', 'serve']);
});

test('a folder without every npm package, such as the plugin, is told apart from a full install', t => {
  const { dir, add } = folder(t);
  const root = fileURLToPath(new URL('..', import.meta.url));
  for (const part of ['src/team/tools.ts', 'shared/team.ts', 'package.json']) cpSync(join(root, part), join(dir, part));
  const script = `import(${JSON.stringify(pathToFileURL(join(dir, 'src', 'team', 'tools.ts')).href)}).then(tools => console.log(tools.packagesInstalled()))`;
  const installed = () => execFileSync(process.execPath, ['-e', script], { cwd: dir, encoding: 'utf8' }).trim();
  assert.equal(installed(), 'false');
  add('node_modules', '@modelcontextprotocol', 'sdk', 'client', 'index.js');
  assert.equal(installed(), 'false');
  add('node_modules', 'zod', 'index.js');
  assert.equal(installed(), 'true');
});

test('rtk is found on PATH', t => {
  const { dir, add } = folder(t);
  assert.equal(rtkInstalled(dir), false);
  add(exe('rtk'));
  assert.equal(rtkInstalled(dir), true);
});

test('a probe tells a program that runs from one that fails or is missing', t => {
  const { dir } = folder(t);
  assert.deepEqual(probe([process.execPath, '--version']), { ok: true, text: process.version });
  assert.deepEqual(probe([process.execPath, '-e', 'console.error("no access\\nmore"); process.exit(3)']), { ok: false, text: 'no access' });
  assert.deepEqual(probe([process.execPath, '-e', 'process.exit(3)']), { ok: false, text: 'exit code 3' });
  const missing = probe([join(dir, 'nothing')]);
  assert.equal(missing.ok, false);
  assert.match(missing.text, /ENOENT/);
});

test('the team report says whether each dependency works here and what to do when it does not', t => {
  const { dir, add } = folder(t);
  const codex = add(exe('codex')), claude = add(exe('claude')), opencode = add(exe('opencode')), hermes = add(exe('hermes'));
  add(exe('rtk'));
  const run = (command: string[]) => {
    if (command[0] === hermes) return { ok: false, text: 'blocked by policy' };
    if (command[0] === claude && command[1] === 'auth') return { ok: false, text: 'logged out' };
    return { ok: true, text: command.at(-1) === '--version' ? '1.2.3' : 'Logged in' };
  };
  const report = (env: NodeJS.ProcessEnv, with_ = run) => teamReport({ PATH: dir, ...env }, dir, with_);
  assert.deepEqual(report({ FOREMAN_HEADROOM: 'off' }), [
    'packages: installed',
    `codex: 1.2.3, signed in (${codex})`,
    `opencode: 1.2.3 (${opencode}); sign-in not checked: opencode auth login`,
    `claude: 1.2.3, NOT SIGNED IN: claude auth login (${claude})`,
    'antigravity: not installed: get the Antigravity CLI from https://antigravity.google/docs/cli, then open agy once to sign in',
    `hermes: DOES NOT RUN: blocked by policy (${hermes})`,
    'code graph, optional: not installed: npm install -g @nanonets/graft',
    'Headroom, optional: off (FOREMAN_HEADROOM)',
    'rtk, optional: 1.2.3',
  ]);
  add('node_modules', '@nanonets', 'graft', 'dist', 'bin', 'graft.js');
  const custom = report({ FOREMAN_HEADROOM: '["py","adapter.py"]' });
  assert.deepEqual(custom.slice(-3, -1), ['code graph, optional: 1.2.3', 'Headroom, optional: py adapter.py (FOREMAN_HEADROOM)']);
  assert.match(report({ FOREMAN_HEADROOM: 'oops' }).at(-2)!, /^Headroom, optional: .*JSON array/);
  assert.match(report({}).at(-2)!, /^Headroom, optional: not installed: uv tool install/);
  const headroom = add(exe('headroom'));
  assert.equal(report({}).at(-2), 'Headroom, optional: 1.2.3');
  const blocked = (command: string[]) => command[0] === headroom ? { ok: false, text: 'os error 4551' } : run(command);
  assert.equal(report({}, blocked).at(-2), 'Headroom, optional: DOES NOT RUN: os error 4551');
});
