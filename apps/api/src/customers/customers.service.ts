import type {
  CreateCustomerInput,
  CustomerListItem,
  CustomerRecord,
  ListCustomersQuery,
  Page,
  UpdateCustomerInput,
} from '@invoicedesk/shared';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CUSTOMER_STORE, type CustomerStore } from './customer-store';

const NOT_FOUND = 'Customer not found';

/** Customer rules on top of the store: not-found handling, GSTIN/state consistency, delete protection. */
@Injectable()
export class CustomersService {
  constructor(@Inject(CUSTOMER_STORE) private readonly store: CustomerStore) {}

  list(businessId: string, query: ListCustomersQuery): Promise<Page<CustomerListItem>> {
    return this.store.list(businessId, query);
  }

  async get(businessId: string, id: string): Promise<CustomerRecord> {
    const customer = await this.store.get(businessId, id);
    if (!customer) throw new NotFoundException(NOT_FOUND);
    return customer;
  }

  create(businessId: string, input: CreateCustomerInput): Promise<CustomerRecord> {
    return this.store.create(businessId, {
      name: input.name,
      email: input.email ?? null,
      phone: input.phone ?? null,
      gstin: input.gstin ?? null,
      stateCode: input.stateCode,
      address: input.address ?? null,
    });
  }

  async update(businessId: string, id: string, patch: UpdateCustomerInput): Promise<CustomerRecord> {
    const current = await this.get(businessId, id);
    // A GSTIN starts with its state code: check the customer after the change, not only the fields sent.
    const gstin = patch.gstin === undefined ? current.gstin : patch.gstin;
    const stateCode = patch.stateCode ?? current.stateCode;
    if (gstin && !gstin.startsWith(stateCode)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Some fields are not valid',
        errors: { gstin: 'The GSTIN must start with the state code' },
      });
    }
    const updated = await this.store.update(businessId, id, patch);
    if (!updated) throw new NotFoundException(NOT_FOUND);
    return updated;
  }

  async delete(businessId: string, id: string): Promise<void> {
    const result = await this.store.delete(businessId, id);
    if (result === 'not_found') throw new NotFoundException(NOT_FOUND);
    if (result === 'has_invoices') {
      throw new ConflictException('This customer has invoices, so it cannot be deleted');
    }
  }
}
