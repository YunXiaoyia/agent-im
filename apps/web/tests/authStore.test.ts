import { describe, it, expect, beforeEach } from 'vitest';
import { useAuthStore } from '../src/store/authStore';

describe('authStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({ token: null, user: null, isAuthenticated: false });
  });

  it('should start unauthenticated', () => {
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.token).toBeNull();
  });

  it('should set auth', () => {
    const user = { id: '1', username: 'test', nickname: null, type: 'HUMAN', status: 'ONLINE', createdAt: '' };
    useAuthStore.getState().setAuth('token123', user);
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.token).toBe('token123');
    expect(state.user).toEqual(user);
    expect(localStorage.getItem('token')).toBe('token123');
  });

  it('should logout', () => {
    const user = { id: '1', username: 'test', nickname: null, type: 'HUMAN', status: 'ONLINE', createdAt: '' };
    useAuthStore.getState().setAuth('token123', user);
    useAuthStore.getState().logout();
    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.token).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
  });
});
