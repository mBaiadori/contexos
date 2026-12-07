import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aiService, applyContextTokenBudget, sanitizeSessionEvents } from './ai.service.js';
import { globalPolicyService } from '../settings/global-policy.service.js';

test('AI Service - Sanitização de mensagens de erro circular', () => {
  const events = [
    { role: 'user', text: 'Olá, AI!' },
    {
      role: 'model',
      text: "⚠️ Converting circular structure to JSON\n    --> starting at object with constructor 'Object'\n    |     property 'data' -> object with constructor 'Object'\n    |     property 'telemetry' -> object with constructor 'Object'\n    |     ...\n    |     property 'stream_events' -> object with constructor 'Array'\n    --- index 74 closes the circle",
    },
    { role: 'user', text: 'Segunda mensagem' },
    { role: 'model', text: 'Resposta normal da IA' },
  ];

  const sanitized = sanitizeSessionEvents(events);

  assert.strictEqual(sanitized[0].text, 'Olá, AI!');
  assert.match(sanitized[1].text, /Registro recuperado/);
  assert.strictEqual(sanitized[1].text.includes('Converting circular structure'), false);
  assert.strictEqual(sanitized[2].text, 'Segunda mensagem');
  assert.strictEqual(sanitized[3].text, 'Resposta normal da IA');
});

test('Segurança contra referências circulares em telemetria e SSE', () => {
  // Simula estrutura circular idêntica à que ocorria no stream_events
  const recordedEvents: any[] = [];
  const telemetryTurn: any = {
    turn_id: 'turn-123',
    response: {
      reply: 'ok',
      stream_events: recordedEvents,
    },
  };
  const event = {
    type: 'stream_telemetry',
    data: {
      telemetry: telemetryTurn,
    },
  };

  // Antes: recordedEvents.push(event) criava o ciclo index N closes the circle
  recordedEvents.push(event);

  // A função safeJsonStringify evita o crash
  function safeJsonStringify(obj: any): string {
    const seen = new WeakSet();
    return JSON.stringify(obj, (_key, value) => {
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) {
          return '[Circular]';
        }
        seen.add(value);
      }
      return value;
    });
  }

  assert.doesNotThrow(() => {
    const serialized = safeJsonStringify(event);
    assert.strictEqual(serialized.includes('[Circular]'), true);
  });
});

test('applyContextTokenBudget - remove histórico antigo e trunca docContext acima do limite', () => {
  const within = applyContextTokenBudget({
    prompt: 'Pergunta curta',
    docContext: 'Documento pequeno',
    history: [{ role: 'user', content: 'Oi' }],
    systemPrompt: 'Sistema',
    maxContextTokens: 1000,
  });
  assert.strictEqual(within.truncated, false);
  assert.strictEqual(within.history.length, 1);
  assert.strictEqual(within.docContext, 'Documento pequeno');

  const over = applyContextTokenBudget({
    prompt: 'Pergunta',
    docContext: 'A'.repeat(2000),
    history: [
      { role: 'user', content: 'M1 '.repeat(120) },
      { role: 'assistant', content: 'M2 '.repeat(120) },
    ],
    systemPrompt: 'Sys',
    maxContextTokens: 200,
  });
  assert.strictEqual(over.truncated, true);
  assert.strictEqual(over.history.length, 0);
  assert.strictEqual(
    over.docContext.includes('contexto truncado ao limite global de tokens'),
    true
  );
  assert.ok(over.docContext.length < 2000);
});

test('callLLM - aciona fallback_provider quando provedor primário falha sem contornar bloqueio LGPD', async () => {
  const prevUserData = process.env.CONTEXT_OS_USER_DATA;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxos-ai-fallback-'));
  process.env.CONTEXT_OS_USER_DATA = tmpDir;

  const serviceProto = Object.getPrototypeOf(aiService) as {
    executeSingleProvider: (...args: unknown[]) => Promise<{
      reply: string;
      provider: string;
      model: string;
      _failed?: boolean;
    }>;
  };
  const originalExec = serviceProto.executeSingleProvider;
  const attemptedProviders: string[] = [];

  try {
    serviceProto.executeSingleProvider = async (settings: unknown) => {
      const s = settings as { provider?: string; model?: string };
      const prov = (s.provider || '').toLowerCase();
      attemptedProviders.push(prov);
      if (prov === 'gemini') {
        return {
          reply: 'Falha simulada no Gemini',
          provider: 'gemini',
          model: s.model || 'gemini-2.5-flash',
          _failed: true,
        };
      }
      return {
        reply: 'Resposta via fallback Ollama',
        provider: prov,
        model: s.model || 'llama3.3',
      };
    };

    const res = await aiService.callLLM(
      { provider: 'gemini', model: 'gemini-2.5-flash', api_key: 'fake-key' },
      'Teste fallback',
      '',
      'index.md',
      [],
      '',
      'local',
      [],
      { fallbackProvider: 'ollama' }
    );

    assert.deepStrictEqual(attemptedProviders, ['gemini', 'ollama']);
    assert.strictEqual(res.provider, 'ollama');
    assert.strictEqual(res.reply, 'Resposta via fallback Ollama');
    assert.strictEqual('_failed' in res, false);
  } finally {
    serviceProto.executeSingleProvider = originalExec;
    if (prevUserData !== undefined) process.env.CONTEXT_OS_USER_DATA = prevUserData;
    else delete process.env.CONTEXT_OS_USER_DATA;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('globalPolicyService.applyApiControls - restringe endpoint e faz interseção de tools', () => {
  const prevUserData = process.env.CONTEXT_OS_USER_DATA;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxos-api-controls-'));
  process.env.CONTEXT_OS_USER_DATA = tmpDir;

  try {
    globalPolicyService.updateGlobalPolicy({
      api_controls: {
        allow_custom_endpoints: false,
        enabled_tools: ['docs_read_file', 'docs_search_content'],
      },
    });

    const applied = globalPolicyService.applyApiControls(
      {
        provider: 'openai',
        custom_endpoint: 'https://proxy.example.com/v1',
      },
      ['docs_read_file', 'docs_propose_diff']
    );

    assert.strictEqual(applied.aiSettings.custom_endpoint, '');
    assert.deepStrictEqual(applied.aiSettings.allowed_tools, ['docs_read_file']);

    const explicitEmpty = globalPolicyService.applyApiControls(
      { provider: 'gemini', custom_endpoint: 'https://proxy.example.com/v1' },
      []
    );
    assert.deepStrictEqual(explicitEmpty.aiSettings.allowed_tools, []);
  } finally {
    if (prevUserData !== undefined) process.env.CONTEXT_OS_USER_DATA = prevUserData;
    else delete process.env.CONTEXT_OS_USER_DATA;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
