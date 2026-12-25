import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, Role } from '@prisma/client';
import type { Request } from 'express';

export const IS_PUBLIC = 'isPublic';
export const ROLES_KEY = 'roles';
export const PERMISSIONS_KEY = 'permissions';
export const SKIP_CSRF = 'skipCsrf';

/** Route needs no authentication. Optional auth still populates req.user when a valid cookie is present. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Restrict to roles. SUPER_ADMIN passes every role check that includes STAFF. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
/** Staff permission(s) required (any of). SUPER_ADMIN always passes. */
export const RequirePermissions = (...perms: Permission[]) => SetMetadata(PERMISSIONS_KEY, perms);
/** Machine-to-machine endpoints (payment webhooks) authenticated by signature instead. */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

export interface AuthUser {
  id: string;
  role: Role;
  sessionId: string;
  email: string;
  fullName: string;
}

export type AuthedRequest = Request & { user?: AuthUser; requestId?: string };

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return req.user as AuthUser;
});

export const ClientInfo = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return { ip: req.ip ?? null, userAgent: (req.headers['user-agent'] as string | undefined)?.slice(0, 300) ?? null };
});
export type ClientMeta = { ip: string | null; userAgent: string | null };
