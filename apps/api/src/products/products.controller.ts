import {
  createProductSchema,
  listProductsQuerySchema,
  PRODUCT_KINDS,
  updateProductSchema,
  type AuthUser,
  type CreateProductInput,
  type ListProductsQuery,
  type UpdateProductInput,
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
import { ProductsService } from './products.service';

/** The business's product and service catalogue. Owners and accountants can change it; viewers can only read. */
@ApiTags('products')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
@Controller('products')
export class ProductsController {
  constructor(@Inject(ProductsService) private readonly products: ProductsService) {}

  @Get()
  @ApiOperation({ summary: 'List products and services by name, with search, kind and pagination' })
  @ApiQuery({ name: 'search', required: false, description: 'Matches the name or the HSN/SAC code' })
  @ApiQuery({ name: 'kind', required: false, enum: PRODUCT_KINDS })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'pageSize', required: false, example: 20, description: 'Up to 200' })
  @ApiOkResponse({ description: '`{ data, page, pageSize, total, totalPages }`. Prices are in paise, before GST.' })
  list(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(listProductsQuerySchema)) query: ListProductsQuery) {
    return this.products.list(user.businessId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One product or service' })
  @ApiNotFoundResponse({ description: 'No such product in this business' })
  get(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.products.get(user.businessId, id);
  }

  @Post()
  @Roles('owner', 'accountant')
  @ApiOperation({
    summary: 'Add a product or service (owner or accountant)',
    description: 'Goods take a 4, 6 or 8 digit HSN code, services a 6 digit SAC starting with 99. Price in paise.',
  })
  @ApiBody(openApiBody(createProductSchema))
  @ApiCreatedResponse({ description: 'The new product' })
  @ApiBadRequestResponse({ description: 'Invalid fields, or a code that does not fit the kind' })
  @ApiConflictResponse({ description: 'A product with this name exists' })
  @ApiForbiddenResponse({ description: 'Viewers cannot change the catalogue' })
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput) {
    return this.products.create(user.businessId, body);
  }

  @Patch(':id')
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Change a product (owner or accountant); `null` clears the code or unit' })
  @ApiBody(openApiBody(updateProductSchema))
  @ApiOkResponse({ description: 'The updated product; invoices already written keep their items' })
  @ApiConflictResponse({ description: 'A product with this name exists' })
  @ApiNotFoundResponse({ description: 'No such product in this business' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
  ) {
    return this.products.update(user.businessId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('owner', 'accountant')
  @ApiOperation({ summary: 'Delete a product (owner or accountant); invoices keep their items' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'No such product in this business' })
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    await this.products.delete(user.businessId, id);
  }
}
