import {
  buildCustomerStatement,
  statementRange,
  todayIn,
  type CustomerStatement,
  type StatementQuery,
} from '@invoicedesk/shared';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ACCOUNT_STORE, type AccountStore } from '../auth/account-store';
import { CLOCK, type Clock } from '../auth/auth.service';
import { CUSTOMER_STORE, type CustomerStore } from '../customers/customer-store';
import { INVOICE_STORE, type InvoiceStore } from '../invoices/invoice-store';

export interface StatementWithBusiness extends CustomerStatement {
  business: { name: string; gstin: string | null };
  customerDetails: { gstin: string | null; address: string | null };
}

/** Customer statements for one business. The ledger comes from the shared rules; this only loads the rows. */
@Injectable()
export class StatementService {
  constructor(
    @Inject(CUSTOMER_STORE) private readonly customers: CustomerStore,
    @Inject(INVOICE_STORE) private readonly invoices: InvoiceStore,
    @Inject(ACCOUNT_STORE) private readonly accounts: AccountStore,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async statement(businessId: string, customerId: string, query: StatementQuery): Promise<StatementWithBusiness> {
    const [customer, business] = await Promise.all([
      this.customers.get(businessId, customerId),
      this.accounts.getBusiness(businessId),
    ]);
    if (!customer || !business) throw new NotFoundException('Customer not found');
    const { from, to } = statementRange(query, todayIn('Asia/Kolkata', this.now()));
    // Every invoice of the customer, of any date: the ones before `from` make up the opening balance.
    const invoices = (await this.invoices.listInvoices(businessId, { customerId })).filter(
      (invoice) => invoice.customerId === customerId,
    );
    return {
      ...buildCustomerStatement({ from, to, customer: { id: customer.id, name: customer.name }, invoices }),
      business: { name: business.name, gstin: business.gstin },
      customerDetails: { gstin: customer.gstin, address: customer.address },
    };
  }
}
