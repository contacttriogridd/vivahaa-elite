import { Controller, Delete, Get, HttpCode, Logger, Module, Param, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { AppConfig } from '../../config/app-config';
import { CurrentUser, Roles, type AuthUser } from '../../common/decorators';
import { PrismaService } from '../../common/prisma.service';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../../common/zod';
import { RealtimeService } from '../notifications/realtime.service';
import { MessagingService } from './messaging.service';

const sendSchema = z.object({ body: z.string().trim().min(1, 'Type a message').max(2000) });
const openSchema = z.object({ profileId: z.string().min(1).max(40) });
const pageSchema = z.object({ before: z.coerce.date().optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });

@ApiTags('Messaging')
@Roles('CUSTOMER')
@Controller('conversations')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.messaging.list(user.id);
  }

  @Post()
  @ApiZodBody(openSchema)
  open(@CurrentUser() user: AuthUser, @ZBody(openSchema) body: z.infer<typeof openSchema>) {
    return this.messaging.open(user.id, body.profileId);
  }

  @Get(':id/messages')
  @ApiZodQuery(pageSchema)
  messages(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZQuery(pageSchema) q: z.infer<typeof pageSchema>) {
    return this.messaging.messages(user.id, id, q.before, q.limit);
  }

  @Post(':id/messages')
  @ApiZodBody(sendSchema)
  send(@CurrentUser() user: AuthUser, @Param('id') id: string, @ZBody(sendSchema) body: z.infer<typeof sendSchema>) {
    return this.messaging.send(user.id, id, body.body);
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.messaging.markRead(user.id, id);
  }

  @Delete('messages/:messageId')
  remove(@CurrentUser() user: AuthUser, @Param('messageId') messageId: string) {
    return this.messaging.deleteMessage(user.id, messageId);
  }
}

/**
 * Real-time channel. Clients connect with { auth: { token } } using GET /auth/ws-token (valid 60s).
 * Each socket joins its own user room; domain services push events through RealtimeService.
 */
@WebSocketGateway({ cors: { origin: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(','), credentials: true } })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger('Realtime');
  @WebSocketServer() server!: Server;

  constructor(
    private readonly realtime: RealtimeService,
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
  ) {}

  afterInit(server: Server) {
    this.realtime.attach(server);
  }

  async handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth as { token?: string } | undefined)?.token;
      if (!token) throw new Error('missing token');
      const payload = await this.jwt.verifyAsync<{ sub: string; typ: string }>(token, { secret: this.config.env.WS_TOKEN_SECRET, algorithms: ['HS256'] });
      if (payload.typ !== 'ws') throw new Error('wrong token type');
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, status: true } });
      if (!user || user.status !== 'ACTIVE') throw new Error('inactive user');
      client.data.userId = user.id;
      await client.join(`user:${user.id}`);
    } catch (e) {
      this.logger.debug(`Socket rejected: ${(e as Error).message}`);
      client.emit('auth:error', { message: 'Please sign in again.' });
      client.disconnect(true);
    }
  }

  @SubscribeMessage('typing')
  async typing(@ConnectedSocket() client: Socket, @MessageBody() body: { conversationId?: string; isTyping?: boolean }) {
    const userId = client.data.userId as string | undefined;
    if (!userId || typeof body?.conversationId !== 'string') return;
    const other = await this.messaging.isParticipant(userId, body.conversationId);
    if (other) this.realtime.emitToUser(other, 'typing', { conversationId: body.conversationId, userId, isTyping: body.isTyping !== false });
  }
}

@Module({
  controllers: [MessagingController],
  providers: [MessagingService, RealtimeGateway],
  exports: [MessagingService],
})
export class MessagingModule {}
