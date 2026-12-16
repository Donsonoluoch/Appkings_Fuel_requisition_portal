import { describe, expect, it, vi } from 'vitest';
import { can } from '@/lib/policy';
import type { User } from '@/types';

const admin: User = { id: '00000000-0000-4000-8000-000000000001', name: 'Admin', role: 'admin' };
const finance: User = { id: '00000000-0000-4000-8000-000000000002', name: 'Finance Manager', role: 'finance_manager' };
const staff: User = { id: '00000000-0000-4000-8000-000000000003', name: 'Staff One', role: 'staff' };

describe('settings permissions (T5)', () => {
  it('Admin can view but NOT manage fuel settings', () => {
    expect(can(admin, 'view_fuel_settings', 'settings').allowed).toBe(true);
    expect(can(admin, 'manage_fuel_settings', 'settings').allowed).toBe(false);
    expect(can(admin, 'manage_fuel_settings', 'settings').reason).toBe('Only Finance Manager can change fuel settings');
  });

  it('Finance Manager can view and manage fuel settings', () => {
    expect(can(finance, 'view_fuel_settings', 'settings').allowed).toBe(true);
    expect(can(finance, 'manage_fuel_settings', 'settings').allowed).toBe(true);
  });

  it('Staff cannot view or manage fuel settings', () => {
    expect(can(staff, 'view_fuel_settings', 'settings').allowed).toBe(false);
    expect(can(staff, 'manage_fuel_settings', 'settings').allowed).toBe(false);
    expect(can(staff, 'view_fuel_settings', 'settings').reason).toBe('Staff cannot access fuel settings');
    expect(can(staff, 'manage_fuel_settings', 'settings').reason).toBe('Staff cannot access fuel settings');
  });
});
