import { hasRole, type AuthUser, type UserRole } from '@invoicedesk/shared';
import {
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ACCOUNT_STORE, type AccountStore } from './account-store';
import { toAuthUser } from './auth.service';
import { IS_PUBLIC, ROLES } from './decorators';
import { TokenService } from './token.service';

interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthUser;
}

/**
 * Applied to every route. Requires `Authorization: Bearer <access token>` unless the route is @Public(),
 * loads the user (so a deleted user or changed role takes effect at once), and checks @Roles().
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(ACCOUNT_STORE) private readonly store: AccountStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const claims = this.tokens.verifyAccessToken(bearerToken(request.headers.authorization) ?? '');
    if (!claims) throw new UnauthorizedException('Sign in to continue');
    const user = await this.store.findUserById(claims.sub);
    if (!user || user.businessId !== claims.bid) throw new UnauthorizedException('Sign in to continue');
    request.user = toAuthUser(user);

    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES, targets);
    if (roles && !hasRole(user.role, roles)) throw new ForbiddenException('Your role does not allow this');
    return true;
  }
}

function bearerToken(header: string | string[] | undefined): string | undefined {
  if (typeof header !== 'string') return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}
