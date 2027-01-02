import {
  createCustomerSchema,
  createInvoiceSchema,
  createQuotationSchema,
  createRecurringSchema,
  fieldErrors,
  rupeesToPaise,
  type CreateCustomerInput,
  type CreateInvoiceInput,
  type CreateQuotationInput,
  type CreateRecurringInput,
  type CustomerRecord,
  type InvoiceDetail,
  type QuotationDetail,
  type RecurringInvoiceDetail,
} from '@invoicedesk/shared';

/**
 * Turning invoice and customer forms into API requests and back. People type rupees ("1,250.50"); the API
 * takes paise. No React here, so the rules can be tested on their own.
 */

/** What an editable invoice row holds while it is being typed: plain text, exactly as entered. */
export interface ItemRow {
  description: string;
  quantity: string;
  unitPrice: string;
  gstRate: string;
  discount: string;
}

export const EMPTY_ITEM: ItemRow = { description: '', quantity: '1', unitPrice: '', gstRate: '18', discount: '' };

/** The schedule part of the recurring invoice form, as typed. */
export interface ScheduleValues {
  frequency: string;
  startDate: string;
  endDate: string;
  dueInDays: string;
}

export interface InvoiceFormValues {
  customerId: string;
  issueDate: string;
  dueDate: string;
  notes: string;
  items: ItemRow[];
  /** Only on the recurring invoice form, which has a schedule instead of the two dates. */
  schedule?: ScheduleValues;
}

export type Parsed<T> = { ok: true; data: T } | { ok: false; errors: Record<string, string> };

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};
const texts = (form: FormData, name: string) => form.getAll(name).map((v) => (typeof v === 'string' ? v : ''));

/** Reads the invoice form: one value per row for each `item.*` field, in order. */
export function invoiceFormValues(form: FormData): InvoiceFormValues {
  const descriptions = texts(form, 'item.description');
  const quantities = texts(form, 'item.quantity');
  const prices = texts(form, 'item.unitPrice');
  const rates = texts(form, 'item.gstRate');
  const discounts = texts(form, 'item.discount');
  const items = descriptions.map((description, i) => ({
    description,
    quantity: quantities[i] ?? '',
    unitPrice: prices[i] ?? '',
    gstRate: rates[i] ?? '',
    discount: discounts[i] ?? '',
  }));
  return {
    customerId: text(form, 'customerId'),
    issueDate: text(form, 'issueDate'),
    dueDate: text(form, 'dueDate'),
    notes: text(form, 'notes'),
    // Rows left completely empty are ignored rather than reported.
    items: items.filter((row) => row.description.trim() || row.unitPrice.trim() || row.discount.trim()),
    ...(form.has('frequency')
      ? {
          schedule: {
            frequency: text(form, 'frequency'),
            startDate: text(form, 'startDate'),
            endDate: text(form, 'endDate'),
            dueInDays: text(form, 'dueInDays'),
          },
        }
      : {}),
  };
}

/** Rupees as typed to paise; NaN for anything that is not an amount (the schema then reports it). */
function paiseOrNaN(value: string, emptyAs: number | undefined): number {
  if (value.trim() === '') return emptyAs ?? Number.NaN;
  try {
    return rupeesToPaise(value);
  } catch {
    return Number.NaN;
  }
}

function numberOrNaN(value: string): number {
  const cleaned = value.replace(/,/g, '').trim();
  return cleaned === '' ? Number.NaN : Number(cleaned);
}

/** Typed item rows as the API's items: amounts in paise, and NaN where a number was not typed. */
function itemInputs(rows: ItemRow[]) {
  return rows.map((row) => ({
    description: row.description,
    quantity: numberOrNaN(row.quantity),
    unitPrice: paiseOrNaN(row.unitPrice, undefined),
    gstRate: numberOrNaN(row.gstRate),
    discount: paiseOrNaN(row.discount, 0),
  }));
}

/** Converts typed values into the API's request, checked with the same schema the API uses. */
export function parseInvoiceForm(values: InvoiceFormValues): Parsed<CreateInvoiceInput> {
  const candidate = {
    customerId: values.customerId,
    issueDate: values.issueDate,
    dueDate: values.dueDate,
    notes: values.notes,
    items: itemInputs(values.items),
  };
  const parsed = createInvoiceSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  return { ok: true, data: parsed.data };
}

