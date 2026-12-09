import { describe, expect, it } from 'vitest';
import { parseId, parseRole } from '../../roster-tools/roster-lib';

describe('roster payroll ID normalization', () => {
  it('keeps current PAY IDs in the canonical database format', () => {
    expect(parseId('pay001')).toBe('PAY-001');
  });

  it('converts legacy payroll IDs to the canonical PAY format', () => {
    expect(parseId('PFN ASL - P001')).toBe('PAY-001');
    expect(parseId('ASL-PF001')).toBe('PAY-001');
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
