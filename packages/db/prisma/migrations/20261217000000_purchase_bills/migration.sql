-- Day 4: purchase bills uploaded as PDF. The PDF bytes live in their own table so lists stay light.

-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('needs_review', 'saved');

-- CreateTable
CREATE TABLE "PurchaseBill" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'needs_review',
    "vendorName" TEXT,
    "vendorGstin" TEXT,
    "billNumber" TEXT,
    "billDate" DATE,
    "taxable" INTEGER,
    "cgst" INTEGER,
    "sgst" INTEGER,
    "igst" INTEGER,
    "total" INTEGER,
    "notes" TEXT,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "fileSha256" CHAR(64) NOT NULL,
    "extraction" JSONB NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillDocument" (
    "billId" TEXT NOT NULL,
    "content" BYTEA NOT NULL,

    CONSTRAINT "BillDocument_pkey" PRIMARY KEY ("billId")
);

-- CreateIndex
CREATE INDEX "PurchaseBill_businessId_status_idx" ON "PurchaseBill"("businessId", "status");

-- CreateIndex
CREATE INDEX "PurchaseBill_businessId_billDate_idx" ON "PurchaseBill"("businessId", "billDate");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseBill_businessId_fileSha256_key" ON "PurchaseBill"("businessId", "fileSha256");

-- AddForeignKey
ALTER TABLE "PurchaseBill" ADD CONSTRAINT "PurchaseBill_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseBill" ADD CONSTRAINT "PurchaseBill_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillDocument" ADD CONSTRAINT "BillDocument_billId_fkey" FOREIGN KEY ("billId") REFERENCES "PurchaseBill"("id") ON DELETE CASCADE ON UPDATE CASCADE;

