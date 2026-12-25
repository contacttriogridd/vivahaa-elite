import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Permission, Role } from '@prisma/client';
import { AppConfig } from '../../config/app-config';
import { IS_PUBLIC, PERMISSIONS_KEY, ROLES_KEY, SKIP_CSRF, type AuthedRequest } from '../../common/decorators';
import { safeEqual } from '../../common/crypto';
import { PrismaService } from '../../common/prisma.service';
import { SessionCache } from './session-cache';

export const COOKIE_ACCESS = 've_at';
export const COOKIE_REFRESH = 've_rt';
export const COOKIE_CSRF = 've_csrf';

export interface AccessPayload {
  sub: string;
  sid: string;
  role: Role;
}

function bearer(req: AuthedRequest): string | undefined {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
}

/** Global guard 1: authenticates via the access-token cookie (or Bearer header for API clients). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly sessions: SessionCache,
    private readonly config: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const token: string | undefined = req.cookies?.[COOKIE_ACCESS] ?? bearer(req);

    if (token) {
      try {
        const payload = await this.jwt.verifyAsync<AccessPayload>(token, { secret: this.config.env.JWT_ACCESS_SECRET, algorithms: ['HS256'] });
        const session = await this.sessions.check(payload.sid);
        if (session) {
          req.user = { id: session.userId, role: session.role, sessionId: payload.sid, email: session.email, fullName: session.fullName };
        }
      } catch {
        // expired or tampered: treated as anonymous; the client refreshes and retries
      }
    }
    if (isPublic) return true;
    if (!req.user) throw new UnauthorizedException({ message: 'Please sign in to continue.', code: 'UNAUTHENTICATED' });
    return true;
  }
}

/** Global guard 2: double-submit CSRF token on every state-changing request from a browser session. */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    if (this.reflector.getAllAndOverride<boolean>(SKIP_CSRF, [ctx.getHandler(), ctx.getClass()])) return true;
    const usesCookies = !!(req.cookies?.[COOKIE_ACCESS] || req.cookies?.[COOKIE_REFRESH]);
    if (!usesCookies && bearer(req)) return true; // non-browser client, no ambient credentials
    const cookie = req.cookies?.[COOKIE_CSRF] as string | undefined;
    const header = req.headers['x-csrf-token'];
    if (!cookie || typeof header !== 'string' || !safeEqual(cookie, header)) {
      throw new ForbiddenException({ message: 'Your session security token is missing or expired. Please refresh the page.', code: 'CSRF' });
    }
    return true;
  }
}

/** Global guard 3: role restriction declared with @Roles(). */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true;
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user) throw new UnauthorizedException({ message: 'Please sign in to continue.', code: 'UNAUTHENTICATED' });
    const allowed = roles.includes(user.role) || (user.role === 'SUPER_ADMIN' && roles.includes('STAFF'));
    if (!allowed) throw new ForbiddenException({ message: 'You do not have access to this area.', code: 'FORBIDDEN_ROLE' });
    return true;
  }
}

/** Global guard 4: staff permissions declared with @RequirePermissions(). Loaded fresh, so revocation is immediate. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const perms = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!perms?.length) return true;
    const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user) throw new UnauthorizedException({ message: 'Please sign in to continue.', code: 'UNAUTHENTICATED' });
    if (user.role === 'SUPER_ADMIN') return true;
    if (user.role !== 'STAFF') throw new ForbiddenException({ message: 'You do not have access to this area.', code: 'FORBIDDEN_ROLE' });
    const count = await this.prisma.staffPermission.count({ where: { userId: user.id, permission: { in: perms } } });
    if (count === 0) throw new ForbiddenException({ message: 'Your staff account does not have permission for this action.', code: 'FORBIDDEN_PERMISSION' });
    return true;
  }
}
