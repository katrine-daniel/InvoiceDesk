import type { AuthUser, UserRole } from '@invoicedesk/shared';
import { createParamDecorator, SetMetadata, UnauthorizedException, type ExecutionContext } from '@nestjs/common';

export const IS_PUBLIC = 'invoicedesk:isPublic';
export const ROLES = 'invoicedesk:roles';

/** Opens a route to callers without an access token. Every other route needs one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Limits a route (or every route of a controller) to these roles. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** The signed-in user, set by the auth guard. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<{ user?: AuthUser }>().user;
  if (!user) throw new UnauthorizedException();
  return user;
});
