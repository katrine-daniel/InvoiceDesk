import { Prisma, type PrismaClient } from '@invoicedesk/db';
import { pageOf, type CustomerListItem, type CustomerRecord, type Page } from '@invoicedesk/shared';

/** A customer's fields as stored; optional ones are null when not given. */
export type CustomerData = Omit<CustomerRecord, 'id'>;
export type CustomerPatch = Partial<CustomerData>;

export interface CustomerListOptions {
  search?: string;
  page: number;
  pageSize: number;
}

export type DeleteCustomerResult = 'deleted' | 'not_found' | 'has_invoices';

/**
 * Customers of one business. Every method takes the business id, and a customer of another business is
 * treated exactly like one that does not exist. Tests use an in-memory version.
 */
export interface CustomerStore {
  /** Sorted by name; `search` matches name, email, phone or GSTIN, ignoring case. */
  list(businessId: string, options: CustomerListOptions): Promise<Page<CustomerListItem>>;
  get(businessId: string, id: string): Promise<CustomerRecord | null>;
  create(businessId: string, data: CustomerData): Promise<CustomerRecord>;
  /** Null when there is no such customer in the business. */
  update(businessId: string, id: string, patch: CustomerPatch): Promise<CustomerRecord | null>;
  /** A customer with invoices is kept: the invoices must keep saying who they were for. */
  delete(businessId: string, id: string): Promise<DeleteCustomerResult>;
}

export const CUSTOMER_STORE = Symbol('CUSTOMER_STORE');

export const customerFields = {
  id: true,
  name: true,
  email: true,
  phone: true,
  gstin: true,
  stateCode: true,
  address: true,
} satisfies Prisma.CustomerSelect;

export class PrismaCustomerStore implements CustomerStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, { search, page, pageSize }: CustomerListOptions): Promise<Page<CustomerListItem>> {
    const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.CustomerWhereInput = {
      businessId,
      ...(contains ? { OR: [{ name: contains }, { email: contains }, { phone: contains }, { gstin: contains }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        select: { ...customerFields, _count: { select: { invoices: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);
    const data = rows.map(({ _count, ...customer }) => ({ ...customer, invoiceCount: _count.invoices }));
    return pageOf(data, total, page, pageSize);
  }

  get(businessId: string, id: string): Promise<CustomerRecord | null> {
    return this.prisma.customer.findFirst({ where: { id, businessId }, select: customerFields });
  }

  create(businessId: string, data: CustomerData): Promise<CustomerRecord> {
    return this.prisma.customer.create({ data: { ...data, businessId }, select: customerFields });
  }

  async update(businessId: string, id: string, patch: CustomerPatch): Promise<CustomerRecord | null> {
    // updateMany with the business id in the filter: a customer of another business is never touched.
    const { count } = await this.prisma.customer.updateMany({ where: { id, businessId }, data: patch });
    return count === 0 ? null : this.get(businessId, id);
  }

  async delete(businessId: string, id: string): Promise<DeleteCustomerResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findFirst({
          where: { id, businessId },
          select: { _count: { select: { invoices: true } } },
        });
        if (!customer) return 'not_found';
        if (customer._count.invoices > 0) return 'has_invoices';
        await tx.customer.delete({ where: { id } });
        return 'deleted';
      });
    } catch (error) {
      // An invoice added between the check and the delete: the foreign key (ON DELETE RESTRICT) stops it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') return 'has_invoices';
      throw error;
    }
  }
}
