import { analyticsRange, buildAnalytics, todayIn, type Analytics, type AnalyticsQuery } from '@invoicedesk/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../auth/auth.service';
import { BILL_STORE, type BillStore } from '../bills/bill-store';
import { EXPENSE_STORE, type ExpenseStore } from '../expenses/expense-store';
import { INVOICE_STORE, type InvoiceStore } from '../invoices/invoice-store';

/** Dashboard analytics for one business. The numbers come from the shared rules; this only loads the rows. */
@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(INVOICE_STORE) private readonly invoices: InvoiceStore,
    @Inject(BILL_STORE) private readonly bills: BillStore,
    @Inject(EXPENSE_STORE) private readonly expenses: ExpenseStore,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async overview(businessId: string, query: AnalyticsQuery): Promise<Analytics> {
    const today = todayIn('Asia/Kolkata', this.now());
    const { from, to } = analyticsRange(query, today);
    // All invoices: what is owed today does not depend on the period.
    const [invoices, bills, expenses] = await Promise.all([
      this.invoices.listInvoices(businessId),
      this.bills.listSavedBetween(businessId, from, to),
      this.expenses.listBetween(businessId, from, to),
    ]);
    return buildAnalytics({ from, to, today, invoices, bills, expenses });
  }
}
