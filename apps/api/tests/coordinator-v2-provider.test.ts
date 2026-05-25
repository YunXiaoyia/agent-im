import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/index';
import { getCoordinatorV2ProviderHealth, listCoordinatorV2Providers } from '../src/services/coordinator-v2/provider-policy';

const server = app;

async function registerAndLogin(username: string) {
  await server.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, password: 'testpass', nickname: username },
  });
  const res = await server.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username, password: 'testpass' },
  });
  return JSON.parse(res.payload).token as string;
}

describe('Coordinator V2 provider list, health, and fallback policy', () => {
  let token: string;

  beforeAll(async () => {
    token = await registerAndLogin(`coord_v2_provider_${Date.now()}`);
  });

  it('lists mock, qwen, and deepseek providers through API and policy helper', async () => {
    const providers = listCoordinatorV2Providers().map((provider) => provider.provider);
    expect(providers).toEqual(expect.arrayContaining(['mock', 'qwen', 'deepseek']));

    const res = await server.inject({
      method: 'GET',
      url: '/api/coordinator-v2/providers',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.providers.map((provider: any) => provider.provider)).toEqual(expect.arrayContaining(['mock', 'qwen', 'deepseek']));
  });

  it('returns non-secret health responses for Qwen and DeepSeek missing keys', async () => {
    const qwen = getCoordinatorV2ProviderHealth('qwen', 'qwen-plus');
    const deepseek = getCoordinatorV2ProviderHealth('deepseek', 'deepseek-chat');
    expect(qwen.provider).toBe('qwen');
    expect(deepseek.provider).toBe('deepseek');
    expect(JSON.stringify([qwen, deepseek])).not.toMatch(/DASHSCOPE_API_KEY|DEEPSEEK_API_KEY|sk-/);

    const res = await server.inject({
      method: 'GET',
      url: '/api/coordinator-v2/providers/qwen/health?model=qwen-plus',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(JSON.parse(res.payload))).not.toMatch(/DASHSCOPE_API_KEY|sk-/);
  });

  it('keeps fallback disabled by default and records explicit fallback policy when allowed', async () => {
    const noFallback = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: { question: 'No fallback', providers: ['mock'], backend: 'mock', interactive: false },
    });
    expect(noFallback.statusCode).toBe(201);
    expect(JSON.parse(noFallback.payload).run.fallbackAllowed).toBe(false);

    const fallback = await server.inject({
      method: 'POST',
      url: '/api/coordinator-v2/runs',
      headers: { authorization: `Bearer ${token}` },
      payload: { question: 'Fallback allowed', providers: ['qwen', 'mock'], allowFallback: true, backend: 'mock', interactive: false },
    });
    expect(fallback.statusCode).toBe(201);
    const run = JSON.parse(fallback.payload).run;
    expect(run.fallbackAllowed).toBe(true);
    expect(run.providerList).toEqual(['qwen', 'mock']);
    expect(run.workerTasks.every((task: any) => task.provider === 'qwen')).toBe(true);
  });

  it('exposes provider selection for mock/qwen/deepseek worker invoke compatibility', () => {
    expect(getCoordinatorV2ProviderHealth('mock', 'mock').available).toBe(true);
    expect(getCoordinatorV2ProviderHealth('qwen', 'qwen-plus').model).toBe('qwen-plus');
    expect(getCoordinatorV2ProviderHealth('deepseek', 'deepseek-chat').model).toBe('deepseek-chat');
  });
});
