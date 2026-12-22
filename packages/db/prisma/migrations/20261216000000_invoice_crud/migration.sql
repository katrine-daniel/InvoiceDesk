-- Day 3: customer and invoice editing.

-- Invoices are "sent" rather than "issued". Renaming the enum value keeps every existing row.
ALTER TYPE "InvoiceState" RENAME VALUE 'issued' TO 'sent';

-- Invoice numbering per business: a prefix and the next running number.
ALTER TABLE "Business" ADD COLUMN "invoicePrefix" TEXT NOT NULL DEFAULT 'INV',
ADD COLUMN "nextInvoiceNumber" INTEGER NOT NULL DEFAULT 1;

-- Customers get an address and an update time.
ALTER TABLE "Customer" ADD COLUMN "address" TEXT,
ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- A discount per item, in paise, taken off before GST.
ALTER TABLE "InvoiceItem" ADD COLUMN "discount" INTEGER NOT NULL DEFAULT 0;

-- Listing by invoice date and by customer.
CREATE INDEX "Invoice_businessId_issueDate_idx" ON "Invoice"("businessId", "issueDate");
CREATE INDEX "Invoice_customerId_idx" ON "Invoice"("customerId");
