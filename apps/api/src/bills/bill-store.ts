import { Prisma, type PrismaClient } from '@invoicedesk/db';
import {
  pageOf,
  type BillDetail,
  type BillExtraction,
  type BillRecord,
  type BillStatus,
  type ExtractedBillFields,
  type ISODate,
  type Page,
  type SaveBillInput,
} from '@invoicedesk/shared';

/** An uploaded and read PDF, ready to be stored as a bill that needs review. */
export interface NewBill {
  fileName: string;
  fileSize: number;
  pageCount: number;
  fileSha256: string;
  extraction: BillExtraction;
  uploadedById: string;
  content: Uint8Array;
}

export interface BillListOptions {
  status?: BillStatus;
  search?: string;
  page: number;
  pageSize: number;
}

/** Who a bill is from and its number: used to stop the same bill being saved twice. */
export interface BillIdentity {
  vendorName: string;
  vendorGstin?: string | null;
  billNumber: string;
}

/** The same PDF was already uploaded by this business. */
export class DuplicateBillFileError extends Error {
  constructor(readonly billId: string | null) {
    super('This PDF has already been uploaded');
  }
}

/**
 * Purchase bills of one business. Every method takes the business id; a bill of another business is
 * treated exactly like one that does not exist. Tests use an in-memory version.
 */
export interface BillStore {
  /** Newest first; `search` matches vendor, GSTIN, bill number or file name, ignoring case. */
  list(businessId: string, options: BillListOptions): Promise<Page<BillRecord>>;
  get(businessId: string, id: string): Promise<BillDetail | null>;
  /** The id of the bill holding a PDF with this SHA-256, if any. */
  findByFileHash(businessId: string, sha256: string): Promise<string | null>;
  /** Stores the bill and its PDF together. Throws DuplicateBillFileError when the file is already there. */
  create(businessId: string, bill: NewBill): Promise<BillDetail>;
  /** Another saved bill with the same vendor and number, if any. */
  findSavedDuplicate(businessId: string, identity: BillIdentity, exceptId: string): Promise<string | null>;
  /** Writes the checked details and marks the bill saved. Null when there is no such bill. */
  save(businessId: string, id: string, data: SaveBillInput): Promise<BillDetail | null>;
  document(businessId: string, id: string): Promise<{ fileName: string; content: Uint8Array } | null>;
  delete(businessId: string, id: string): Promise<boolean>;
  /** Saved bills dated from `from` to `to` (inclusive), for reports. */
  listSavedBetween(businessId: string, from: ISODate, to: ISODate): Promise<BillRecord[]>;
}

export const BILL_STORE = Symbol('BILL_STORE');

const billFields = {
  id: true,
  status: true,
  vendorName: true,
  vendorGstin: true,
  billNumber: true,
  billDate: true,
  taxable: true,
  cgst: true,
  sgst: true,
  igst: true,
  total: true,
  notes: true,
  fileName: true,
  fileSize: true,
  pageCount: true,
  createdAt: true,
} satisfies Prisma.PurchaseBillSelect;

type BillRow = Prisma.PurchaseBillGetPayload<{ select: typeof billFields }>;

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const dbDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`) : null);

function toRecord({ createdAt, billDate, ...row }: BillRow): BillRecord {
  return { ...row, billDate: isoDate(billDate), uploadedAt: createdAt.toISOString() };
}

export class PrismaBillStore implements BillStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(businessId: string, { status, search, page, pageSize }: BillListOptions): Promise<Page<BillRecord>> {
    const contains = search ? { contains: search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.PurchaseBillWhereInput = {
      businessId,
      ...(status ? { status } : {}),
      ...(contains
        ? {
            OR: [{ vendorName: contains }, { vendorGstin: contains }, { billNumber: contains }, { fileName: contains }],
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.purchaseBill.findMany({
        where,
        select: billFields,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.purchaseBill.count({ where }),
    ]);
    return pageOf(rows.map(toRecord), total, page, pageSize);
  }

  async get(businessId: string, id: string): Promise<BillDetail | null> {
    const row = await this.prisma.purchaseBill.findFirst({
      where: { id, businessId },
      select: { ...billFields, extraction: true },
    });
    if (!row) return null;
    const { extraction, ...rest } = row;
    return { ...toRecord(rest), extraction: extraction as unknown as BillExtraction };
  }

  async findByFileHash(businessId: string, sha256: string): Promise<string | null> {
    const row = await this.prisma.purchaseBill.findUnique({
      where: { businessId_fileSha256: { businessId, fileSha256: sha256 } },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async create(businessId: string, bill: NewBill): Promise<BillDetail> {
    const fields: ExtractedBillFields = bill.extraction.fields;
    try {
      const created = await this.prisma.purchaseBill.create({
        data: {
          businessId,
          ...fields,
          billDate: dbDate(fields.billDate),
          fileName: bill.fileName,
          fileSize: bill.fileSize,
          pageCount: bill.pageCount,
          fileSha256: bill.fileSha256,
          extraction: bill.extraction as unknown as Prisma.InputJsonValue,
          uploadedById: bill.uploadedById,
          // The bill and its PDF are written in one statement, so neither exists without the other.
          document: { create: { content: Buffer.from(bill.content) } },
        },
        select: { id: true },
      });
      return (await this.get(businessId, created.id))!;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DuplicateBillFileError(await this.findByFileHash(businessId, bill.fileSha256));
      }
      throw error;
    }
  }

  async findSavedDuplicate(businessId: string, identity: BillIdentity, exceptId: string): Promise<string | null> {
    const row = await this.prisma.purchaseBill.findFirst({
      where: {
        businessId,
        status: 'saved',
        id: { not: exceptId },
        billNumber: identity.billNumber,
        ...(identity.vendorGstin
          ? { vendorGstin: identity.vendorGstin }
          : { vendorName: { equals: identity.vendorName, mode: 'insensitive' } }),
      },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  async save(businessId: string, id: string, data: SaveBillInput): Promise<BillDetail | null> {
    const { count } = await this.prisma.purchaseBill.updateMany({
      where: { id, businessId },
      data: {
        ...data,
        vendorGstin: data.vendorGstin ?? null,
        notes: data.notes ?? null,
        billDate: dbDate(data.billDate),
        status: 'saved',
      },
    });
    return count === 0 ? null : this.get(businessId, id);
  }

  async document(businessId: string, id: string) {
    const row = await this.prisma.purchaseBill.findFirst({
      where: { id, businessId },
      select: { fileName: true, document: { select: { content: true } } },
    });
    return row?.document ? { fileName: row.fileName, content: new Uint8Array(row.document.content) } : null;
  }

  async delete(businessId: string, id: string): Promise<boolean> {
    // The PDF goes with it (ON DELETE CASCADE).
    const { count } = await this.prisma.purchaseBill.deleteMany({ where: { id, businessId } });
    return count > 0;
  }

  async listSavedBetween(businessId: string, from: ISODate, to: ISODate): Promise<BillRecord[]> {
    const rows = await this.prisma.purchaseBill.findMany({
      where: { businessId, status: 'saved', billDate: { gte: dbDate(from)!, lte: dbDate(to)! } },
      select: billFields,
      orderBy: [{ billDate: 'asc' }, { billNumber: 'asc' }],
    });
    return rows.map(toRecord);
  }
}
