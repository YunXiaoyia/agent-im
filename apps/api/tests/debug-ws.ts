import { io as ClientIO } from 'socket.io-client';
import { app } from '../src/index';

async function main() {
  const httpServer = app.server;
  if (!httpServer.listening) {
    await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', () => r()));
  }
  const port = (httpServer.address() as any).port;
  const baseUrl = 'http://127.0.0.1:' + port;

  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'alice_debug2', password: 'testpass', nickname: 'Alice' } });
  const loginRes = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'alice_debug2', password: 'testpass' } });
  const token = JSON.parse(loginRes.payload).token;

  const meRes = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: 'Bearer ' + token } });
  const aliceId = JSON.parse(meRes.payload).user.id;

  await app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'bob_debug2', password: 'testpass', nickname: 'Bob' } });
  const bobLogin = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'bob_debug2', password: 'testpass' } });
  const bobToken = JSON.parse(bobLogin.payload).token;
  const bobMe = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: 'Bearer ' + bobToken } });
  const bobId = JSON.parse(bobMe.payload).user.id;

  const threadRes = await app.inject({ method: 'POST', url: '/api/threads', headers: { authorization: 'Bearer ' + token }, payload: { type: 'DIRECT', memberIds: [bobId] } });
  const threadId = JSON.parse(threadRes.payload).thread.id;

  console.log('threadId', threadId, 'aliceId', aliceId, 'bobId', bobId);

  const aliceSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
  const bobSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token: bobToken } });

  await Promise.all([
    new Promise<void>(r => aliceSocket.once('connect', () => r())),
    new Promise<void>(r => bobSocket.once('connect', () => r())),
  ]);
  console.log('both connected');

  aliceSocket.emit('thread:join', { threadId });
  bobSocket.emit('thread:join', { threadId });
  await new Promise(r => setTimeout(r, 300));

  const msgPromise = new Promise(r => bobSocket.once('message:new', r));
  aliceSocket.emit('message:send', { threadId, content: 'Hello via WS' });
  const msg = await msgPromise;
  console.log('msg received', (msg as any).content);

  // Now test leave
  const tmpSocket = ClientIO(baseUrl, { transports: ['websocket'], auth: { token } });
  await new Promise<void>(r => tmpSocket.once('connect', () => r()));
  console.log('tmp connected');

  tmpSocket.emit('thread:join', { threadId });
  await new Promise(r => setTimeout(r, 300));

  const msgPromise2 = new Promise(r => tmpSocket.once('message:new', r));
  bobSocket.emit('message:send', { threadId, content: 'After join' });
  const msg2 = await msgPromise2;
  console.log('msg2 received', (msg2 as any).content);

  tmpSocket.emit('thread:leave', { threadId });
  await new Promise(r => setTimeout(r, 300));

  const noMsgPromise = Promise.race([
    new Promise(r => tmpSocket.once('message:new', () => r('received'))),
    new Promise(r => setTimeout(() => r('timeout'), 800)),
  ]);
  bobSocket.emit('message:send', { threadId, content: 'After leave' });
  const result = await noMsgPromise;
  console.log('result', result);

  tmpSocket.disconnect();
  aliceSocket.disconnect();
  bobSocket.disconnect();
  await new Promise<void>(r => httpServer.close(() => r()));
  console.log('done');
}
main().catch(e => { console.error(e); process.exit(1); });
