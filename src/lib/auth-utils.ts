/**
 * Shared authentication utilities
 * Payroll number normalization, activation code generation, hashing
 * Following steering-prompt-authentication.md Section 2, 4
 */

import { createHash, randomBytes } from 'node:crypto';

// ============================================
// Payroll Number Normalization
// ============================================

/**
 * Normalizes a payroll number to canonical form.
 * Accepts three formats (case-insensitive):
 *   1. "PFN ASL - P001" (legacy format)
 *   2. "PAY-001" (current format from CSV/Excel)
 *   3. "ASL-PF001" (HR roster format)
 * Returns { valid: true, canonical: string } or { valid: false }
 * Canonical form is the format stored in the database (PAY-XXX).
 */
export function normalizePayrollNumber(input: string): { valid: boolean; canonical?: string } {
  const trimmed = input.trim();

  // Format 1: PAY-XXX (current format from CSV)
  const payMatch = trimmed.match(/^PAY-?(\d{3})$/i);
  if (payMatch) {
    const num = payMatch[1].padStart(3, '0');
    return { valid: true, canonical: `PAY-${num}` };
  }

  // Format 2: ASL-PFXXX (HR roster format)
  const aslMatch = trimmed.match(/^ASL\s*-\s*PF(\d{3})$/i);
  if (aslMatch) {
    return { valid: true, canonical: `PAY-${aslMatch[1]}` };
  }

  // Format 3: PFN ASL - PXXX (legacy format)
  const legacyMatch = trimmed.match(/^PFN\s*ASL\s*-?\s*P(\d{3})$/i);
  if (legacyMatch) {
    const num = legacyMatch[1].padStart(3, '0');
    return { valid: true, canonical: `PAY-${num}` };
  }

  return { valid: false };
}

/**
 * Checks if a string is a valid payroll number format (without normalizing)
 */
export function isValidPayrollFormat(input: string): boolean {
  return normalizePayrollNumber(input).valid;
}

// ============================================
// Activation Code Generation
// ============================================

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // No I, L, O, U

/**
 * Generates a 12-character activation code in Crockford base32 format: K7QM-2XDF-9HPB
 * ~60 bits of randomness
 */
export function generateActivationCode(): string {
  const bytes = randomBytes(8); // 64 bits, we'll use 60
  let code = '';
  for (let i = 0; i < 12; i++) {
    const byteIndex = Math.floor(i * 5 / 8);
    const bitOffset = (i * 5) % 8;
    let value = (bytes[byteIndex] >> bitOffset) & 0x1F;
    if (bitOffset > 3 && byteIndex + 1 < bytes.length) {
      value |= (bytes[byteIndex + 1] & ((1 << (bitOffset - 3)) - 1)) << (8 - bitOffset);
    }
    code += CROCKFORD_ALPHABET[value & 0x1F];
  }
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

/**
 * Validates activation code format
 */
export function isValidActivationCodeFormat(code: string): boolean {
  return /^[0-9A-HJKMNPQRSTVWXYZ]{4}-[0-9A-HJKMNPQRSTVWXYZ]{4}-[0-9A-HJKMNPQRSTVWXYZ]{4}$/.test(code);
}

// ============================================
// Hashing Utilities
// ============================================

/**
 * SHA-256 hash as hex string
 */
export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Constant-time string comparison
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Hash an activation code for storage (SHA-256)
 */
export function hashActivationCode(code: string): string {
  return sha256Hex(code);
}

/**
 * Verify an activation code against its hash (constant time)
 */
export function verifyActivationCode(code: string, hash: string): boolean {
  return constantTimeEqual(hashActivationCode(code), hash);
}

// ============================================
// Session Token Generation
// ============================================

/**
 * Generates a secure session token (256 bits = 32 bytes)
 * Returns the token and its SHA-256 hash for storage
 */
export function generateSessionToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  const hash = sha256Hex(token);
  return { token, hash };
}

/**
 * Generates a CSRF token (256 bits)
 */
export function generateCsrfToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  const hash = sha256Hex(token);
  return { token, hash };
}

// ============================================
// IP Hashing for Throttling
// ============================================

/**
 * Creates a keyed hash of an IP address for AuthThrottle storage
 * Uses a secret from environment to prevent rainbow tables
 */
export function hashIp(ip: string, secret: string): string {
  return createHash('sha256').update(`${secret}:${ip}`).digest('hex').slice(0, 32);
}

// ============================================
// Common Password List (local, small)
// ============================================

export const COMMON_PASSWORDS = new Set([
  'password', 'password123', '12345678', 'qwerty123', 'admin123',
  'welcome123', 'letmein123', 'monkey123', 'dragon123', 'sunshine123',
  'iloveyou123', 'football123', 'baseball123', 'superman123', 'batman123',
]);

/**
 * Checks if a password is in the common password list
 */
export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}

/**
 * Validates password against rules:
 * - Min 8 chars, max 128
 * - Not equal to payroll number (canonical or input)
 * - Not equal to person's name
 * - Not in common password list
 */
export function validatePassword(password: string, payrollNumber: string, name: string): { valid: boolean; error?: string } {
  if (password.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters' };
  }
  if (password.length > 128) {
    return { valid: false, error: 'Password must not exceed 128 characters' };
  }

  const normalizedPayroll = normalizePayrollNumber(payrollNumber);
  if (normalizedPayroll.valid && password === normalizedPayroll.canonical) {
    return { valid: false, error: 'Password cannot be your payroll number' };
  }
  if (password === payrollNumber.trim()) {
    return { valid: false, error: 'Password cannot be your payroll number' };
  }
  if (password.toLowerCase() === name.toLowerCase()) {
    return { valid: false, error: 'Password cannot be your name' };
  }
  if (isCommonPassword(password)) {
    return { valid: false, error: 'Password is too common' };
  }

  return { valid: true };
}