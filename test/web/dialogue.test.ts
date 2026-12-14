import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TeamView } from '../../shared/team.ts';
import { dialogueLines, dialoguePlayback, receiveDialogue, stepDialogue } from '../../web/src/logic/dialogue.ts';
import { speechPreview } from '../../web/src/logic/speech-preview.ts';

test('the office plays each message, request, and reply in order, with the last speech still visible', () => {
  const team: TeamView = {
    goal: '', members: [], tasks: [],
    messages: [{ id: 1, at: 5, from: 'codex', to: 'all', text: 'Ready to begin.' }],
    requests: [{ id: 'a', from: 'codex', to: 'antigravity', kind: 'analysis', files: [], status: 'completed', brief: 'Check the deadline.', result: 'The deadline is 15 minutes.' }],
    dialogue: [{ kind: 'message', id: 1 }],
  };
  const playback = dialoguePlayback();
  receiveDialogue(playback, dialogueLines(team));
  assert.equal(stepDialogue(playback, 0)?.text, 'Ready to begin.');

  team.dialogue!.push({ kind: 'request', id: 'a' }, { kind: 'reply', id: 'a' });
  receiveDialogue(playback, dialogueLines(team));
  receiveDialogue(playback, dialogueLines(team));
  assert.equal(stepDialogue(playback, 0)?.to, 'antigravity');
  assert.equal(stepDialogue(playback, 1000)?.text, 'Check the deadline.');
  const reply = stepDialogue(playback, 10_000);
  assert.equal(reply?.from, 'antigravity');
  assert.equal(reply?.to, 'codex');
  assert.equal(reply?.text, 'The deadline is 15 minutes.');
  assert.equal(stepDialogue(playback, 100_000), reply);
  assert.equal(stepDialogue(playback, 100_000), reply);

  const openedAfterwards = dialoguePlayback();
  receiveDialogue(openedAfterwards, dialogueLines(team));
  assert.equal(stepDialogue(openedAfterwards, 0)?.text, reply?.text);
});

test('the speech bubble keeps the outcome and omits implementation details from a real-style reply', () => {
  const reply = [
    'Memória recuperada com sucesso (ID: c3451bdd8f4cc0bc530bc1cafe28dcda, run: team-c5388c0d-8db0-4e73-8e02-20260690babd).',
    'Prazo de reserva do checkout: **15 minutos**. Código literal da decisão persistida: LIMOEIRO-725.',
    '```sh\nnpm run debug\n```',
    '2026-11-18T20:17:00.000Z [INFO] stack trace from worker',
  ].join('\n');
  const request = {
    id: 'example', from: 'codex', to: 'antigravity', kind: 'analysis', files: [], status: 'completed',
    brief: 'Pode confirmar o prazo do checkout? Use `memory_search` com o ID da decisão.', result: reply,
  } as const;
  const team: TeamView = {
    goal: '', members: [], tasks: [], messages: [], requests: [{ ...request, files: [] }],
    dialogue: [{ kind: 'request', id: request.id }, { kind: 'reply', id: request.id }],
  };
  assert.deepEqual(dialogueLines(team).map(line => line.text), [
    'Pode confirmar o prazo do checkout?', 'Prazo de reserva do checkout: 15 minutos.',
  ]);
  assert.equal(team.requests![0].result, reply);
});

test('technical-only speech has no excerpt and long human speech is cut at a word', () => {
  assert.equal(speechPreview([
    '```ts\nconst attempt = 42;\n```', 'const error = new Error("no");', 'print("worker")',
    '\x1b[31m[ERROR] Connection lost\x1b[0m', '    at run (server.ts:21:8)',
    '{"requestId":"req_xa2", "state":"running"}', 'Commit deadbee', 'Código: LIMOEIRO-725',
    'https://localhost:8888/events?id=53', '09368642-5aff-4982-b2c6-0dc19c960284',
  ].join('\n')), '');
  const prose = speechPreview('### Resultado\nO checkout foi aprovado para a próxima etapa. Os testes passaram.');
  assert.equal(prose, 'O checkout foi aprovado para a próxima etapa.');
  const bounded = speechPreview('O agente confirmou a entrega de ' + 'uma melhoria verificada '.repeat(20));
  assert.ok(bounded.length <= 112);
  assert.match(bounded, /(?:uma|melhoria|verificada)…$/u);
  const atLimit = 'Revisão concluída: ' + 'passo '.repeat(15) + 'fim';
  assert.equal(atLimit.length, 112);
  assert.equal(speechPreview(atLimit), atLimit);
});
