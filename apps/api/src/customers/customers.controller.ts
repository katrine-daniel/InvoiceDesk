import {
  createCustomerSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
  type AuthUser,
  type CreateCustomerInput,
  type ListCustomersQuery,
  type UpdateCustomerInput,
} from '@invoicedesk/shared';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../auth/decorators';
import { openApiBody } from '../common/openapi';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CustomersService } from './customers.service';

/** The signed-in user's customers. Owners and accountants can change them; viewers can only read. */
@ApiTags('customers')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('customers')
export class CustomersController {
  constructor(@Inject(CustomersService) private readonly customers: CustomersService) {}

  @Get()
  @ApiOperation({ summary: 'List customers by name, with search and pagination' })
  @ApiQuery({ name: 'search', required: false, description: 'Matches name, email, phone or GSTIN' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20 })
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`; each customer has `invoiceCount`' })
  list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(listCustomersQuerySchema)) query: ListCustomersQuery,
  ) {
    return this.customers.list(user.businessId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One customer' })
  @ApiNotFoundResponse({ description: 'No such customer in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.customers.get(user.businessId, id);
  }

  @Post()
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Add a customer (owner or accountant)' })
  @ApiBody(openApiBody(createCustomerSchema))
  @ApiCreatedResponse({ description: 'The new customer' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a GSTIN from another state' })
  @ApiForbiddenResponse({ description: 'Viewers cannot add customers' })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createCustomerSchema)) body: CreateCustomerInput) {
    return this.customers.create(user.businessId, body);
  }

  @Patch(':id')
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Change a customer (owner or accountant); `null` clears an optional field' })
  @ApiBody(openApiBody(updateCustomerSchema))
  @ApiOkResponse({ description: 'The updated customer' })
  @ApiNotFoundResponse({ description: 'No such customer in this business' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCustomerSchema)) body: UpdateCustomerInput,
  ) {
    return this.customers.update(user.businessId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Delete a customer that has no invoices (owner or accountant)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiConflictResponse({ description: 'The customer has invoices' })
  @ApiNotFoundResponse({ description: 'No such customer in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.customers.delete(user.businessId, id);
  }
}
