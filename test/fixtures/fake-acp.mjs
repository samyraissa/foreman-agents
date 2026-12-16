// A scripted ACP agent for the Hermes adapter tests: it logs every message it receives to FAKE_ACP_LOG.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const log = message => appendFileSync(process.env.FAKE_ACP_LOG, JSON.stringify(message) + '\n');
const write = message => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
const chunk = (sessionId, text) => write({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
const waiting = new Map();
// Sends a request to the client and waits for its answer.
const ask = (id, method, params) => new Promise(resolve => { waiting.set(id, resolve); write({ id, method, params }); });

const handlers = {
  initialize: () => ({ protocolVersion: 1 }),
  'session/new': () => ({ sessionId: 'h1', models: { currentModelId: 'openrouter:default-x', availableModels: [] } }),
  // A session Hermes no longer has loads as an empty result; only its prompt is refused.
  'session/load': ({ sessionId }) => { if (sessionId !== 'gone') chunk(sessionId, 'OLD HISTORY'); return {}; },
  'session/set_model': () => ({}),
  'session/set_mode': () => ({}),
  'session/prompt': async ({ sessionId, prompt }) => {
    const text = prompt[0].text;
    if (sessionId === 'gone' || text === 'REFUSE') return { stopReason: 'refusal' };
    if (text === 'CRASH') { process.stderr.write('boom from hermes'); process.exit(1); }
    if (text === 'SILENT') process.exit(1);
    if (text === 'PLAIN') throw { code: -32000, message: 'Plain failure' };
    write({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'THINKING' } } } });
    if (prompt[0].text.includes('FAIL')) throw { code: -32603, message: 'Internal error', data: { details: `Hermes is not connected to any AI provider yet. ${prompt[0].text}` } };
    chunk(sessionId, 'Hello ');
    const options = [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }];
    const answer = (await ask(900, 'session/request_permission', { sessionId, options, toolCall: { toolCallId: 't' } })).result;
    await ask(901, 'fs/read_text_file', { sessionId, path: 'x' });
    chunk(sessionId, `done (${answer.outcome.optionId})`);
    return { stopReason: 'end_turn', usage: { inputTokens: 1000, outputTokens: 20, cachedReadTokens: 400, totalTokens: 1020 } };
  },
};

createInterface({ input: process.stdin }).on('line', async line => {
  const message = JSON.parse(line);
  log(message);
  if (!message.method && waiting.has(message.id)) return waiting.get(message.id)(message);
  if (!message.method) return;
  try { write({ id: message.id, result: await handlers[message.method](message.params) }); }
  catch (error) { write({ id: message.id, error }); }
});
