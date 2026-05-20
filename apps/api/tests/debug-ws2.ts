import { io as ClientIO } from 'socket.io-client';
import { app } from '../src/index';

async function main() {
  console.log('debug-ws2 start');
  const httpServer = app.server;
  console.log('got server', httpServer.listening);
  if (!httpServer.listening) {
    await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', () => r()));
  }
  const port = (httpServer.address() as any).port;
  const baseUrl = 'http://127.0.0.1:' + port;
  console.log('baseUrl', baseUrl);

  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'alice_debug3', password: 'testpass', nickname: 'Alice' } });
  const loginRes = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'alice_debug3', password: 'testpass' } });
  const token = JSON.parse(loginRes.payload).token;
  console.log('got token');

  const socket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
  console.log('created socket');
  await new Promise<void>(r => socket.once('connect', () => r()));
  console.log('socket connected');

  socket.emit('thread:join', { threadId: 'nonexistent' });
  await new Promise(r => setTimeout(r, 500));
  console.log('after join emit');

  socket.disconnect();
  console.log('socket disconnected');
  await new Promise<void>(r => setTimeout(() => r(), 200));
  httpServer.close(() => console.log('server closed'));
}

main().catch(e => { console.error(e); process.exit(1); });
