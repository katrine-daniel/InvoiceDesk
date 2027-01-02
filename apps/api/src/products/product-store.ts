import { Prisma, productFields, toCoreProduct, type PrismaClient } from '@invoicedesk/db';
import { pageOf, type ListProductsQuery, type Page, type Product } from '@invoicedesk/shared';

/** A product's fields as stored; the code and unit are null when not given. */
export type ProductData = Omit<Product, 'id'>;

/** Returned instead of a product when the name is already used in the business. */
export const DUPLICATE_NAME = 'duplicate_name';
export type DuplicateName = typeof DUPLICATE_NAME;

/**
 * The catalogue of one business. Every method takes the business id, and a product of another business is
 * treated exactly like one that does not exist. Tests use an in-memory version.
 */
export interface ProductStore {
  /** Sorted by name; `search` matches the name or code, ignoring case. */
  list(businessId: string, query: ListProductsQuery): Promise<Page<Product>>;
  get(businessId: string, id: string): Promise<Product | null>;
  /** Whether another product of the business has this name, ignoring case. */
  nameTaken(businessId: string, name: string, exceptId?: string): Promise<boolean>;
  create(businessId: string, data: ProductData): Promise<Product | DuplicateName>;
  /** Null when there is no such product in the business. */
  update(businessId: string, id: string, patch: Partial<ProductData>): Promise<Product | null | DuplicateName>;
  delete(businessId: string, id: string): Promise<boolean>;
}

export const PRODUCT_STORE = Symbol('PRODUCT_STORE');

/** The unique index on (businessId, name) caught a name taken between the check and the write. */
function isDuplicate(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export class PrismaProductStore implements ProductStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, { search, kind, page, pageSize }: ListProductsQuery): Promise<Page<Product>> {
    const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.ProductWhereInput = {
      businessId,
      ...(kind ? { kind } : {}),
      ...(contains ? { OR: [{ name: contains }, { code: contains }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        select: productFields,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return pageOf(rows.map(toCoreProduct), total, page, pageSize);
  }

  async get(businessId: string, id: string): Promise<Product | null> {
    const row = await this.prisma.product.findFirst({ where: { id, businessId }, select: productFields });
    return row ? toCoreProduct(row) : null;
  }

  async nameTaken(businessId: string, name: string, exceptId?: string): Promise<boolean> {
    const count = await this.prisma.product.count({
      where: {
        businessId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
    });
    return count > 0;
  }

  async create(businessId: string, data: ProductData): Promise<Product | DuplicateName> {
    try {
      return toCoreProduct(await this.prisma.product.create({ data: { ...data, businessId }, select: productFields }));
    } catch (error) {
      if (isDuplicate(error)) return DUPLICATE_NAME;
      throw error;
    }
  }

  async update(businessId: string, id: string, patch: Partial<ProductData>): Promise<Product | null | DuplicateName> {
    try {
      // updateMany with the business id in the filter: a product of another business is never touched.
      const { count } = await this.prisma.product.updateMany({ where: { id, businessId }, data: patch });
      return count === 0 ? null : this.get(businessId, id);
    } catch (error) {
      if (isDuplicate(error)) return DUPLICATE_NAME;
      throw error;
    }
  }

  async delete(businessId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.product.deleteMany({ where: { id, businessId } });
    return count > 0;
  }
}