/**
 * The quotation form is the invoice form with `dueDate` meaning "valid until": the request names it
 * `validUntil`, and errors about it come back under the form's field name.
 */
export function parseQuotationForm(values: InvoiceFormValues): Parsed<CreateQuotationInput> {
  const candidate = {
    customerId: values.customerId,
    issueDate: values.issueDate,
    validUntil: values.dueDate,
    notes: values.notes,
    items: itemInputs(values.items),
  };
  const parsed = createQuotationSchema.safeParse(candidate);
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error);
    if (errors.validUntil) {
      errors.dueDate = errors.validUntil;
      delete errors.validUntil;
    }
    return { ok: false, errors };
  }
  return { ok: true, data: parsed.data };
}

/** The recurring invoice form: the schedule fields and the items, checked with the API's schema. */
export function parseRecurringForm(values: InvoiceFormValues): Parsed<CreateRecurringInput> {
  const schedule = values.schedule ?? { frequency: '', startDate: '', endDate: '', dueInDays: '' };
  const candidate = {
    customerId: values.customerId,
    frequency: schedule.frequency,
    startDate: schedule.startDate,
    endDate: schedule.endDate,
    dueInDays: numberOrNaN(schedule.dueInDays),
    notes: values.notes,
    items: itemInputs(values.items),
  };
  const parsed = createRecurringSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  return { ok: true, data: parsed.data };
}

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** An existing schedule as form values, for its edit page. */
export function recurringToFormValues(recurring: RecurringInvoiceDetail): InvoiceFormValues {
  return {
    ...invoiceToFormValues({ ...recurring, issueDate: '', dueDate: '' }),
    schedule: {
      frequency: recurring.frequency,
      startDate: recurring.startDate,
      endDate: recurring.endDate ?? '',
      dueInDays: String(recurring.dueInDays),
    },
  };
}

/** An existing quotation as form values, for its edit page. */
export function quotationToFormValues(quotation: QuotationDetail): InvoiceFormValues {
  return invoiceToFormValues({ ...quotation, dueDate: quotation.validUntil });
}

/** An existing invoice as form values, for the edit page. */
export function invoiceToFormValues(
  invoice: Pick<InvoiceDetail, 'customer' | 'issueDate' | 'dueDate' | 'notes' | 'items'>,
): InvoiceFormValues {
  return {
    customerId: invoice.customer.id,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    notes: invoice.notes ?? '',
    items: invoice.items.map((item) => ({
      description: item.description,
      quantity: String(item.quantity),
      unitPrice: rupees(item.unitPrice),
      gstRate: String(item.gstRate),
      discount: item.discount ? rupees(item.discount) : '',
    })),
  };
}

export const CUSTOMER_FIELDS = ['name', 'email', 'phone', 'gstin', 'stateCode', 'address'] as const;
export type CustomerFormValues = Record<(typeof CUSTOMER_FIELDS)[number], string>;

export function customerFormValues(form: FormData): CustomerFormValues {
  return Object.fromEntries(CUSTOMER_FIELDS.map((name) => [name, text(form, name)])) as CustomerFormValues;
}

/**
 * Checks a customer form. For a new customer empty fields are left out; for an edit they become `null`, so
 * clearing a field in the form clears it in the API too.
 */
export function parseCustomerForm(
  values: CustomerFormValues,
  mode: 'create' | 'update',
): Parsed<CreateCustomerInput | Record<string, string | null>> {
  const parsed = createCustomerSchema.safeParse(values);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  if (mode === 'create') return { ok: true, data: parsed.data };
  const patch: Record<string, string | null> = {};
  for (const name of CUSTOMER_FIELDS) patch[name] = parsed.data[name] ?? null;
  return { ok: true, data: patch };
}

export function customerToFormValues(customer: CustomerRecord): CustomerFormValues {
  return {
    name: customer.name,
    email: customer.email ?? '',
    phone: customer.phone ?? '',
    gstin: customer.gstin ?? '',
    stateCode: customer.stateCode,
    address: customer.address ?? '',
  };
}
