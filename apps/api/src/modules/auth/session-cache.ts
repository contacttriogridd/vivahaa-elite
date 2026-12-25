import { Injectable } from '@nestjs/common';
import type { Role, UserStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';

interface Entry {
  valid: boolean;
  userId: string;
  role: Role;
  status: UserStatus;
  email: string;
  fullName: string;
  expires: number;
}

/**
 * Per-request session validation with a short in-memory cache (30 s).
 * Revocation (logout, suspension, password change) clears entries immediately on this instance;
 * other instances converge within the TTL. Access tokens themselves live 15 minutes.
 */
@Injectable()
export class SessionCache {
  private readonly ttlMs = 30_000;
  private readonly map = new Map<string, Entry>();

  constructor(private readonly prisma: PrismaService) {}

  async check(sessionId: string): Promise<Entry | null> {
    const now = Date.now();
    const hit = this.map.get(sessionId);
    if (hit && hit.expires > now) return hit.valid ? hit : null;

    const session = await this.prisma.session.findUnique({
      where: { id: sessionId },
      select: { revokedAt: true, expiresAt: true, user: { select: { id: true, role: true, status: true, email: true, fullName: true } } },
    });
    const valid =
      !!session && !session.revokedAt && session.expiresAt > new Date() && ['ACTIVE', 'DELETION_REQUESTED'].includes(session.user.status);
    const entry: Entry = {
      valid,
      userId: session?.user.id ?? '',
      role: session?.user.role ?? 'CUSTOMER',
      status: session?.user.status ?? 'DELETED',
      email: session?.user.email ?? '',
      fullName: session?.user.fullName ?? '',
      expires: now + this.ttlMs,
    };
    this.map.set(sessionId, entry);
    if (this.map.size > 50_000) this.map.clear();
    return valid ? entry : null;
  }

  invalidateSession(sessionId: string) {
    this.map.delete(sessionId);
  }

  invalidateUser(userId: string) {
    for (const [sid, e] of this.map) if (e.userId === userId) this.map.delete(sid);
  }
}
