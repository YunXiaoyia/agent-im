import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default api;

export const authApi = {
  register: (data: { username: string; password: string; nickname?: string }) =>
    api.post('/auth/register', data),
  login: (data: { username: string; password: string }) => api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
};

export const userApi = {
  list: (search?: string) => api.get('/users', { params: { search } }),
  updateMe: (data: { nickname?: string; currentPassword?: string; newPassword?: string }) =>
    api.patch('/users/me', data),
  online: () => api.get('/users/online'),
};

export const threadApi = {
  list: () => api.get('/threads'),
  get: (id: string) => api.get(`/threads/${id}`),
  create: (data: { type: string; name?: string; memberIds: string[]; defaultPmId?: string }) => api.post('/threads', data),
  update: (id: string, data: { name?: string }) => api.patch(`/threads/${id}`, data),
  remove: (id: string) => api.delete(`/threads/${id}`),
  messages: (id: string, params?: { cursor?: string; limit?: number }) =>
    api.get(`/threads/${id}/messages`, { params }),
  sendMessage: (id: string, data: { content: string; mentions?: string[] }) =>
    api.post(`/threads/${id}/messages`, data),
  collaborations: (id: string) => api.get(`/threads/${id}/collaborations`),
  collaborationWorkroom: (id: string) => api.get(`/collaborations/${id}/workroom`),
};

export const artifactApi = {
  get: (threadId: string, artifactId: string) => api.get(`/threads/${threadId}/artifacts/${artifactId}`),
  createVersion: (
    threadId: string,
    artifactId: string,
    data: { title?: string; content: string; contentType?: string; metadata?: Record<string, unknown> | null }
  ) => api.post(`/threads/${threadId}/artifacts/${artifactId}/versions`, data),
  deploy: (
    threadId: string,
    artifactId: string,
    data: { versionId?: string; forceFailure?: boolean; metadata?: Record<string, unknown> | null }
  ) => api.post(`/threads/${threadId}/artifacts/${artifactId}/deployments`, data),
};

export const workspaceApi = {
  get: (workspaceId: string) => api.get(`/workspaces/${workspaceId}`),
  readFile: (workspaceId: string, params: { path: string; agentUserId?: string }) =>
    api.get(`/workspaces/${workspaceId}/files`, { params }),
  writeFile: (
    workspaceId: string,
    data: {
      path: string;
      content: string;
      agentUserId?: string;
      invocationId?: string;
      participantId?: string;
      contentType?: string;
      metadata?: Record<string, unknown> | null;
    }
  ) => api.post(`/workspaces/${workspaceId}/files`, data),
  execute: (
    workspaceId: string,
    data: {
      agentUserId: string;
      invocationId?: string;
      participantId?: string;
      command: string;
      args?: string[];
      cwd?: string;
      timeoutMs?: number;
    }
  ) => api.post(`/workspaces/${workspaceId}/executions`, data),
};

export const agentApi = {
  list: () => api.get('/agents'),
  update: (
    id: string,
    data: {
      nickname?: string;
      role?: string;
      provider?: string;
      model?: string;
      systemPrompt?: string | null;
      parameters?: Record<string, unknown> | null;
      skills?: string[];
    }
  ) => api.put(`/agents/${id}`, data),
  runtimeContract: () => api.get('/agents/runtime/contract'),
  runtimeHealth: (provider: string, model: string) =>
    api.get('/agents/runtime/health', { params: { provider, model } }),
};
