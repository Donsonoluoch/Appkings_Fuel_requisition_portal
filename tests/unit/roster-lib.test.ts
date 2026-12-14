import { describe, expect, it } from 'vitest';
import { parseId, parseRole, planRoleChanges } from '../../roster-tools/roster-lib';

describe('roster payroll ID normalization', () => {
  it('converts legacy PAY IDs to the canonical ASL-PF format', () => {
    expect(parseId('pay001')).toBe('ASL-PF001');
  });

  describe('role-only roster planning', () => {
    it('plans only changed roles for existing staff', () => {
      expect(planRoleChanges(
        [
          { code: 'ASL-PF002', role: 'ADMIN' },
          { code: 'ASL-PF004', role: 'STAFF' },
          { code: 'ASL-PF017', role: 'FINANCE_MANAGER' },
        ],
        new Map([
          ['ASL-PF002', 'STAFF'],
          ['ASL-PF004', 'ADMIN'],
          ['ASL-PF017', 'FINANCE_MANAGER'],
        ])
      )).toEqual([
        { code: 'ASL-PF002', roleFrom: 'STAFF', roleTo: 'ADMIN' },
        { code: 'ASL-PF004', roleFrom: 'ADMIN', roleTo: 'STAFF' },
      ]);
    });
  });

  it('preserves ASL-PF IDs and converts legacy PFN IDs', () => {
    expect(parseId('PFN ASL - P001')).toBe('ASL-PF001');
    expect(parseId('ASL-PF001')).toBe('ASL-PF001');
  });

  it('rejects malformed payroll IDs', () => {
    expect(parseId('PAY-01')).toBeNull();
  });

  it('defaults blank roster roles to Staff and normalizes explicit role values', () => {
    expect(parseRole('')).toBe('STAFF');
    expect(parseRole(' admin ')).toBe('ADMIN');
    expect(parseRole('finance_manager')).toBe('FINANCE_MANAGER');
    expect(parseRole('manager')).toBeNull();
  });
});
