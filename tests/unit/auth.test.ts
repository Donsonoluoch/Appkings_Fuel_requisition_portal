import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/auth';
import { login } from '@/lib/auth';

describe('authentication payroll lookup', () => {
  beforeEach(() => {
    vi.mocked(prisma.authThrottle.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.authThrottle.upsert).mockResolvedValue({} as never);
  });

  it('finds existing PAY-XXX accounts while using ASL-PFXXX as the canonical input', async () => {
    vi.mocked(prisma.staff.findFirst).mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000001',
      code: 'PAY-001',
      name: 'Existing Staff',
      role: 'STAFF',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      credential: null,
    } as never);

    const result = await login(
      { payrollNumber: 'ASL-PF001', password: 'not-used' },
      '127.0.0.1'
    );

    expect(result).toMatchObject({ success: false, status: 401 });
    expect(prisma.staff.findFirst).toHaveBeenCalledWith({
      where: {
        code: {
          in: ['ASL-PF001', 'PAY-001', 'PFN ASL - P001'],
        },
      },
      include: { credential: true },
    });
  });
});
