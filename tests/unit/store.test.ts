import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    fuelRequest: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },
    auditEvent: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  },
}));

vi.mock('@/generated/prisma/client', () => {
  class Decimal {
    constructor(public value: string | number) {}
    toString() { return String(this.value); }
    toNumber() { return Number(this.value); }
    private num(other: Decimal | string | number): number {
      return Number(other instanceof Decimal ? other.value : other);
    }
    plus(other: Decimal | string | number) { return new Decimal(this.num(this) + this.num(other)); }
    minus(other: Decimal | string | number) { return new Decimal(this.num(this) - this.num(other)); }
    times(other: Decimal | string | number) { return new Decimal(this.num(this) * this.num(other)); }
    mul(other: Decimal | string | number) { return new Decimal(this.num(this) * this.num(other)); }
    div(other: Decimal | string | number) { return new Decimal(this.num(this) / this.num(other)); }
    abs() { return new Decimal(Math.abs(this.num(this))); }
    lt(other: Decimal | string | number) { return this.num(this) < this.num(other); }
    lte(other: Decimal | string | number) { return this.num(this) <= this.num(other); }
    gt(other: Decimal | string | number) { return this.num(this) > this.num(other); }
    gte(other: Decimal | string | number) { return this.num(this) >= this.num(other); }
    equals(other: Decimal | string | number) { return this.num(this) === this.num(other); }
    toDecimalPlaces() { return this; }
    static ROUND_HALF_UP = 'half_up';
    static Decimal = Decimal;
  }
  return {
    Prisma: { Decimal, TransactionIsolationLevel: { Serializable: 'serializable' } },
  };
});

vi.mock('@/lib/auth', () => ({
  prisma: prismaMock,
  issueActivationCode: vi.fn(),
}));

import { store } from '@/lib/store';
import type { User } from '@/types';

const staff: User = { id: '00000000-0000-4000-8000-000000000001', name: 'Staff One', role: 'staff' };
const admin: User = { id: '00000000-0000-4000-8000-000000000002', name: 'Admin One', role: 'admin' };
const finance: User = { id: '00000000-0000-4000-8000-000000000004', name: 'Finance One', role: 'finance_manager' };

function requestRecord(overrides: Partial<{
  id: string;
  staffId: string;
  status: string;
  version: number;
  processedAt: Date | null;
  processedById: string | null;
  processingRef: string | null;
  litresReleased: number | null;
  closedKind: string | null;
  closedAt: Date | null;
  closedById: string | null;
  closeNote: string | null;
  raisedByFinance: boolean;
  selfProcessed: boolean;
}> = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000003',
    reference: 'FR-20261209-ABC12345',
    staffId: staff.id,
    staff: { name: staff.name },
    from: 'Nairobi',
    to: 'Naivasha',
    distanceKm: 90,
    litresRequested: 50,
    status: 'Requested',
    version: 1,
    submittedAt: new Date('2026-12-09T08:00:00.000Z'),
    processedAt: null,
    storedAt: null,
    processedById: null,
    processedBy: null,
    processingRef: null,
    litresReleased: null,
    releaseVariance: false,
    selfProcessed: false,
    storedById: null,
    storedBy: null,
    selfStored: false,
    selfReviewAck: false,
    closedKind: null,
    closedAt: null,
    closedById: null,
    closedBy: null,
    closeNote: null,
    outlierFlag: false,
    raisedByFinance: false,
    ...overrides,
  };
}

