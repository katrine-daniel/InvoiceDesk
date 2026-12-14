-- Rename InvoiceLine to InvoiceItem. Renaming (not drop + create) keeps existing rows.
ALTER TABLE "InvoiceLine" RENAME TO "InvoiceItem";
ALTER TABLE "InvoiceItem" RENAME CONSTRAINT "InvoiceLine_pkey" TO "InvoiceItem_pkey";
ALTER TABLE "InvoiceItem" RENAME CONSTRAINT "InvoiceLine_invoiceId_fkey" TO "InvoiceItem_invoiceId_fkey";
ALTER INDEX "InvoiceLine_invoiceId_position_key" RENAME TO "InvoiceItem_invoiceId_position_key";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('owner', 'accountant', 'viewer');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'owner',
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_businessId_idx" ON "User"("businessId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
