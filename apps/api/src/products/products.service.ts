import {
  productCodeProblem,
  type CreateProductInput,
  type GstRate,
  type ListProductsQuery,
  type Page,
  type Product,
  type UpdateProductInput,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DUPLICATE_NAME, PRODUCT_STORE, type ProductStore } from './product-store';

const NOT_FOUND = 'Product not found';

function fieldError(field: string, message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    message: 'Some fields are not valid',
    errors: { [field]: message },
  });
}

const duplicate = (name: string) => new ConflictException(`A product named “${name}” already exists`);

/** Catalogue rules on top of the store: unique names (ignoring case) and codes that fit the kind after a change. */
@Injectable()
export class ProductsService {
  constructor(@Inject(PRODUCT_STORE) private readonly store: ProductStore) {}

  list(businessId: string, query: ListProductsQuery): Promise<Page<Product>> {
    return this.store.list(businessId, query);
  }

  async get(businessId: string, id: string): Promise<Product> {
    const product = await this.store.get(businessId, id);
    if (!product) throw new NotFoundException(NOT_FOUND);
    return product;
  }

  async create(businessId: string, input: CreateProductInput): Promise<Product> {
    if (await this.store.nameTaken(businessId, input.name)) throw duplicate(input.name);
    const created = await this.store.create(businessId, {
      name: input.name,
      kind: input.kind,
      code: input.code ?? null,
      unit: input.unit ?? null,
      unitPrice: input.unitPrice,
      gstRate: input.gstRate as GstRate,
    });
    if (created === DUPLICATE_NAME) throw duplicate(input.name);
    return created;
  }

  async update(businessId: string, id: string, patch: UpdateProductInput): Promise<Product> {
    const current = await this.get(businessId, id);
    // The code has to fit the kind the product has after the change, not only the fields sent.
    const kind = patch.kind ?? current.kind;
    const code = patch.code === undefined ? current.code : patch.code;
    const problem = code ? productCodeProblem(kind, code) : null;
    if (problem) throw fieldError('code', problem);
    if (patch.name !== undefined && (await this.store.nameTaken(businessId, patch.name, id)))
      throw duplicate(patch.name);

    const { gstRate, ...rest } = patch;
    const updated = await this.store.update(businessId, id, {
      ...rest,
      ...(gstRate !== undefined ? { gstRate: gstRate as GstRate } : {}),
    });
    if (updated === DUPLICATE_NAME) throw duplicate(patch.name ?? current.name);
    if (!updated) throw new NotFoundException(NOT_FOUND);
    return updated;
  }

  async delete(businessId: string, id: string): Promise<void> {
    if (!(await this.store.delete(businessId, id))) throw new NotFoundException(NOT_FOUND);
  }
}
