import { updateBusinessSchema, type AuthUser, type UpdateBusinessInput } from '@invoicedesk/shared';
import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Patch } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';

/** The signed-in user's own business. There is no business id in the URL: it always comes from the token. */
@ApiTags('business')
@ApiBearerAuth()
@Controller('business')
export class BusinessController {
  constructor(@Inject(ACCOUNT_STORE) private readonly store: AccountStore) {}

  @Get()
  @ApiOperation({ summary: 'The business profile: name, GSTIN and state code' })
  @ApiOkResponse({ description: '`{ id, name, gstin, stateCode }`' })
  async get(@CurrentUser() user: AuthUser) {
    const business = await this.store.getBusiness(user.businessId);
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }

  @Patch()
  @Roles('owner')
  @ApiOperation({ summary: 'Change the business profile (owner only)' })
  @ApiBody(openApiBody(updateBusinessSchema))
  @ApiOkResponse({ description: 'The updated profile' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a GSTIN from another state' })
  @ApiForbiddenResponse({ description: 'Only the owner can change the profile' })
  async update(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateBusinessSchema)) body: UpdateBusinessInput,
  ) {
    const current = await this.get(user);
    // A GSTIN starts with its state code; check the result of the change, not only the fields sent.
    const gstin = body.gstin === undefined ? current.gstin : body.gstin;
    const stateCode = body.stateCode ?? current.stateCode;
    if (gstin && !gstin.startsWith(stateCode)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Some fields are not valid',
        errors: { gstin: 'The GSTIN must start with the state code' },
      });
    }
    return this.store.updateBusiness(user.businessId, body);
  }
}
