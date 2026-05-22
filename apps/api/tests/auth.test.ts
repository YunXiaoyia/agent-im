import { describe, it, expect, beforeAll } from 'vitest';
import { app } from '../src/index';

const server = app;

let testUsername: string;

describe('Auth API', () => {
  beforeAll(() => {
    testUsername = `testuser_${Date.now()}`;
  });

  it('POST /api/auth/register - should register a new user', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: testUsername, password: 'testpass', nickname: 'Test' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.token).toBeDefined();
    expect(body.user.username).toBe(testUsername);
  });

  it('POST /api/auth/register - should reject duplicate username', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: testUsername, password: 'testpass' },
    });
    expect(res.statusCode).toBe(409);
  });

  it('POST /api/auth/login - should login with valid credentials', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'testpass' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.token).toBeDefined();
    expect(body.user.username).toBe(testUsername);
  });

  it('POST /api/auth/login - should reject invalid credentials', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'wrongpass' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('GET /api/auth/me - should return current user with valid token', async () => {
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'testpass' },
    });
    const { token } = JSON.parse(loginRes.payload);

    const res = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.user.username).toBe(testUsername);
  });

  it('GET /api/auth/me - should reject without token', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/auth/me',
    });
    expect(res.statusCode).toBe(401);
  });

  it('PATCH /api/users/me - should update profile nickname', async () => {
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'testpass' },
    });
    const { token } = JSON.parse(loginRes.payload);

    const res = await server.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { nickname: 'Updated Test' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.user.nickname).toBe('Updated Test');
  });

  it('PATCH /api/users/me - should reject password change with wrong current password', async () => {
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'testpass' },
    });
    const { token } = JSON.parse(loginRes.payload);

    const res = await server.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: 'wrongpass', newPassword: 'newpass123' },
    });

    expect(res.statusCode).toBe(401);
  });

  it('PATCH /api/users/me - should update password', async () => {
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'testpass' },
    });
    const { token } = JSON.parse(loginRes.payload);

    const res = await server.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: 'testpass', newPassword: 'newpass123' },
    });
    expect(res.statusCode).toBe(200);

    const nextLoginRes = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: testUsername, password: 'newpass123' },
    });
    expect(nextLoginRes.statusCode).toBe(200);
  });
});

describe('Users API', () => {
  let token: string;

  beforeAll(async () => {
    const username = `users_auth_${Date.now()}`;
    await server.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username, password: 'testpass', nickname: username },
    });
    const loginRes = await server.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password: 'testpass' },
    });
    token = JSON.parse(loginRes.payload).token;
  });

  it('GET /api/users - should return user list', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/users',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.users)).toBe(true);
    expect(body.users.length).toBeGreaterThan(0);
  });

  it('GET /api/users?search=alice - should filter users', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/users?search=alice',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.users.some((u: any) => u.username === 'alice')).toBe(true);
  });

  it('GET /api/users/online - should return online users', async () => {
    const res = await server.inject({
      method: 'GET',
      url: '/api/users/online',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.users)).toBe(true);
  });
});
