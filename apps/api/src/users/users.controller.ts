import { createUserSchema, type AuthUser, type CreateUserInput } from '@invoicedesk/shared';
import { Body, ConflictException, Controller, Get, Inject, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ACCOUNT_STORE, EmailTakenError, type AccountStore } from '../auth/account-store';
import { toAuthUser } from '../auth/auth.service';
import { CurrentUser, Roles } from '../auth/decorators';
import { PASSWORD_HASHER, type PasswordHasher } from '../auth/password-hasher';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';

/** People who can sign in to the business. Managed by the owner. */
@ApiTags('users')
@ApiBearerAuth()
@Roles('owner')
@Controller('users')
export class UsersController {
  constructor(
    @Inject(ACCOUNT_STORE) private readonly store: AccountStore,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Everyone who can sign in to this business (owner only)' })
  @ApiOkResponse({ description: 'Array of `{ id, businessId, email, name, role }`' })
  @ApiForbiddenResponse({ description: 'Only the owner can see the team' })
  async list(@CurrentUser() user: AuthUser) {
    return (await this.store.listUsers(user.businessId)).map(toAuthUser);
  }

  @Post()
  @ApiOperation({ summary: 'Add an owner, accountant or viewer to this business with a first password (owner only)' })
  @ApiBody(openApiBody(createUserSchema))
  @ApiCreatedResponse({ description: 'The new user' })
  @ApiConflictResponse({ description: 'The email address already has an account' })
  @ApiForbiddenResponse({ description: 'Only the owner can add people' })
  async create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createUserSchema)) body: CreateUserInput) {
    const passwordHash = await this.passwords.hash(body.password);
    try {
      const created = await this.store.createUser(user.businessId, {
        email: body.email,
        name: body.name,
        role: body.role,
        passwordHash,
      });
      return toAuthUser(created);
    } catch (error) {
      if (error instanceof EmailTakenError) throw new ConflictException(error.message);
      throw error;
    }
  }
}
