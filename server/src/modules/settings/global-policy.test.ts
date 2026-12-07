import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { getSessionToken } from '../../security/session.js';
import { PROJECTS_DIR } from '../../config/constants.js';
import { globalPolicyService } from './global-policy.service.js';
import { checkAiPolicy } from '../ai/ai-policy.service.js';
import { aiService } from '../ai/ai.service.js';
import { providerManager } from '../ai/providers/ProviderManager.js';
import { workspaceTreeService } from '../workspace/workspace-tree.service.js';

describe('Marco 1: Política Global, Runtime (desktop/web) e Travas de Segurança', () => {
  let app: FastifyInstance;
  let token: string;
  let tmpDataDir: string;
  let tmpRepoDir: string;
  const prevUserData = process.env.CONTEXT_OS_USER_DATA;
  const prevRuntime = process.env.CONTEXOS_RUNTIME;
  const prevClaudeFlag = process.env.CONTEXOS_ENABLE_EXPERIMENTAL_CLAUDE_CLI;

  before(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxos-global-policy-'));
    tmpRepoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxos-repo-policy-'));
    process.env.CONTEXT_OS_USER_DATA = tmpDataDir;
    delete process.env.CONTEXOS_RUNTIME;
    delete process.env.CONTEXOS_ENABLE_EXPERIMENTAL_CLAUDE_CLI;

    app = await buildApp();
    await app.ready();
    token = getSessionToken();
  });

  beforeEach(() => {
    delete process.env.CONTEXOS_RUNTIME;
    delete process.env.CONTEXOS_ENABLE_EXPERIMENTAL_CLAUDE_CLI;
    const policyFile = path.join(tmpDataDir, 'global-policy.json');
    if (fs.existsSync(policyFile)) {
      fs.unlinkSync(policyFile);
    }
  });

  after(async () => {
    await app.close();
    if (prevUserData !== undefined) process.env.CONTEXT_OS_USER_DATA = prevUserData;
    else delete process.env.CONTEXT_OS_USER_DATA;
    if (prevRuntime !== undefined) process.env.CONTEXOS_RUNTIME = prevRuntime;
    else delete process.env.CONTEXOS_RUNTIME;
    if (prevClaudeFlag !== undefined)
      process.env.CONTEXOS_ENABLE_EXPERIMENTAL_CLAUDE_CLI = prevClaudeFlag;
    else delete process.env.CONTEXOS_ENABLE_EXPERIMENTAL_CLAUDE_CLI;

    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    fs.rmSync(tmpRepoDir, { recursive: true, force: true });
  });

  it('deve iniciar com default direct-api e harness desabilitado', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/settings/global-policy',
      headers: { 'x-contextos-token': token },
    });

    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.runtime, 'desktop');
    assert.equal(body.policy.default_mode, 'direct-api');
    assert.equal(body.policy.harness.enabled, false);
    assert.equal(body.policy.harness.consent_accepted, false);
    assert.equal(body.locks.experimental_claude_enabled, false);
  });

  it('deve rejeitar ativação do Harness sem consentimento explícito', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/settings/global-policy',
      headers: {
        'x-contextos-token': token,
        'content-type': 'application/json',
      },
      payload: {
        harness: {
          enabled: true,
          consent_accepted: false,
        },
      },
    });

    assert.equal(res.statusCode, 400);
    const body = JSON.parse(res.body);
    assert.equal(body.code, 'HARNESS_CONSENT_REQUIRED');
  });

  it('deve bloquear /api/chat com antigravity enquanto Harness não estiver habilitado', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: {
        'x-contextos-token': token,
        'content-type': 'application/json',
      },
      payload: {
        prompt: 'Olá',
        provider_id: 'antigravity',
      },
    });

    assert.equal(res.statusCode, 403);
    const body = JSON.parse(res.body);
    assert.equal(body.code, 'PROVIDER_BLOCKED_BY_POLICY');
  });

  it('deve permitir habilitar Harness em desktop com consentimento e registrar timestamp', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/settings/global-policy',
      headers: {
        'x-contextos-token': token,
        'content-type': 'application/json',
      },
      payload: {
        harness: {
          enabled: true,
          consent_accepted: true,
        },
      },
    });

    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.policy.harness.enabled, true);
    assert.equal(body.policy.harness.consent_accepted, true);
    assert.ok(typeof body.policy.harness.consent_accepted_at === 'string');

    const check = globalPolicyService.assertProviderAllowed('antigravity');
    assert.equal(check.allowed, true);
  });

  it('deve bloquear Harness, preflight e /api/chat antigravity com 403 em CONTEXOS_RUNTIME=web', async () => {
    // Primeiro habilita em desktop para garantir que o runtime web sobrescreve o JSON salvo
    globalPolicyService.updateGlobalPolicy({
      harness: { enabled: true, consent_accepted: true },
    });

    process.env.CONTEXOS_RUNTIME = 'web';

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/settings/global-policy',
      headers: { 'x-contextos-token': token },
    });
    assert.equal(getRes.statusCode, 200);
    const getBody = JSON.parse(getRes.body);
    assert.equal(getBody.runtime, 'web');
    assert.equal(getBody.policy.harness.enabled, false);
    assert.equal(getBody.locks.harness_blocked_by_runtime, true);

    const postRes = await app.inject({
      method: 'POST',
      url: '/api/settings/global-policy',
      headers: {
        'x-contextos-token': token,
        'content-type': 'application/json',
      },
      payload: {
        harness: { enabled: true, consent_accepted: true },
      },
    });
    assert.equal(postRes.statusCode, 403);

    const preflightRes = await app.inject({
      method: 'GET',
      url: '/api/settings/harness/preflight',
      headers: { 'x-contextos-token': token },
    });
    assert.equal(preflightRes.statusCode, 403);

    const chatRes = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: {
        'x-contextos-token': token,
        'content-type': 'application/json',
      },
      payload: {
        prompt: 'Testando bloqueio web',
        provider_id: 'antigravity',
      },
    });
    assert.equal(chatRes.statusCode, 403);
  });

  it('deve impedir que .project.config.json relaxe o piso global de privacidade', () => {
    fs.writeFileSync(
      path.join(tmpRepoDir, '.project.config.json'),
      JSON.stringify({
        ai_policy: {
          default: 'allow_external',
          by_classification: {
            confidential: 'allow_external',
            restricted: 'allow_external',
          },
        },
      }),
      'utf-8'
    );

    const confCheck = checkAiPolicy({
      projectRoot: tmpRepoDir,
      classification: 'confidential',
      provider: 'gemini',
    });
    assert.equal(confCheck.allowed, false);
    assert.equal(confCheck.policy, 'deny');

    globalPolicyService.updateGlobalPolicy({
      privacy: { min_policy: 'local_only' },
    });

    const extCheck = checkAiPolicy({
      projectRoot: tmpRepoDir,
      classification: 'public',
      provider: 'gemini',
    });
    assert.equal(extCheck.allowed, false);
    assert.equal(extCheck.policy, 'local_only');

    const ollamaCheck = checkAiPolicy({
      projectRoot: tmpRepoDir,
      classification: 'public',
      provider: 'ollama',
    });
    assert.equal(ollamaCheck.allowed, true);
  });

  it('deve ocultar e bloquear claude-code por padrão sem flag experimental', async () => {
    const providers = await providerManager.listProviders();
    assert.equal(
      providers.some((p) => p.id === 'claude-code'),
      false
    );

    globalPolicyService.updateGlobalPolicy({
      harness: { enabled: true, consent_accepted: true },
    });

    const claudeCheck = globalPolicyService.assertProviderAllowed('claude-code');
    assert.equal(claudeCheck.allowed, false);
    assert.equal(claudeCheck.statusCode, 403);
  });

  it('deve aplicar api_controls também na rota não-streaming POST /api/chat', async () => {
    globalPolicyService.updateGlobalPolicy({
      api_controls: {
        allow_custom_endpoints: false,
        max_context_tokens: 4096,
        request_timeout_ms: 22000,
        fallback_provider: 'ollama',
        enabled_tools: ['docs_read_file'],
      },
    });

    const originalCallLLM = aiService.callLLM.bind(aiService);
    let capturedTools: string[] | undefined;
    let capturedEndpoint: string | undefined;
    let capturedTimeout: number | undefined;
    let capturedMaxTokens: number | undefined;
    let capturedFallback: string | null | undefined;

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
      capturedTools = aiSettings.allowed_tools;
      capturedEndpoint = aiSettings.custom_endpoint;
      capturedTimeout = streamCallbacks?.timeoutMs;
      capturedMaxTokens = streamCallbacks?.maxContextTokens;
      capturedFallback = streamCallbacks?.fallbackProvider;
      return {
        reply: 'ok',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
      };
    };

    try {
      const token = getSessionToken();
      const chatRes = await app.inject({
        method: 'POST',
        url: '/api/chat',
        headers: {
          'x-contextos-token': token,
          'content-type': 'application/json',
        },
        payload: {
          prompt: 'Teste api_controls em /api/chat',
          provider_id: 'direct-api',
          allowed_tools: ['docs_read_file', 'docs_propose_diff'],
        },
      });
      assert.equal(chatRes.statusCode, 200);
      assert.deepEqual(capturedTools, ['docs_read_file']);
      assert.equal(capturedEndpoint, '');
      assert.equal(capturedTimeout, 22000);
      assert.equal(capturedMaxTokens, 4096);
      assert.equal(capturedFallback, 'ollama');
    } finally {
      aiService.callLLM = originalCallLLM;
    }
  });

  it('deve herdar bloqueio de privacidade por pasta (ai_policy.by_path) e anotar na árvore', () => {
    fs.mkdirSync(path.join(tmpRepoDir, 'domains', 'rh'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'rh', 'salarios.md'),
      '# Salários\nConfidencial\n',
      'utf-8'
    );
    fs.writeFileSync(
      path.join(tmpRepoDir, '.project.config.json'),
      JSON.stringify({
        ai_policy: {
          default: 'allow_external',
          by_path: {
            'domains/rh': 'deny',
          },
        },
      }),
      'utf-8'
    );

    const check = checkAiPolicy({
      projectRoot: tmpRepoDir,
      filePath: 'domains/rh/salarios.md',
      provider: 'ollama',
    });
    assert.equal(check.allowed, false);
    assert.equal(check.policy, 'deny');

    const tree = workspaceTreeService.buildTree(tmpRepoDir, tmpRepoDir);
    const domainsNode = tree.find((n) => n.name === 'domains');
    const rhNode = domainsNode?.children?.find((n) => n.name === 'rh');
    const salariosNode = rhNode?.children?.find((n) => n.name === 'salarios.md');
    assert.equal(rhNode?.ai_policy, 'deny');
    assert.equal(salariosNode?.ai_policy, 'deny');
  });

  it('deve permitir desbloquear item interno dentro de pasta bloqueada (override allow_external)', async () => {
    const overrideRepoName = `gp-override-${Date.now()}`;
    const overrideRepoDir = path.join(PROJECTS_DIR, 'local', overrideRepoName);
    fs.mkdirSync(path.join(overrideRepoDir, 'domains', 'rh', 'sub'), { recursive: true });
    fs.writeFileSync(
      path.join(overrideRepoDir, 'domains', 'rh', 'sub', 'guia.md'),
      '# Guia público\n',
      'utf-8'
    );
    fs.writeFileSync(
      path.join(overrideRepoDir, '.project.config.json'),
      JSON.stringify({
        ai_policy: {
          default: 'allow_external',
          by_path: {
            'domains/rh': 'deny',
          },
        },
      }),
      'utf-8'
    );

    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/workspace/privacy-rule',
        headers: {
          'x-contextos-token': token,
          'content-type': 'application/json',
        },
        payload: {
          repo: overrideRepoName,
          path: 'domains/rh/sub',
          level: null,
        },
      });
      assert.equal(res.statusCode, 200);
      const body = res.json() as { ai_policy?: { by_path?: Record<string, string> } };
      assert.equal(body.ai_policy?.by_path?.['domains/rh/sub'], 'allow_external');

      const tree = workspaceTreeService.buildTree(overrideRepoDir, overrideRepoDir);
      const domainsNode = tree.find((n) => n.name === 'domains');
      const rhNode = domainsNode?.children?.find((n) => n.name === 'rh');
      const subNode = rhNode?.children?.find((n) => n.name === 'sub');
      const guiaNode = subNode?.children?.find((n) => n.name === 'guia.md');
      assert.equal(rhNode?.ai_policy, 'deny');
      assert.equal(subNode?.ai_policy, undefined);
      assert.equal(guiaNode?.ai_policy, undefined);
    } finally {
      fs.rmSync(overrideRepoDir, { recursive: true, force: true });
    }
  });

  it('POST /api/workspace/privacy-rule deve rejeitar nível inválido com 400', async () => {
    const token = getSessionToken();
    const res = await app.inject({
      method: 'POST',
      url: '/api/workspace/privacy-rule',
      headers: {
        'x-contextos-token': token,
        'content-type': 'application/json',
      },
      payload: {
        path: 'domains/rh',
        level: 'invalid_level',
      },
    });
    assert.equal(res.statusCode, 400);
  });
});
