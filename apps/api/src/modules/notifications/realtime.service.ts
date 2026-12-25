import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';

/** Bridge between domain services and the Socket.IO server (set by the gateway on init). */
@Injectable()
export class RealtimeService {
  private server?: Server;

  attach(server: Server) {
    this.server = server;
  }

  emitToUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }

  emitToRoom(room: string, event: string, payload: unknown) {
    this.server?.to(room).emit(event, payload);
  }

  isOnline(userId: string): boolean {
    return (this.server?.sockets.adapter.rooms.get(`user:${userId}`)?.size ?? 0) > 0;
  }
}
