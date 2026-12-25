import { Global, Injectable, Logger, Module } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService, type Tx } from '../../common/prisma.service';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  details?: Prisma.InputJsonValue;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');
  constructor(private readonly prisma: PrismaService) {}

  /** Writes an audit row. Inside a transaction pass `tx` so the log commits atomically with the change. */
  async log(entry: AuditEntry, tx?: Tx) {
    const db = tx ?? this.prisma;
    try {
      await db.adminAuditLog.create({ data: { ...entry, details: entry.details ?? undefined } });
    } catch (e) {
      if (tx) throw e;
      this.logger.error(`Failed to write audit log for ${entry.action}`, e as Error);
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
