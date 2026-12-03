import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCliPrompt, formatCliHistoryBlock, parseAgyStreamLine } from './AntigravityAdapter.js';
import { parseClaudeStreamLine } from './ClaudeCodeAdapter.js';

test('buildCliPrompt: inclui histórico quando não está retomando sessão CLI e omite quando está retomando', () => {
  const history = [
    { role: 'user' as const, content: 'Oi, meu nome é Marcos' },
    { role: 'assistant' as const, content: 'Olá Marcos! Como posso ajudar?' },
  ];

  const freshPrompt = buildCliPrompt({
    message: 'Qual é o meu nome?',
    isResuming: false,
    history,
    briefing: 'Briefing do projeto',
  });

  assert.match(freshPrompt, /\[HISTÓRICO RECENTE DA CONVERSA\]/);
  assert.match(freshPrompt, /Usuário: Oi, meu nome é Marcos/);
  assert.match(freshPrompt, /Assistente: Olá Marcos! Como posso ajudar\?/);
  assert.match(freshPrompt, /\[INSTRUÇÃO DO USUÁRIO\]\nQual é o meu nome\?/);

  const resumedPrompt = buildCliPrompt({
    message: 'Qual é o meu nome?',
    isResuming: true,
    history,
    briefing: 'Briefing do projeto',
  });

  assert.doesNotMatch(resumedPrompt, /\[HISTÓRICO RECENTE DA CONVERSA\]/);
  assert.match(resumedPrompt, /\[INSTRUÇÃO DO USUÁRIO\]\nQual é o meu nome\?/);
});

test('formatCliHistoryBlock: respeita o limite de mensagens recentes', () => {
  const history = Array.from({ length: 5 }, (_, idx) => ({
    role: idx % 2 === 0 ? ('user' as const) : ('assistant' as const),
    content: `msg-${idx}`,
  }));

  const block = formatCliHistoryBlock(history, 2);
  assert.doesNotMatch(block, /msg-0/);
  assert.doesNotMatch(block, /msg-2/);
  assert.match(block, /msg-3/);
  assert.match(block, /msg-4/);
});

test('parseAgyStreamLine: extrai conversation_id, text_delta e resultado/erro do stream-json', () => {
  const init = parseAgyStreamLine('{"event":"init","conversation_id":"conv-123"}');
  assert.deepEqual(init, { conversationId: 'conv-123' });

  const delta = parseAgyStreamLine(
    '{"event":"step_update","step_update":{"conversation_id":"conv-123","step_type":"agent_response","text_delta":"Olá"}}'
  );
  assert.deepEqual(delta, { conversationId: 'conv-123', textDelta: 'Olá' });

  const resultErr = parseAgyStreamLine(
    '{"event":"result","result":{"conversation_id":"","status":"ERROR","response":"","error":"conversation not found"}}'
  );
  assert.deepEqual(resultErr, {
    conversationId: undefined,
    status: 'ERROR',
    finalResponse: '',
    error: 'conversation not found',
  });

  assert.equal(parseAgyStreamLine('not json'), null);
});

test('parseClaudeStreamLine: extrai session_id, texto do assistente e erro do stream-json', () => {
  const init = parseClaudeStreamLine('{"type":"system","subtype":"init","session_id":"uuid-999"}');
  assert.deepEqual(init, { sessionId: 'uuid-999' });

  const assistant = parseClaudeStreamLine(
    '{"type":"assistant","session_id":"uuid-999","message":{"content":[{"type":"text","text":"Resposta"}]}}'
  );
  assert.deepEqual(assistant, { sessionId: 'uuid-999', text: 'Resposta' });

  const result = parseClaudeStreamLine(
    '{"type":"result","session_id":"uuid-999","is_error":true,"result":"Session not found"}'
  );
  assert.deepEqual(result, {
    sessionId: 'uuid-999',
    resultText: 'Session not found',
    isError: true,
  });
});
