import { io as ClientIO } from 'socket.io-client';
import { app } from '../src/index';

async function main() {
  console.log('debug-ws3 start');
  const httpServer = app.server;
  if (!httpServer.listening) {
    await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', () => r()));
  }
  const port = (httpServer.address() as any).port;
  const baseUrl = 'http://127.0.0.1:' + port;

  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'alice_debug4', password: 'testpass', nickname: 'Alice' } });
  const loginRes = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'alice_debug4', password: 'testpass' } });
  const token = JSON.parse(loginRes.payload).token;

  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'bob_debug4', password: 'testpass', nickname: 'Bob' } });
  const bobLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'bob_debug4', password: 'testpass' } });
  const bobToken = JSON.parse(bobLogin.payload).token;
  const bobMe = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: 'Bearer ' + bobToken } });
  const bobId = JSON.parse(bobMe.payload).user.id;

  const threadRes = await app.inject({ method: 'POST', url: '/api/threads', headers: { authorization: 'Bearer ' + token }, payload: { type: 'DIRECT', memberIds: [bobId] } });
  const threadId = JSON.parse(threadRes.payload).thread.id;
  console.log('threadId', threadId);

  const aliceSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
  const bobSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: bobToken } });

  await Promise.all([
    new Promise<void>(r => aliceSocket.once('connect', () => r())),
    new Promise<void>(r => bobSocket.once('connect', () => r())),
  ]);
  console.log('both connected');

  aliceSocket.emit('thread:join', { threadId });
  bobSocket.emit('thread:join', { threadId });
  await new Promise(r => setTimeout(r, 500));
  console.log('after join');

  const msgPromise = new Promise(r => bobSocket.once('message:new', r));
  aliceSocket.emit('message:send', { threadId, content: 'Hello via WS' });
  const msg = await msgPromise;
  console.log('msg received', (msg as any).content);

  aliceSocket.disconnect();
  bobSocket.disconnect();
  await new Promise<void>(r => setTimeout(() => r(), 200));
  httpServer.close(() => console.log('server closed'));
}

main().catch(e => { console.error(e); process.exit(1); });
