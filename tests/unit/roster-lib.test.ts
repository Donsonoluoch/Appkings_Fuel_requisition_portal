import { describe, expect, it } from 'vitest';
import { parseId } from '../../roster-tools/roster-lib';

describe('roster payroll ID normalization', () => {
  it('keeps current PAY IDs in the canonical database format', () => {
    expect(parseId('pay001')).toBe('PAY-001');
  });

  it('converts legacy payroll IDs to the canonical PAY format', () => {
    expect(parseId('PFN ASL - P001')).toBe('PAY-001');
  });

  it('rejects malformed payroll IDs', () => {
    expect(parseId('PAY-01')).toBeNull();
  });
});
