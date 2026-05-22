import type { Agent, User } from '../store/chatStore';

export type MentionableUser = User | Agent;

export function uniqueUsersById(users: MentionableUser[]): MentionableUser[] {
  const byId = new Map<string, MentionableUser>();

  for (const user of users) {
    if (user.type === 'SYSTEM') continue;

    const existing = byId.get(user.id);
    if (!existing || (existing.type !== 'AGENT' && user.type === 'AGENT')) {
      byId.set(user.id, user);
    }
  }

  return Array.from(byId.values());
}
