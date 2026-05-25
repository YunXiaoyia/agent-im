import { UserStatus } from '@agent-im/shared';
import { prisma } from '../prisma';
import type { SocketServerEmitter } from '../websocket';

type PresenceStatus = UserStatus.ONLINE | UserStatus.OFFLINE;

class PresenceRegistry {
  private readonly connectionsByUser = new Map<string, Set<string>>();

  registerConnection(userId: string, connectionId: string): { becameOnline: boolean; connectionCount: number } {
    const existingConnections = this.connectionsByUser.get(userId) ?? new Set<string>();
    const wasOnline = existingConnections.size > 0;

    existingConnections.add(connectionId);
    this.connectionsByUser.set(userId, existingConnections);

    return {
      becameOnline: !wasOnline,
      connectionCount: existingConnections.size,
    };
  }

  unregisterConnection(userId: string, connectionId: string): { becameOffline: boolean; connectionCount: number } {
    const existingConnections = this.connectionsByUser.get(userId);
    if (!existingConnections || !existingConnections.has(connectionId)) {
      return {
        becameOffline: false,
        connectionCount: existingConnections?.size ?? 0,
      };
    }

    existingConnections.delete(connectionId);

    if (existingConnections.size === 0) {
      this.connectionsByUser.delete(userId);
      return {
        becameOffline: true,
        connectionCount: 0,
      };
    }

    return {
      becameOffline: false,
      connectionCount: existingConnections.size,
    };
  }

  isOnline(userId: string): boolean {
    return (this.connectionsByUser.get(userId)?.size ?? 0) > 0;
  }

  getOnlineUserIds(): string[] {
    return Array.from(this.connectionsByUser.entries())
      .filter(([, connections]) => connections.size > 0)
      .map(([userId]) => userId);
  }

  reset(): void {
    this.connectionsByUser.clear();
  }
}

export interface PresenceSyncPayload {
  onlineUserIds: string[];
}

export const presenceRegistry = new PresenceRegistry();

function hasSavedApiKey(parameters: string | null | undefined): boolean {
  if (!parameters) {
    return false;
  }

  try {
    const parsed = JSON.parse(parameters);
    return Boolean(parsed && typeof parsed.apiKey === 'string' && parsed.apiKey.length > 0);
  } catch {
    return false;
  }
}

export async function syncAgentPresenceFromConfig(): Promise<void> {
  const agents = await prisma.user.findMany({
    where: { type: 'AGENT' },
    select: {
      id: true,
      agentConfig: {
        select: { parameters: true },
      },
    },
  });

  await Promise.all(
    agents.map((agent) =>
      prisma.user.update({
        where: { id: agent.id },
        data: {
          status: hasSavedApiKey(agent.agentConfig?.parameters) ? UserStatus.ONLINE : UserStatus.OFFLINE,
        },
      })
    )
  );
}

export async function initializePresenceState(): Promise<void> {
  presenceRegistry.reset();

  await prisma.user.updateMany({
    where: {
      type: { not: 'AGENT' },
      status: {
        not: UserStatus.OFFLINE,
      },
    },
    data: {
      status: UserStatus.OFFLINE,
    },
  });

  await syncAgentPresenceFromConfig();
}

export function resolvePresenceStatus(user: { id: string; type?: string; status?: string }): PresenceStatus {
  if (user.type === 'AGENT' && user.status === UserStatus.ONLINE) {
    return UserStatus.ONLINE;
  }

  return presenceRegistry.isOnline(user.id) ? UserStatus.ONLINE : UserStatus.OFFLINE;
}

export function buildPresenceSyncPayload(): PresenceSyncPayload {
  return {
    onlineUserIds: presenceRegistry.getOnlineUserIds(),
  };
}

export async function registerPresenceConnection(
  io: SocketServerEmitter,
  userId: string,
  connectionId: string
): Promise<PresenceSyncPayload> {
  const { becameOnline } = presenceRegistry.registerConnection(userId, connectionId);

  if (becameOnline) {
    await persistPresenceStatus(io, userId, UserStatus.ONLINE);
  }

  return buildPresenceSyncPayload();
}

export async function unregisterPresenceConnection(
  io: SocketServerEmitter,
  userId: string,
  connectionId: string
): Promise<void> {
  const { becameOffline } = presenceRegistry.unregisterConnection(userId, connectionId);

  if (becameOffline) {
    await persistPresenceStatus(io, userId, UserStatus.OFFLINE);
  }
}

async function persistPresenceStatus(io: SocketServerEmitter, userId: string, status: PresenceStatus): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { status },
  });

  io.emit('user:status', { userId, status });
}
