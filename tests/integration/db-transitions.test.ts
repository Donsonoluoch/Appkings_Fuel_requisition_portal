import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { PrismaClient } from '@/generated/prisma/client';
import { PrismaNeon } from '@prisma/adapter-neon';

/**
 * Integration tests against Neon `e2e` branch
 * These test database triggers, grants, and role enforcement at the DB layer
 */

// Only run if E2E database is configured
const runIntegrationTests = process.env.DATABASE_URL && process.env.E2E_ALLOWED_HOST;

(runIntegrationTests ? describe : describe.skip)('Database layer enforcement', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    const adapter = new PrismaNeon({ connectionString: process.env.DATABASE_URL! });
    prisma = new PrismaClient({ adapter });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    // Clean up test data - only runs on e2e branch
    await prisma.auditEvent.deleteMany();
    await prisma.fuelRequest.deleteMany();
    await prisma.staff.deleteMany({ where: { code: { startsWith: 'TEST-' } } });
  });

  it('E2E-04: DB trigger rejects wrong-role transition even without app check', async () => {
    // Create test staff
    const staff = await prisma.staff.create({
      data: { code: 'TEST-STAFF', name: 'Test Staff', role: 'STAFF' },
    });
    const admin = await prisma.staff.create({
      data: { code: 'TEST-ADMIN', name: 'Test Admin', role: 'ADMIN' },
    });

    // Create a request as STAFF
    const request = await prisma.fuelRequest.create({
      data: {
        reference: 'FR-TEST-001',
        staffId: staff.id,
        from: 'Nairobi',
        to: 'Naivasha',
        distanceKm: 90,
        litresRequested: 50,
        status: 'Requested',
        version: 1,
        submittedAt: new Date(),
      },
    });

    // Try to advance as STAFF (should fail at DB trigger level)
    // This simulates bypassing the application can() check
    await expect(
      prisma.$executeRaw`
        SET LOCAL app.actor_id = ${staff.id};
        SET LOCAL app.actor_role = 'STAFF';
        UPDATE "FuelRequest"
        SET status = 'PROCESSED', version = 2, "processedAt" = now(), "processedById" = ${staff.id}
        WHERE id = ${request.id}
      `
    ).rejects.toThrow();

    // Verify request is still REQUESTED
    const unchanged = await prisma.fuelRequest.findUnique({ where: { id: request.id } });
    expect(unchanged?.status).toBe('REQUESTED');
  });

  it('E2E-04: DB trigger allows ADMIN to process with ref and amount', async () => {
    const staff = await prisma.staff.create({
      data: { code: 'TEST-STAFF2', name: 'Test Staff 2', role: 'STAFF' },
    });
    const admin = await prisma.staff.create({
      data: { code: 'TEST-ADMIN2', name: 'Test Admin 2', role: 'ADMIN' },
    });

    const request = await prisma.fuelRequest.create({
      data: {
        reference: 'FR-TEST-002',
        staffId: staff.id,
        from: 'Nairobi',
        to: 'Naivasha',
        distanceKm: 90,
        litresRequested: 50,
        status: 'Requested',
        version: 1,
        submittedAt: new Date(),
      },
    });

    // ADMIN processes with processingRef and litresReleased
    await prisma.$executeRaw`
      SET LOCAL app.actor_id = ${admin.id};
      SET LOCAL app.actor_role = 'ADMIN';
      UPDATE "FuelRequest"
      SET status = 'PROCESSED', version = 2, "processedAt" = now(),
          "processedById" = ${admin.id},
          "processingRef" = 'VOUCHER-123',
          "litresReleased" = 48
      WHERE id = ${request.id}
    `;

    const processed = await prisma.fuelRequest.findUnique({ where: { id: request.id } });
    expect(processed?.status).toBe('PROCESSED');
    expect(processed?.processingRef).toBe('VOUCHER-123');
    expect(processed?.litresReleased).toBe(48);
  });
});