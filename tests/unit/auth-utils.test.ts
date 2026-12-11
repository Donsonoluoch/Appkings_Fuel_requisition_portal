import { describe, it, expect } from 'vitest';
import {
  normalizePayrollNumber,
  isValidPayrollFormat,
  generateActivationCode,
  isValidActivationCodeFormat,
  sha256Hex,
  constantTimeEqual,
  hashActivationCode,
  verifyActivationCode,
  generateSessionToken,
  generateCsrfToken,
  hashIp,
  isCommonPassword,
  validatePassword,
} from '@/lib/auth-utils';

describe('auth-utils', () => {
  describe('normalizePayrollNumber', () => {
    it('normalizes lowercase with dashes', () => {
      const result = normalizePayrollNumber('pfn asl-p001');
      expect(result.valid).toBe(true);
      expect(result.canonical).toBe('ASL-PF001');
    });

    it('normalizes uppercase with spaces', () => {
      const result = normalizePayrollNumber('PFN ASL - P001');
      expect(result.valid).toBe(true);
      expect(result.canonical).toBe('ASL-PF001');
    });

    it('normalizes without dashes', () => {
      const result = normalizePayrollNumber('PFN ASL P001');
      expect(result.valid).toBe(true);
      expect(result.canonical).toBe('ASL-PF001');
    });

    it('normalizes mixed case and spacing', () => {
      const result = normalizePayrollNumber('  pFn  AsL  p123  ');
      expect(result.valid).toBe(true);
      expect(result.canonical).toBe('ASL-PF123');
    });

    it('normalizes the ASL-PF HR roster format', () => {
      expect(normalizePayrollNumber('ASL-PF001')).toEqual({ valid: true, canonical: 'ASL-PF001' });
    });

    it('accepts legacy PAY format without returning it as canonical', () => {
      expect(normalizePayrollNumber('PAY-001')).toEqual({ valid: true, canonical: 'ASL-PF001' });
    });

    it('rejects invalid format', () => {
      expect(normalizePayrollNumber('PFN-ASL-P001').valid).toBe(false);
      expect(normalizePayrollNumber('P001').valid).toBe(false);
      expect(normalizePayrollNumber('').valid).toBe(false);
      expect(normalizePayrollNumber('PFN ASL - X001').valid).toBe(false);
    });
  });

  describe('generateActivationCode', () => {
    it('generates valid format', () => {
      const code = generateActivationCode();
      expect(isValidActivationCodeFormat(code)).toBe(true);
    });

    it('generates different codes each time', () => {
      const codes = new Set();
      for (let i = 0; i < 100; i++) {
        codes.add(generateActivationCode());
      }
      expect(codes.size).toBe(100);
    });
  });

  describe('hashing', () => {
    it('sha256Hex produces consistent output', () => {
      expect(sha256Hex('test')).toBe('9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08');
    });

    it('constantTimeEqual works correctly', () => {
      expect(constantTimeEqual('abc', 'abc')).toBe(true);
      expect(constantTimeEqual('abc', 'abd')).toBe(false);
      expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    });

    it('hashActivationCode and verifyActivationCode work together', () => {
      const code = 'K7QM-2XDF-9HPB';
      const hash = hashActivationCode(code);
      expect(verifyActivationCode(code, hash)).toBe(true);
      expect(verifyActivationCode('K7QM-2XDF-9HPC', hash)).toBe(false);
    });
  });

  describe('generateSessionToken', () => {
    it('generates token and hash', () => {
      const { token, hash } = generateSessionToken();
      expect(token).toBeTruthy();
      expect(hash).toBeTruthy();
      expect(hash).toBe(sha256Hex(token));
    });

    it('generates different tokens', () => {
      const tokens = new Set();
      for (let i = 0; i < 100; i++) {
        tokens.add(generateSessionToken().token);
      }
      expect(tokens.size).toBe(100);
    });
  });

  describe('generateCsrfToken', () => {
    it('generates token and hash', () => {
      const { token, hash } = generateCsrfToken();
      expect(token).toBeTruthy();
      expect(hash).toBeTruthy();
      expect(hash).toBe(sha256Hex(token));
    });
  });

  describe('hashIp', () => {
    it('produces consistent hash for same IP and secret', () => {
      expect(hashIp('192.168.1.1', 'secret')).toBe(hashIp('192.168.1.1', 'secret'));
      expect(hashIp('192.168.1.1', 'secret')).not.toBe(hashIp('192.168.1.2', 'secret'));
    });
  });

  describe('password validation', () => {
    it('rejects too short', () => {
      expect(validatePassword('short', 'PFN ASL - P001', 'John').valid).toBe(false);
    });

    it('rejects too long', () => {
      expect(validatePassword('a'.repeat(129), 'PFN ASL - P001', 'John').valid).toBe(false);
    });

    it('rejects payroll number as password (canonical form)', () => {
      // Only canonical form is rejected
      expect(validatePassword('PFN ASL - P001', 'PFN ASL - P001', 'John').valid).toBe(false);
      // Non-canonical forms are allowed (though unlikely to be used)
      expect(validatePassword('pfn asl-p001', 'PFN ASL - P001', 'John').valid).toBe(true);
    });

    it('rejects name as password', () => {
      expect(validatePassword('John', 'PFN ASL - P001', 'John').valid).toBe(false);
      expect(validatePassword('john', 'PFN ASL - P001', 'John').valid).toBe(false);
    });

    it('rejects common passwords', () => {
      expect(validatePassword('password123', 'PFN ASL - P001', 'John').valid).toBe(false);
      expect(validatePassword('12345678', 'PFN ASL - P001', 'John').valid).toBe(false);
    });

    it('accepts valid passwords', () => {
      expect(validatePassword('MySecurePass123', 'PFN ASL - P001', 'John').valid).toBe(true);
      expect(validatePassword('CorrectHorseBatteryStaple', 'PFN ASL - P001', 'John').valid).toBe(true);
    });
  });
});