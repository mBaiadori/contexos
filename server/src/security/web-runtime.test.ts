import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { PROJECTS_DIR } from '../config/constants.js';
import { globalPolicyService } from '../modules/settings/global-policy.service.js';
import { workspaceTreeService } from '../modules/workspace/workspace-tree.service.js';
import { executeGit } from '../utils/git-core.js';
import { commitChanges } from '../utils/git-ops.js';
import { gitService } from '../modules/git/git.service.js';
import { resolveWorkspaceContext } from '../utils/workspace-context.js';
import {
  _resetSessionForTesting,
  createUserSession,
  getSessionContext,
  isValidHostHeader,
  revokeUserSession,
  validateSessionToken,
} from './session.js';

describe('Marco 4: Runtime Web Multi-Usuário, Worktrees Isolados e Filtro Docs', () => {
  let app: FastifyInstance;
  let tmpDataDir: string;
  let tmpRepoDir: string;
  const repoName = `web-wt-${Date.now()}`;

  const prevUserData = process.env.CONTEXT_OS_USER_DATA;
  const prevRuntime = process.env.CONTEXOS_RUNTIME;
  const prevAllowedHosts = process.env.CONTEXOS_ALLOWED_HOSTS;
  const prevAllowedOrigins = process.env.CONTEXOS_ALLOWED_ORIGINS;

  before(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxos-web-runtime-'));
    tmpRepoDir = path.join(PROJECTS_DIR, 'local', repoName);
    fs.mkdirSync(tmpRepoDir, { recursive: true });

    // Inicializa repo Git real para testar worktrees isolados com o Git Core único
    await executeGit(['init', '-b', 'main'], tmpRepoDir);
    await executeGit(['config', 'user.email', 'test@contexos.local'], tmpRepoDir);
    await executeGit(['config', 'user.name', 'Contexos Test'], tmpRepoDir);
    fs.writeFileSync(path.join(tmpRepoDir, 'index.md'), '---\ntitle: Root\n---\n# Raiz\n', 'utf-8');
    fs.mkdirSync(path.join(tmpRepoDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmpRepoDir, 'src', 'app.ts'), 'export const x = 1;\n', 'utf-8');
    fs.mkdirSync(path.join(tmpRepoDir, 'domains'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRepoDir, 'domains', 'pix.md'),
      '---\ntitle: PIX\nparent: index.md\n---\n# PIX\n',
      'utf-8'
    );
    await executeGit(['add', '.'], tmpRepoDir);
    await executeGit(['commit', '-m', 'chore: initial commit'], tmpRepoDir);

    process.env.CONTEXT_OS_USER_DATA = tmpDataDir;
    process.env.CONTEXOS_RUNTIME = 'web';
    process.env.CONTEXOS_ALLOWED_HOSTS = 'docs.contexos.app';
    process.env.CONTEXOS_ALLOWED_ORIGINS = 'https://docs.contexos.app';

    _resetSessionForTesting();
    app = await buildApp();
    await app.ready();
  });

  beforeEach(() => {
    process.env.CONTEXOS_RUNTIME = 'web';
    process.env.CONTEXOS_ALLOWED_HOSTS = 'docs.contexos.app';
    process.env.CONTEXOS_ALLOWED_ORIGINS = 'https://docs.contexos.app';
    const policyFile = path.join(tmpDataDir, 'global-policy.json');
    if (fs.existsSync(policyFile)) {
      fs.unlinkSync(policyFile);
    }
  });

  after(async () => {
    await app.close();
    _resetSessionForTesting();

    if (prevUserData !== undefined) process.env.CONTEXT_OS_USER_DATA = prevUserData;
    else delete process.env.CONTEXT_OS_USER_DATA;
    if (prevRuntime !== undefined) process.env.CONTEXOS_RUNTIME = prevRuntime;
    else delete process.env.CONTEXOS_RUNTIME;
    if (prevAllowedHosts !== undefined) process.env.CONTEXOS_ALLOWED_HOSTS = prevAllowedHosts;
    else delete process.env.CONTEXOS_ALLOWED_HOSTS;
    if (prevAllowedOrigins !== undefined) process.env.CONTEXOS_ALLOWED_ORIGINS = prevAllowedOrigins;
    else delete process.env.CONTEXOS_ALLOWED_ORIGINS;

    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    fs.rmSync(tmpRepoDir, { recursive: true, force: true });
  });

  it('deve validar CONTEXOS_ALLOWED_HOSTS e CONTEXOS_ALLOWED_ORIGINS em modo web', async () => {
    assert.equal(isValidHostHeader('docs.contexos.app'), true);
    assert.equal(isValidHostHeader('docs.contexos.app:443'), true);
    assert.equal(isValidHostHeader('evil.attacker.com'), false);

    const userSession = createUserSession({ userId: 'u-cors', login: 'maria' });

    const allowedRes = await app.inject({
      method: 'GET',
      url: '/api/settings/global-policy',
      headers: {
        host: 'docs.contexos.app',
        origin: 'https://docs.contexos.app',
        'x-contextos-token': userSession.token,
      },
    });
    assert.equal(allowedRes.statusCode, 200);

    const blockedOriginRes = await app.inject({
      method: 'GET',
      url: '/api/settings/global-policy',
      headers: {
        host: 'docs.contexos.app',
        origin: 'https://evil.attacker.com',
        'x-contextos-token': userSession.token,
      },
    });
    assert.equal(blockedOriginRes.statusCode, 403);

    const blockedHostRes = await app.inject({
      method: 'GET',
      url: '/api/settings/global-policy',
      headers: {
        host: 'evil.attacker.com',
        'x-contextos-token': userSession.token,
      },
    });
    assert.equal(blockedHostRes.statusCode, 403);
  });

  it('deve manter sessões isoladas para dois usuários distintos no modo web', () => {
    const maria = createUserSession({ userId: 'u-maria', login: 'maria', gitToken: 'tok-m' });
    const joao = createUserSession({ userId: 'u-joao', login: 'joao', gitToken: 'tok-j' });

    assert.notEqual(maria.token, joao.token);
    assert.equal(validateSessionToken(maria.token).valid, true);
    assert.equal(validateSessionToken(joao.token).valid, true);

    const ctxMaria = getSessionContext(maria.token);
    const ctxJoao = getSessionContext(joao.token);
    assert.equal(ctxMaria?.login, 'maria');
    assert.equal(ctxMaria?.gitToken, 'tok-m');
    assert.equal(ctxJoao?.login, 'joao');
    assert.equal(ctxJoao?.gitToken, 'tok-j');

    revokeUserSession(maria.token);
    assert.equal(getSessionContext(maria.token), null);
    assert.equal(getSessionContext(joao.token)?.login, 'joao');
  });

  it('deve criar git worktrees isolados por usuário usando o mesmo core Git sem colisão', async () => {
    const wsMaria = await resolveWorkspaceContext({
      repoName,
      userId: 'maria',
    });
    const wsJoao = await resolveWorkspaceContext({
      repoName,
      userId: 'joao',
    });

    assert.equal(wsMaria.runtime, 'web');
    assert.equal(wsJoao.runtime, 'web');
    assert.notEqual(wsMaria.effectiveRepoDir, wsJoao.effectiveRepoDir);
    assert.notEqual(wsMaria.worktreeBranch, wsJoao.worktreeBranch);

    // Configura autor git nos worktrees e commita em paralelo sem colidir
    await executeGit(['config', 'user.email', 'maria@contexos.local'], wsMaria.effectiveRepoDir);
    await executeGit(['config', 'user.name', 'Maria'], wsMaria.effectiveRepoDir);
    await executeGit(['config', 'user.email', 'joao@contexos.local'], wsJoao.effectiveRepoDir);
    await executeGit(['config', 'user.name', 'Joao'], wsJoao.effectiveRepoDir);

    fs.writeFileSync(
      path.join(wsMaria.effectiveRepoDir, 'domains', 'pix.md'),
      '---\ntitle: PIX\nparent: index.md\n---\n# Alterado por Maria\n',
      'utf-8'
    );
    fs.writeFileSync(
      path.join(wsJoao.effectiveRepoDir, 'domains', 'pix.md'),
      '---\ntitle: PIX\nparent: index.md\n---\n# Alterado por Joao\n',
      'utf-8'
    );

    const commitMaria = await commitChanges(wsMaria.effectiveRepoDir, 'docs: update by maria', [
      'domains/pix.md',
    ]);
    const commitJoao = await commitChanges(wsJoao.effectiveRepoDir, 'docs: update by joao', [
      'domains/pix.md',
    ]);

    assert.equal(commitMaria.success, true);
    assert.equal(commitJoao.success, true);

    const mariaContent = fs.readFileSync(
      path.join(wsMaria.effectiveRepoDir, 'domains', 'pix.md'),
      'utf-8'
    );
    const joaoContent = fs.readFileSync(
      path.join(wsJoao.effectiveRepoDir, 'domains', 'pix.md'),
      'utf-8'
    );
    assert.match(mariaContent, /Alterado por Maria/);
    assert.match(joaoContent, /Alterado por Joao/);

    // Ambos os usuários no modo Web conseguem alternar para 'main' sem erro de worktree em uso
    const switchMariaMain = await gitService.safeSwitch(
      { repo: repoName, branch: 'main', action: 'stash' },
      { userId: 'maria', login: 'maria', createdAt: Date.now(), expiresAt: Date.now() + 60000 }
    );
    const switchJoaoMain = await gitService.safeSwitch(
      { repo: repoName, branch: 'main', action: 'stash' },
      { userId: 'joao', login: 'joao', createdAt: Date.now(), expiresAt: Date.now() + 60000 }
    );
    assert.equal(switchMariaMain.success, true);
    assert.equal(switchJoaoMain.success, true);
  });

  it('deve aplicar docs_only_filter ocultando código e preservando documentos Markdown', () => {
    globalPolicyService.updateGlobalPolicy({ docs_only_filter: false });
    const fullTree = workspaceTreeService.buildTree(tmpRepoDir, tmpRepoDir);
    assert.equal(
      fullTree.some((n) => n.name === 'src'),
      true
    );

    globalPolicyService.updateGlobalPolicy({ docs_only_filter: true });
    const docsTree = workspaceTreeService.buildTree(tmpRepoDir, tmpRepoDir);
    assert.equal(
      docsTree.some((n) => n.name === 'src'),
      false
    );
    assert.equal(
      docsTree.some((n) => n.name === 'index.md'),
      true
    );
    assert.equal(
      docsTree.some((n) => n.name === 'domains'),
      true
    );
  });

  it('deve bloquear preflight e /api/chat antigravity com 403 em runtime web', async () => {
    const sess = createUserSession({ userId: 'u-block', login: 'carlos' });

    const preflightRes = await app.inject({
      method: 'GET',
      url: '/api/settings/harness/preflight',
      headers: {
        host: 'docs.contexos.app',
        'x-contextos-token': sess.token,
      },
    });
    assert.equal(preflightRes.statusCode, 403);

    const chatRes = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: {
        host: 'docs.contexos.app',
        'content-type': 'application/json',
        'x-contextos-token': sess.token,
      },
      payload: {
        prompt: 'Teste bloqueio',
        provider_id: 'antigravity',
      },
    });
    assert.equal(chatRes.statusCode, 403);
  });
});
