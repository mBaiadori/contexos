import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DirectApiProvider } from './DirectApiProvider.js';
import { aiService } from '../ai.service.js';
import { globalPolicyService } from '../../settings/global-policy.service.js';
import { saveConfig, loadConfig } from '../../../config/storage.js';
import type { ProviderStreamEvent } from './provider.types.js';

describe('DirectApiProvider: Streaming incremental e api_controls', () => {
  let tmpDataDir: string;
  const prevUserData = process.env.CONTEXT_OS_USER_DATA;
  const originalCallLLM = aiService.callLLM.bind(aiService);

  before(() => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxos-direct-provider-'));
    process.env.CONTEXT_OS_USER_DATA = tmpDataDir;
  });

  beforeEach(() => {
    const policyFile = path.join(tmpDataDir, 'global-policy.json');
    if (fs.existsSync(policyFile)) {
      fs.unlinkSync(policyFile);
    }
    const cfg = loadConfig();
    cfg.ai_settings = {
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      api_key: 'test-key-synthetic',
      custom_endpoint: 'https://custom.example.com/v1',
    };
    saveConfig(cfg);
  });

  after(() => {
    aiService.callLLM = originalCallLLM;
    if (prevUserData !== undefined) process.env.CONTEXT_OS_USER_DATA = prevUserData;
    else delete process.env.CONTEXT_OS_USER_DATA;
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  it('deve emitir tokens e eventos de ferramentas incrementalmente sem duplicar reply no fim', async () => {
    const events: ProviderStreamEvent[] = [];

    aiService.callLLM = async (
      _settings,
      _prompt,
      _doc,
      _filePath,
      _history,
      _sys,
      _repo,
      _att,
      streamCallbacks
    ) => {
      streamCallbacks?.onToolEvent?.({
        type: 'tool_call',
        tool: 'docs_search_content',
        args: { query: 'pix' },
      });
      streamCallbacks?.onToolEvent?.({
        type: 'tool_result',
        tool: 'docs_search_content',
        result: { success: true },
      });
      streamCallbacks?.onToken?.('Olá ');
      streamCallbacks?.onToken?.('mundo!');
      return {
        reply: 'Olá mundo!',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        tool_calls: [
          {
            tool: 'docs_search_content',
            args: { query: 'pix' },
            result: { success: true },
            timestamp: new Date().toISOString(),
          },
        ],
      };
    };

    const provider = new DirectApiProvider();
    await provider.startSession({
      sessionId: 'sess-stream-1',
      repoName: 'local',
      projectPath: tmpDataDir,
    });

    await provider.sendMessage('sess-stream-1', 'Busque pix', (ev) => events.push(ev));

    const tokenEvents = events.filter((e) => e.type === 'token');
    assert.deepEqual(
      tokenEvents.map((e) => e.text),
      ['Olá ', 'mundo!']
    );

    const toolCalls = events.filter((e) => e.type === 'tool_call');
    const toolResults = events.filter((e) => e.type === 'tool_result');
    assert.equal(toolCalls.length, 1);
    assert.equal(toolResults.length, 1);
    assert.equal(events[events.length - 1]?.type, 'done');
  });

  it('deve aplicar api_controls (allow_custom_endpoints, enabled_tools e request_timeout_ms)', async () => {
    globalPolicyService.updateGlobalPolicy({
      api_controls: {
        allow_custom_endpoints: false,
        request_timeout_ms: 15000,
        enabled_tools: ['docs_read_file', 'docs_search_content'],
      },
    });

    let capturedEndpoint: string | undefined;
    let capturedTools: string[] | undefined;
    let capturedTimeout: number | undefined;

    aiService.callLLM = async (
      aiSettings,
      _prompt,
      _doc,
      _filePath,
      _history,
      _sys,
      _repo,
      _att,
      streamCallbacks
    ) => {
      capturedEndpoint = aiSettings.custom_endpoint;
      capturedTools = aiSettings.allowed_tools;
      capturedTimeout = streamCallbacks?.timeoutMs;
      return {
        reply: 'Ok',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
      };
    };

    const provider = new DirectApiProvider();
    await provider.startSession({
      sessionId: 'sess-controls',
      repoName: 'local',
      projectPath: tmpDataDir,
    });

    await provider.sendMessage('sess-controls', 'Teste', () => {});

    assert.equal(capturedEndpoint, '');
    assert.deepEqual(capturedTools, ['docs_read_file', 'docs_search_content']);
    assert.equal(capturedTimeout, 15000);
  });
});
