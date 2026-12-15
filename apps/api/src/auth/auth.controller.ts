import {
  loginSchema,
  refreshTokenSchema,
  registerSchema,
  type AuthUser,
  type LoginInput,
  type RefreshTokenInput,
  type RegisterInput,
} from '@invoicedesk/shared';
import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';
import { CurrentUser, Public } from './decorators';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Create a business and its owner account, and sign in' })
  @ApiBody(openApiBody(registerSchema))
  @ApiCreatedResponse({ description: '`{ user, business, tokens }`' })
  @ApiBadRequestResponse({ description: 'Invalid fields, listed in `errors`' })
  @ApiConflictResponse({ description: 'The email address already has an account' })
  register(@Body(new ZodValidationPipe(registerSchema)) body: RegisterInput) {
    return this.auth.register(body);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiBody(openApiBody(loginSchema))
  @ApiOkResponse({ description: '`{ user, business, tokens }`' })
  @ApiUnauthorizedResponse({ description: 'Email or password is incorrect' })
  login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput) {
    return this.auth.login(body);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Exchange a refresh token for a new access and refresh token (each refresh token works once)',
  })
  @ApiBody(openApiBody(refreshTokenSchema))
  @ApiOkResponse({ description: 'New tokens' })
  @ApiUnauthorizedResponse({ description: 'Unknown, expired or already used refresh token' })
  refresh(@Body(new ZodValidationPipe(refreshTokenSchema)) body: RefreshTokenInput) {
    return this.auth.refresh(body.refreshToken);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out: revoke a refresh token' })
  @ApiBody(openApiBody(refreshTokenSchema))
  @ApiNoContentResponse({ description: 'Signed out (also when the token was unknown or already used)' })
  async logout(@Body(new ZodValidationPipe(refreshTokenSchema)) body: RefreshTokenInput): Promise<void> {
    await this.auth.logout(body.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'The signed-in user and their business' })
  @ApiOkResponse({ description: '`{ user, business }`' })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }
}
