import fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { prisma } from './prisma';
import { authRoutes } from './domains/auth/routes';
import { userRoutes } from './domains/auth/user-routes';
import { threadRoutes } from './domains/chat/thread-routes';
import { messageRoutes } from './domains/chat/message-routes';
import { agentRoutes } from './domains/agents/routes';
import { createSocketServer } from './websocket';
import { registerDefaultAgents } from './services/agent-init';

const app = fastify({ logger: true });

app.register(cors, { origin: true, credentials: true });
app.register(jwt, { secret: process.env.JWT_SECRET || 'change-me-in-production' });

app.decorate('authenticate', async (request: any, reply: any) => {
  try {
    const decoded = await request.jwtVerify();
    request.user = decoded;
  } catch (err) {
    reply.status(401).send({ error: 'Unauthorized' });
  }
});

app.register(authRoutes, { prefix: '/api/auth' });
app.register(userRoutes, { prefix: '/api/users' });
app.register(threadRoutes, { prefix: '/api/threads' });
app.register(messageRoutes, { prefix: '/api/threads' });
app.register(agentRoutes, { prefix: '/api/agents' });

app.get('/health', async () => ({ status: 'ok' }));

// Attach Socket.IO to the HTTP server immediately so tests can use it
const httpServer = app.server;
createSocketServer(httpServer);

// Register default agents from database
registerDefaultAgents().catch((err) => {
  app.log.error('Failed to register default agents', err);
});

const start = async () => {
  try {
    const port = Number(process.env.PORT) || 3001;
    await app.listen({ port, host: '0.0.0.0' });
    app.log.info(`Server listening on ${port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

if (require.main === module) {
  start();
}

export { app };
