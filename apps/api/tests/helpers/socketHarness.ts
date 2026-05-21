import { registerSocketConnection, setSocketServerForTesting, SocketConnectionAdapter, SocketServerEmitter, verifySocketToken } from '../../src/websocket';

type EventHandler = (payload: any) => void | Promise<void>;

class MemorySocketServer implements SocketServerEmitter {
  private rooms = new Map<string, Set<MemorySocket>>();
  private sockets = new Set<MemorySocket>();

  registerSocket(socket: MemorySocket): void {
    this.sockets.add(socket);
  }

  unregisterSocket(socket: MemorySocket): void {
    this.sockets.delete(socket);
    for (const room of this.rooms.values()) {
      room.delete(socket);
    }
  }

  addToRoom(room: string, socket: MemorySocket): void {
    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Set());
    }
    this.rooms.get(room)!.add(socket);
  }

  removeFromRoom(room: string, socket: MemorySocket): void {
    this.rooms.get(room)?.delete(socket);
  }

  emit(event: string, payload: unknown): void {
    for (const socket of this.sockets) {
      socket.pushServerEvent(event, payload);
    }
  }

  to(room: string) {
    return {
      emit: (event: string, payload: unknown) => {
        for (const socket of this.rooms.get(room) || []) {
          socket.pushServerEvent(event, payload);
        }
      },
    };
  }

  emitToRoomExcept(room: string, sender: MemorySocket, event: string, payload: unknown): void {
    for (const socket of this.rooms.get(room) || []) {
      if (socket !== sender) {
        socket.pushServerEvent(event, payload);
      }
    }
  }
}

export class MemorySocket implements SocketConnectionAdapter {
  private static nextId = 1;

  public readonly id: string;
  public data = {} as any;
  private clientHandlers = new Map<string, EventHandler[]>();
  private serverEventQueue = new Map<string, unknown[]>();
  private serverHandlers = new Map<string, EventHandler[]>();
  private disconnectHandlers: Array<(reason?: string) => void | Promise<void>> = [];
  private connected = false;

  constructor(private readonly server: MemorySocketServer, token?: string) {
    this.id = `memory-socket-${MemorySocket.nextId++}`;
    const decoded = verifySocketToken(token);
    this.data.userId = decoded.userId;
    this.data.username = decoded.username;
    this.server.registerSocket(this);
    this.connected = true;
  }

  async start(): Promise<void> {
    setSocketServerForTesting(this.server);
    await registerSocketConnection(this.server, this);
  }

  join(room: string): void {
    this.server.addToRoom(room, this);
  }

  leave(room: string): void {
    this.server.removeFromRoom(room, this);
  }

  emitToClient(event: string, payload: unknown): void {
    this.pushServerEvent(event, payload);
  }

  emitToRoomExceptSelf(room: string, event: string, payload: unknown): void {
    this.server.emitToRoomExcept(room, this, event, payload);
  }

  onClientEvent(event: string, handler: EventHandler): void {
    const existing = this.clientHandlers.get(event) || [];
    existing.push(handler);
    this.clientHandlers.set(event, existing);
  }

  onDisconnect(handler: (reason?: string) => void | Promise<void>): void {
    this.disconnectHandlers.push(handler);
  }

  async emitClientEvent(event: string, payload: unknown): Promise<void> {
    for (const handler of this.clientHandlers.get(event) || []) {
      await handler(payload);
    }
  }

  onceServerEvent<T = any>(event: string): Promise<T> {
    const existing = this.serverEventQueue.get(event);
    if (existing && existing.length > 0) {
      return Promise.resolve(existing.shift() as T);
    }

    return new Promise((resolve) => {
      const key = `__once__${event}`;
      const handlers = this.clientHandlers.get(key) || [];
      handlers.push((payload) => resolve(payload as T));
      this.clientHandlers.set(key, handlers);
    });
  }

  onServerEvent(event: string, handler: EventHandler): void {
    const handlers = this.serverHandlers.get(event) || [];
    handlers.push(handler);
    this.serverHandlers.set(event, handlers);
  }

  removeAllServerListeners(event?: string): void {
    if (event) {
      this.serverHandlers.delete(event);
      this.serverEventQueue.delete(event);
      this.clientHandlers.delete(`__once__${event}`);
      return;
    }

    this.serverHandlers.clear();
    this.serverEventQueue.clear();
    this.clientHandlers.clear();
  }

  pushServerEvent(event: string, payload: unknown): void {
    for (const handler of this.serverHandlers.get(event) || []) {
      void handler(payload);
    }

    const onceKey = `__once__${event}`;
    const onceHandlers = this.clientHandlers.get(onceKey) || [];
    if (onceHandlers.length > 0) {
      const handler = onceHandlers.shift()!;
      this.clientHandlers.set(onceKey, onceHandlers);
      void handler(payload);
      return;
    }

    const queue = this.serverEventQueue.get(event) || [];
    queue.push(payload);
    this.serverEventQueue.set(event, queue);
  }

  async disconnect(reason = 'client disconnect'): Promise<void> {
    if (!this.connected) {
      return;
    }

    this.connected = false;
    for (const handler of this.disconnectHandlers) {
      await handler(reason);
    }
    this.server.unregisterSocket(this);
  }
}

export function createMemorySocketServer(): MemorySocketServer {
  return new MemorySocketServer();
}
