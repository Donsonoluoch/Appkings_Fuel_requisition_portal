import { describe, expect, it } from 'vitest';
import { can } from '@/lib/policy';
import type { FuelRequest, User } from '@/types';

const admin: User = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Admin',
  role: 'admin',
};
const finance: User = {
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Finance Manager',
  role: 'finance_manager',
};

const request = {
  id: '00000000-0000-4000-8000-000000000003',
  staffId: finance.id,
  raisedByFinance: true,
  status: 'Requested',
} as FuelRequest;

describe('requisition permissions', () => {
  it('allows Admin and Finance Manager to submit requisitions', () => {
    expect(can(admin, 'submit_request').allowed).toBe(true);
    expect(can(finance, 'submit_request').allowed).toBe(true);
  });

  it('allows Admin to process their own and Finance Manager requisitions', () => {
    expect(can(admin, 'mark_processed', 'request', { ...request, staffId: admin.id }).allowed).toBe(true);
    expect(can(admin, 'mark_processed', 'request', request).allowed).toBe(true);
  });
});
