import type { PrismaClient } from '@invoicedesk/db';
import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AUTH_CONFIG, loadAuthConfig, type AuthConfig } from '../config';
import { PRISMA } from '../prisma/prisma.module';
import { ACCOUNT_STORE, PrismaAccountStore } from './account-store';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService, CLOCK } from './auth.service';
import { PASSWORD_HASHER, PasswordHasher } from './password-hasher';
import { TokenService } from './token.service';

/** Sign-up, sign-in and tokens. Its guard protects every route of the API unless marked @Public(). */
@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: AUTH_CONFIG, useFactory: () => loadAuthConfig() },
    { provide: CLOCK, useValue: () => new Date() },
    {
      provide: PASSWORD_HASHER,
      useFactory: (config: AuthConfig) => new PasswordHasher(config.bcryptRounds),
      inject: [AUTH_CONFIG],
    },
    { provide: TokenService, useFactory: (config: AuthConfig) => new TokenService(config), inject: [AUTH_CONFIG] },
    {
      provide: ACCOUNT_STORE,
      useFactory: (prisma: PrismaClient) => new PrismaAccountStore(prisma),
      inject: [PRISMA],
    },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [ACCOUNT_STORE, PASSWORD_HASHER, AuthService, CLOCK],
})
export class AuthModule {}