describe('Database-backed Store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.fuelRequest.findMany.mockResolvedValue([]);
    prismaMock.fuelRequest.count.mockResolvedValue(0);
  });

  it('loads a paginated request list from the database', async () => {
    prismaMock.fuelRequest.findMany.mockResolvedValue([requestRecord()]);
    prismaMock.fuelRequest.count.mockResolvedValue(11);

    const result = await store.listRequests(admin, { page: 2, pageSize: 5 });

    expect(prismaMock.fuelRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: { not: 'Stored' } },
      skip: 5,
      take: 5,
      orderBy: { submittedAt: 'desc' },
    }));
    expect(result.total).toBe(11);
    expect(result.items[0]).toMatchObject({
      staffId: staff.id,
      staffName: staff.name,
      distanceKm: 90,
      litresRequested: 50,
      status: 'Requested',
    });
  });

  it('restricts staff request lists to their own database rows', async () => {
    await store.listRequests(staff, { page: 1, pageSize: 10 });

    expect(prismaMock.fuelRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { staffId: staff.id },
    }));
    expect(prismaMock.fuelRequest.count).toHaveBeenCalledWith({ where: { staffId: staff.id } });
  });

  it('limits Finance Manager request lists to processed/stored requests and their own requested requests', async () => {
    await store.listRequests(finance, { page: 1, pageSize: 10 });

    expect(prismaMock.fuelRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        OR: [
          { status: { in: ['Processed', 'Stored'] } },
          { staffId: finance.id, status: 'Requested' },
        ],
      },
    }));
  });

  it('returns and audits Admin weekly request counts, without granting them to Finance Manager', async () => {
    prismaMock.fuelRequest.count
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2);
    prismaMock.auditEvent.findFirst.mockResolvedValue(null);
    prismaMock.auditEvent.create.mockResolvedValue({});

    const result = await store.getAdminWeeklyCounts(admin, new Date('2026-12-09T08:00:00.000Z'));

    expect(result).toMatchObject({ requested: 3, processed: 2 });
    expect(prismaMock.fuelRequest.count).toHaveBeenNthCalledWith(1, {
      where: expect.objectContaining({ status: 'Requested', closedKind: null }),
    });
    expect(prismaMock.fuelRequest.count).toHaveBeenNthCalledWith(2, {
      where: expect.objectContaining({ status: 'Processed', closedKind: null }),
    });
    expect(prismaMock.auditEvent.create).toHaveBeenCalledOnce();
    await expect(store.getAdminWeeklyCounts(finance, new Date())).rejects.toThrow('Only Admin');
  });

  it('does not expose another person’s Requested request by ID to Finance Manager', async () => {
    prismaMock.fuelRequest.findUnique.mockResolvedValueOnce(requestRecord());

    await expect(store.getRequest(finance, '00000000-0000-4000-8000-000000000003')).resolves.toBeNull();
  });

  it('persists processing updates only when the expected version still matches', async () => {
    const initial = requestRecord();
    const updated = requestRecord({
      status: 'Processed',
      version: 2,
      processedAt: new Date('2026-12-09T09:00:00.000Z'),
      processedById: admin.id,
      processingRef: 'REF-001',
      litresReleased: 48,
    });
    prismaMock.fuelRequest.findUnique
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(updated)
      .mockResolvedValueOnce({ id: initial.id, staffId: staff.id });
    prismaMock.fuelRequest.findFirst.mockResolvedValue(null);
    prismaMock.fuelRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.auditEvent.findFirst.mockResolvedValue(null);
    prismaMock.auditEvent.create.mockResolvedValue({});

    const result = await store.markProcessed(admin, {
      requestId: initial.id,
      expectedStatus: 'Requested',
      expectedVersion: 1,
      processingRef: 'REF-001',
      litresReleased: 48,
    });

    expect(prismaMock.fuelRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: initial.id, status: 'Requested', version: 1, closedKind: null },
      data: expect.objectContaining({
        status: 'Processed',
        processingRef: 'REF-001',
        litresReleased: expect.any(Object), // Prisma.Decimal
        releaseNote: null,
        releaseVariance: false,
        selfProcessed: false,
      }),
    }));
    expect(result.request?.status).toBe('Processed');
    expect(prismaMock.auditEvent.create).toHaveBeenCalledOnce();
  });

  it('records when Admin processes a Finance Manager requisition', async () => {
    const financeRequest = requestRecord({
      staffId: finance.id,
      raisedByFinance: true,
    });
    const updated = requestRecord({
      staffId: finance.id,
      raisedByFinance: true,
      status: 'Processed',
      version: 2,
      processedAt: new Date('2026-12-09T09:00:00.000Z'),
      processedById: admin.id,
      processingRef: 'FM-REF-001',
      litresReleased: 48,
      selfProcessed: true,
    });
    prismaMock.fuelRequest.findUnique
      .mockResolvedValueOnce(financeRequest)
      .mockResolvedValueOnce(updated)
      .mockResolvedValueOnce({ id: financeRequest.id, staffId: finance.id });
    prismaMock.fuelRequest.findFirst.mockResolvedValue(null);
    prismaMock.fuelRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.auditEvent.findFirst.mockResolvedValue(null);
    prismaMock.auditEvent.create.mockResolvedValue({});

    await store.markProcessed(admin, {
      requestId: financeRequest.id,
      expectedStatus: 'Requested',
      expectedVersion: 1,
      processingRef: 'FM-REF-001',
      litresReleased: 48,
    });

    expect(prismaMock.auditEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        meta: {
          raisedByFinance: true,
          selfProcessed: true,
          releaseNeedsReview: false,
          releaseNote: undefined,
        },
      }),
    }));
  });

  it('does not allow Admin to release more fuel than requested on their own request', async () => {
    const ownRequest = { ...requestRecord(), staffId: admin.id, staff: { name: admin.name } };
    prismaMock.fuelRequest.findUnique.mockResolvedValueOnce(ownRequest);

    const result = await store.markProcessed(admin, {
      requestId: ownRequest.id,
      expectedStatus: 'Requested',
      expectedVersion: 1,
      processingRef: 'ADMIN-SELF-001',
      litresReleased: 51,
    });

    expect(result.error).toContain('cannot exceed');
    expect(prismaMock.fuelRequest.updateMany).not.toHaveBeenCalled();
  });

  it('allows an optional decline note while preserving Requested as the status', async () => {
    const initial = requestRecord();
    const declined = requestRecord({
      version: 2,
      closedKind: 'DECLINED',
      closedAt: new Date('2026-12-09T09:00:00.000Z'),
      closedById: admin.id,
      closeNote: null,
    });
    prismaMock.fuelRequest.findUnique
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(declined)
      .mockResolvedValueOnce({ id: initial.id, staffId: staff.id });
    prismaMock.fuelRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.auditEvent.findFirst.mockResolvedValue(null);
    prismaMock.auditEvent.create.mockResolvedValue({});

    const result = await store.declineRequest(admin, {
      requestId: initial.id,
      expectedStatus: 'Requested',
      expectedVersion: 1,
    });

    expect(prismaMock.fuelRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: initial.id, status: 'Requested', version: 1, closedKind: null },
      data: expect.objectContaining({ closedKind: 'DECLINED', closeNote: null }),
    }));
    expect(result.request?.status).toBe('Requested');
    expect(result.request?.closedKind).toBe('DECLINED');
  });

  it('requires Finance Manager acknowledgement for any self-processed request', async () => {
    const adminRequest = {
      ...requestRecord({ status: 'Processed' }),
      staffId: admin.id,
      staff: { name: admin.name },
      selfProcessed: true,
    };
    prismaMock.fuelRequest.findUnique.mockResolvedValueOnce(adminRequest);

    const result = await store.markStored(finance, {
      requestId: adminRequest.id,
      expectedStatus: 'Processed',
      expectedVersion: 1,
      selfReviewAck: false,
    });

    expect(result.error).toContain('acknowledgement');
    expect(prismaMock.fuelRequest.updateMany).not.toHaveBeenCalled();
  });
});
