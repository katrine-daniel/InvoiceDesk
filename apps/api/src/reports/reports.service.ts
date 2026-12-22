import { buildGstReport, reportRange, todayIn, type GstReport, type GstReportQuery } from '@invoicedesk/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../auth/auth.service';
import { BILL_STORE, type BillStore } from '../bills/bill-store';
import { INVOICE_STORE, type InvoiceStore } from '../invoices/invoice-store';

/** GST reports for one business. The numbers come from the shared rules; this only loads the rows. */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(INVOICE_STORE) private readonly invoices: InvoiceStore,
    @Inject(BILL_STORE) private readonly bills: BillStore,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async gst(businessId: string, query: GstReportQuery): Promise<GstReport> {
    const { from, to } = reportRange(query);
    const [invoices, bills] = await Promise.all([
      this.invoices.listInvoices(businessId, { from, to }),
      this.bills.listSavedBetween(businessId, from, to),
    ]);
    return buildGstReport({
      from,
      to,
      today: todayIn('Asia/Kolkata', this.now()),
      invoices,
      bills,
      status: query.status,
    });
  }
}
