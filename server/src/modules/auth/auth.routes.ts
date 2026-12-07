import { FastifyInstance, FastifyReply } from 'fastify';
import { getContexosRuntime } from '../../config/constants.js';
import { loadConfig } from '../../config/storage.js';
import {
  buildSessionCookieHeader,
  createUserSession,
  extractSessionToken,
  getSessionToken,
  revokeUserSession,
} from '../../security/session.js';
import { authService } from './auth.service.js';
import { invitationsService } from './invitations.service.js';

function issueWebUserSession(
  reply: FastifyReply,
  login?: string,
  gitToken?: string
): string | undefined {
  if (getContexosRuntime() !== 'web' || !login) return undefined;
  const { token } = createUserSession({
    userId: login,
    login,
    gitToken,
  });
  reply.header('Set-Cookie', buildSessionCookieHeader(token));
  return token;
}

export async function authRoutes(fastify: FastifyInstance) {
  fastify.get('/api/status', async (_request, reply) => {
    return reply.send(authService.getStatus());
  });

  fastify.post('/api/auth/token', async (request, reply) => {
    const body = (request.body as { token?: string }) || {};
    try {
      const result = await authService.authenticateWithToken(body.token || '');
      const sessionToken = issueWebUserSession(reply, result?.user?.login, body.token);
      return reply.send(sessionToken ? { ...result, session_token: sessionToken } : result);
    } catch (err) {
      return reply.status(401).send({ error: (err as Error)?.message || 'Falha na autenticação' });
    }
  });

  fastify.post('/api/auth/device/code', async (request, reply) => {
    const body = (request.body as { client_id?: string }) || {};
    try {
      const result = await authService.requestDeviceCode(body.client_id);
      return reply.send(result);
    } catch (err) {
      return reply
        .status(400)
        .send({ error: (err as Error)?.message || 'Erro ao gerar código do dispositivo' });
    }
  });

  fastify.post('/api/auth/device/poll', async (request, reply) => {
    const body = (request.body as { device_code?: string; client_id?: string }) || {};
    if (!body.device_code) {
      return reply.status(400).send({ error: 'device_code é obrigatório' });
    }
    try {
      const result = await authService.pollDeviceToken(body.device_code, body.client_id);
      if (result.status === 'success' && result.user?.login) {
        const cfg = loadConfig();
        const sessionToken = issueWebUserSession(reply, result.user.login, cfg.token);
        if (sessionToken) {
          return reply.send({ ...result, session_token: sessionToken });
        }
      }
      return reply.send(result);
    } catch (err) {
      return reply
        .status(400)
        .send({ error: (err as Error)?.message || 'Erro ao verificar autorização' });
    }
  });

  fastify.get('/api/auth/accounts', async (_request, reply) => {
    return reply.send({ accounts: authService.getAccounts() });
  });

  fastify.post('/api/auth/accounts/switch', async (request, reply) => {
    const body = (request.body as { account_id?: string }) || {};
    if (!body.account_id) {
      return reply.status(400).send({ error: 'account_id é obrigatório' });
    }
    try {
      const res = await authService.switchAccount(body.account_id);
      const cfg = loadConfig();
      const sessionToken = issueWebUserSession(reply, res?.user?.login, cfg.token);
      return reply.send(sessionToken ? { ...res, session_token: sessionToken } : res);
    } catch (err) {
      return reply.status(400).send({ error: (err as Error)?.message || 'Erro ao alternar conta' });
    }
  });

  fastify.delete('/api/auth/accounts/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!id) {
      return reply.status(400).send({ error: 'ID da conta é obrigatório' });
    }
    try {
      const res = authService.removeAccount(decodeURIComponent(id));
      return reply.send(res);
    } catch (err) {
      return reply.status(400).send({ error: (err as Error)?.message || 'Erro ao remover conta' });
    }
  });

  fastify.post('/api/auth/logout', async (request, reply) => {
    revokeUserSession(extractSessionToken(request));
    const res = authService.logout();
    if (getContexosRuntime() === 'web') {
      const fallbackToken = getSessionToken();
      reply.header('Set-Cookie', buildSessionCookieHeader(fallbackToken));
      return reply.send({ ...res, session_token: fallbackToken });
    }
    return reply.send(res);
  });

  fastify.get('/api/auth/invitations', async (_request, reply) => {
    try {
      const result = await invitationsService.getPendingInvitations();
      return reply.send(result);
    } catch (err) {
      return reply
        .status(500)
        .send({ error: (err as Error)?.message || 'Erro ao consultar convites' });
    }
  });

  fastify.post('/api/auth/invitations/accept', async (request, reply) => {
    const body =
      (request.body as { type: 'repository' | 'org'; id?: number | string; org?: string }) || {};
    try {
      const result = await invitationsService.acceptInvitation(body);
      return reply.send(result);
    } catch (err) {
      return reply
        .status(400)
        .send({ error: (err as Error)?.message || 'Erro ao aceitar convite' });
    }
  });

  fastify.post('/api/auth/invitations/decline', async (request, reply) => {
    const body =
      (request.body as { type: 'repository' | 'org'; id?: number | string; org?: string }) || {};
    try {
      const result = await invitationsService.declineInvitation(body);
      return reply.send(result);
    } catch (err) {
      return reply
        .status(400)
        .send({ error: (err as Error)?.message || 'Erro ao recusar convite' });
    }
  });
}
