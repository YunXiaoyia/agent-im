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
  online: () => api.get('/users/online'),
};

export const threadApi = {
  list: () => api.get('/threads'),
  get: (id: string) => api.get(`/threads/${id}`),
  create: (data: { type: string; name?: string; memberIds: string[] }) => api.post('/threads', data),
  messages: (id: string, params?: { cursor?: string; limit?: number }) =>
    api.get(`/threads/${id}/messages`, { params }),
  sendMessage: (id: string, data: { content: string; mentions?: string[] }) =>
    api.post(`/threads/${id}/messages`, data),
};

export const agentApi = {
  list: () => api.get('/agents'),
};
