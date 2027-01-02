import { itemViews, recurringView, upcomingInvoices, type RecurringInvoice } from '@invoicedesk/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecurringStatusBadge, RecurringTable } from '../components/Recurring';
import { schedulePreview } from '../components/ScheduleFields';
import { invoiceFormValues, parseRecurringForm, recurringToFormValues } from '../lib/forms';

const row = { description: 'Website maintenance', quantity: '1', unitPrice: '2,000', gstRate: '18', discount: '' };
const schedule = { frequency: 'monthly', startDate: '2027-01-31', endDate: '', dueInDays: '10' };
const values = { customerId: 'cus_1', issueDate: '', dueDate: '', notes: '', items: [row], schedule };

const recurring: RecurringInvoice = {
  id: 'r1',
  customerId: 'cus_1',
  customerName: 'Patil Boutique',
  frequency: 'monthly',
  startDate: '2027-01-31',
  endDate: '2027-12-31',
  dueInDays: 10,
  supplyType: 'intra_state',
  paused: false,
  nextDate: '2027-02-28',
  lastDate: '2027-01-31',
  items: [{ description: 'Website maintenance', quantity: 1, unitPrice: 200_000, gstRate: 18, discount: 0 }],
};

describe('the recurring invoice form', () => {
  it('reads the schedule fields from the form', () => {
    const form = new FormData();
    form.set('customerId', 'cus_1');
    for (const [name, value] of Object.entries(schedule)) form.set(name, value);
    form.append('item.description', 'Website maintenance');
    form.append('item.quantity', '1');
    form.append('item.unitPrice', '2000');
    form.append('item.gstRate', '18');
    form.append('item.discount', '');
    expect(invoiceFormValues(form).schedule).toEqual(schedule);
    form.delete('frequency');
    expect(invoiceFormValues(form).schedule).toBeUndefined();
  });

  it('sends the schedule with amounts in paise and no end date when left empty', () => {
    expect(parseRecurringForm(values)).toEqual({
      ok: true,
      data: {
        customerId: 'cus_1',
        frequency: 'monthly',
        startDate: '2027-01-31',
        endDate: null,
        dueInDays: 10,
        items: [{ description: 'Website maintenance', quantity: 1, unitPrice: 200_000, gstRate: 18, discount: 0 }],
      },
    });
  });

  it('reports an end before the start and missing days to pay on their fields', () => {
    expect(parseRecurringForm({ ...values, schedule: { ...schedule, endDate: '2027-01-01' } })).toEqual({
      ok: false,
      errors: { endDate: 'The schedule cannot end before it starts' },
    });
    const result = parseRecurringForm({ ...values, schedule: { ...schedule, dueInDays: '' } });
    expect(result.ok ? [] : Object.keys(result.errors)).toEqual(['dueInDays']);
  });

  it('fills the edit form from a schedule', () => {
    const detail = {
      ...recurringView(recurring),
      customer: {
        id: 'cus_1',
        name: 'Patil Boutique',
        email: null,
        phone: null,
        gstin: null,
        stateCode: '27',
        address: null,
      },
      supplyType: 'intra_state' as const,
      notes: 'Thank you',
      items: itemViews(recurring.items, 'intra_state'),
      upcoming: upcomingInvoices(recurring),
      invoices: [],
    };
    expect(recurringToFormValues(detail)).toMatchObject({
      customerId: 'cus_1',
      notes: 'Thank you',
      items: [{ description: 'Website maintenance', unitPrice: '2000.00' }],
      schedule: { frequency: 'monthly', startDate: '2027-01-31', endDate: '2027-12-31', dueInDays: '10' },
    });
  });

  it('previews the first invoices of the schedule as typed, and nothing while it is incomplete', () => {
    expect(schedulePreview(schedule)).toEqual([
      { issueDate: '2027-01-31', dueDate: '2027-02-10' },
      { issueDate: '2027-02-28', dueDate: '2027-03-10' },
      { issueDate: '2027-03-31', dueDate: '2027-04-10' },
    ]);
    expect(schedulePreview({ ...schedule, endDate: '2027-02-01' })).toHaveLength(1);
    expect(schedulePreview({ ...schedule, startDate: '' })).toEqual([]);
    expect(schedulePreview({ ...schedule, endDate: '2026-01-01' })).toEqual([]);
    expect(schedulePreview({ ...schedule, dueInDays: '-1' })).toEqual([]);
  });
});

describe('the schedule list', () => {
  it('shows the customer, how often, the next date and each invoice’s total', () => {
    const html = renderToStaticMarkup(
      <RecurringTable
        schedules={[recurringView(recurring), recurringView({ ...recurring, id: 'r2', paused: true })]}
        empty="None"
      />,
    );
    expect(html).toContain('href="/recurring/r1"');
    expect(html).toContain('Every month');
    expect(html).toContain('28 Feb 2027');
    expect(html).toContain('2,360.00');
    expect(html).toContain('Paused');
    expect(renderToStaticMarkup(<RecurringTable schedules={[]} empty="None yet" />)).toContain('None yet');
    expect(renderToStaticMarkup(<RecurringStatusBadge status="finished" />)).toContain('Finished');
  });
});
