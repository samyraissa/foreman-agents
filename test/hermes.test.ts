import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { executeHermes } from '../src/team/harness.ts';
import { AcpClient, hermesTurn, hermesUsage } from '../src/team/hermes.ts';

const fake = [process.execPath, join(import.meta.dirname, 'fixtures', 'fake-acp.mjs')];

function setup(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'fv-hermes-'));
  const logFile = join(dir, 'log.jsonl');
  process.env.FAKE_ACP_LOG = logFile;
  t.after(() => { delete process.env.FAKE_ACP_LOG; rmSync(dir, { recursive: true, force: true }); });
  const turn = (over = {}) => ({
    member: 'hermes' as const, cwd: dir, session: undefined, prompt: 'Build it', url: 'http://127.0.0.1:4790/mcp', token: 'tok',
    signal: new AbortController().signal, ...over,
  });
  const received = () => readFileSync(logFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  return { dir, turn, received };
}

test('a Hermes turn opens an ACP session with Foreman as its MCP server, refuses risky permissions and reports usage', async t => {
  const { dir, turn, received } = setup(t);
  const out = await hermesTurn(fake, turn(), []);
  assert.deepEqual(out, {
    session: 'h1', text: 'Hello done (deny)', model: 'openrouter:default-x',
    usage: { input: 1000, cached: 400, cacheWrite: 0, output: 20 },
  });
  const byMethod = new Map(received().filter(message => message.method).map(message => [message.method, message.params]));
  assert.deepEqual(byMethod.get('initialize'), { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
  assert.deepEqual(byMethod.get('session/new'), {
    cwd: dir,
    mcpServers: [{ type: 'http', name: 'foreman_team', url: 'http://127.0.0.1:4790/mcp', headers: [{ name: 'Authorization', value: 'Bearer tok' }] }],
  });
  assert.deepEqual(byMethod.get('session/set_mode'), { sessionId: 'h1', modeId: 'accept_edits' });
  assert.equal(byMethod.has('session/set_model'), false);
  assert.deepEqual(byMethod.get('session/prompt').prompt, [{ type: 'text', text: 'Build it' }]);
  // The editor-side file call it cannot serve is answered with an error instead of hanging the turn.
  assert.equal(received().find(message => message.id === 901)?.error?.code, -32601);
});

test('a resumed Hermes turn loads its session, drops the replayed history and switches to the routed model', async t => {
  const { turn, received } = setup(t);
  const out = await hermesTurn(fake, turn({ session: 'h1' }), ['--model', 'big']);
  assert.equal(out.text, 'Hello done (deny)');
  assert.equal(out.model, 'big');
  const methods = received().filter(message => message.method).map(message => message.method);
  assert.deepEqual(methods, ['initialize', 'session/load', 'session/set_model', 'session/set_mode', 'session/prompt']);
  assert.deepEqual(received().find(message => message.method === 'session/set_model').params, { sessionId: 'h1', modelId: 'big' });
});

test('a Hermes error carries its own details', async t => {
  const { turn } = setup(t);
  await assert.rejects(hermesTurn(fake, turn({ prompt: 'FAIL now' }), []), /not connected to any AI provider/);
});

test('a Hermes turn settles like any harness turn: its result, its error with the token redacted, or a stop', async t => {
  const { turn } = setup(t);
  const deadline = AbortSignal.timeout(60_000);
  assert.deepEqual(await executeHermes(fake, turn(), [], deadline), {
    session: 'h1', output: 'Hello done (deny)', model: 'openrouter:default-x', usage: { input: 1000, cached: 400, cacheWrite: 0, output: 20 },
  });
  await assert.rejects(executeHermes(fake, turn({ prompt: 'FAIL with tok' }), [], deadline), /AI provider yet\. FAIL with \[redacted\]$/);
  await assert.rejects(executeHermes(fake, turn({ signal: AbortSignal.abort() }), [], deadline), /Team run cancelled/);
  await assert.rejects(executeHermes(fake, turn({ signal: AbortSignal.abort() }), [], AbortSignal.abort()), /timed out/);
});

test('a Hermes agent that dies or fails without details still explains itself', async t => {
  const { turn } = setup(t);
  await assert.rejects(hermesTurn(fake, turn({ prompt: 'CRASH' }), []), /boom from hermes/);
  await assert.rejects(hermesTurn(fake, turn({ prompt: 'SILENT' }), []), /Hermes exited with code 1/);
  await assert.rejects(hermesTurn(fake, turn({ prompt: 'PLAIN' }), []), /^Error: Plain failure$/);
});

test('a refused Hermes turn says when the session it resumed may be gone', async t => {
  const { turn } = setup(t);
  await assert.rejects(hermesTurn(fake, turn({ session: 'gone' }), []), /no longer has session gone/);
  await assert.rejects(hermesTurn(fake, turn({ prompt: 'REFUSE' }), []), /^Error: Hermes refused the turn$/);
});

test('a call to a Hermes that already exited fails at once instead of waiting for the turn to time out', { timeout: 20_000 }, async () => {
  const child = spawn(process.execPath, ['-e', 'process.stderr.write("gone early")']);
  const acp = new AcpClient(child);
  await once(child, 'close');
  await assert.rejects(acp.call('initialize', {}), /gone early/);
});

test('hermesUsage reads ACP usage and treats missing or invalid counts as zero', () => {
  assert.equal(hermesUsage(null), undefined);
  assert.equal(hermesUsage({ outputTokens: 3 }), undefined);
  assert.deepEqual(hermesUsage({ inputTokens: 10, outputTokens: -1, cachedReadTokens: 'x', cachedWriteTokens: 2 }), { input: 10, cached: 0, cacheWrite: 2, output: 0 });
});
