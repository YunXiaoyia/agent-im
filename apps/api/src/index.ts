import fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { prisma } from './prisma';
import { authRoutes } from './domains/auth/routes';
import { userRoutes } from './domains/auth/user-routes';
import { threadRoutes } from './domains/chat/thread-routes';
import { messageRoutes } from './domains/chat/message-routes';
import { collaborationRoutes, threadCollaborationRoutes } from './domains/chat/collaboration-routes';
import { artifactRoutes } from './domains/chat/artifact-routes';
import { workspaceRoutes } from './domains/chat/workspace-routes';
import { registerCoordinatorV2Routes } from './domains/coordinator-v2/routes';
import { agentRoutes } from './domains/agents/routes';
import { createSocketServer } from './websocket';
import { registerDefaultAgents } from './services/agent-init';
import { getConfig } from './config';
import { authenticateRequest, requireAdmin } from './services/auth';
import { initializePresenceState } from './services/presence';

const config = getConfig();
const app = fastify({ logger: true });

app.register(cors, {
  origin: config.isTest ? true : config.corsAllowlist,
  credentials: true,
});
app.register(jwt, { secret: config.jwtSecret });

app.addHook('onReady', async () => {
  await initializePresenceState();
  await registerDefaultAgents();
});

app.decorate('authenticate', authenticateRequest);
app.decorate('requireAdmin', requireAdmin);

app.register(authRoutes, { prefix: '/api/auth' });
app.register(userRoutes, { prefix: '/api/users' });
app.register(threadRoutes, { prefix: '/api/threads' });
app.register(messageRoutes, { prefix: '/api/threads' });
app.register(threadCollaborationRoutes, { prefix: '/api/threads' });
app.register(artifactRoutes, { prefix: '/api/threads' });
app.register(collaborationRoutes, { prefix: '/api' });
app.register(workspaceRoutes, { prefix: '/api' });
app.register(agentRoutes, { prefix: '/api/agents' });
app.register(registerCoordinatorV2Routes, { prefix: '/api/coordinator-v2' });

app.get('/', async () => ({
  status: 'ok',
  service: 'agent-im-api',
  health: '/health',
}));

app.get('/health', async () => ({ status: 'ok' }));

// Attach Socket.IO to the HTTP server immediately so tests can use it
const httpServer = app.server;
createSocketServer(httpServer);

const start = async () => {
  try {
    const { port, host } = config;
    await app.listen({ port, host });
    app.log.info(`Server listening on ${host}:${port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

if (require.main === module) {
  start();
}

export { app };
