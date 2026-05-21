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

export async function initializePresenceState(): Promise<void> {
  presenceRegistry.reset();

  await prisma.user.updateMany({
    where: {
      status: {
        not: UserStatus.OFFLINE,
      },
    },
    data: {
      status: UserStatus.OFFLINE,
    },
  });
}

export function resolvePresenceStatus(userId: string): PresenceStatus {
  return presenceRegistry.isOnline(userId) ? UserStatus.ONLINE : UserStatus.OFFLINE;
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
