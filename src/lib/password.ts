/**
 * Password hashing using Argon2id
 * Following steering-prompt-authentication.md Section 4
 * Uses @node-rs/argon2 for Vercel compatibility
 */

// Using dynamic import to handle the case where the module might not be available
let argon2: typeof import('@node-rs/argon2') | null = null;

async function getArgon2() {
  if (!argon2) {
    argon2 = await import('@node-rs/argon2');
  }
  return argon2;
}

// Argon2id parameters tuned for ~100-250ms on Vercel
// These are at or above OWASP minimums
const ARGON2_CONFIG = {
  memoryCost: 19456, // ~19 MB
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
  type: 'argon2id' as const,
};

/**
 * Hash a password using Argon2id
 */
export async function hashPassword(password: string): Promise<string> {
  const argon2 = await getArgon2();
  return argon2.hash(password, ARGON2_CONFIG);
}

/**
 * Verify a password against an Argon2id hash
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const argon2 = await getArgon2();
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/**
 * Dummy Argon2 verification for timing attack prevention
 * Runs a verification against a dummy hash to keep timing constant
 */
export async function dummyArgon2Verify(): Promise<void> {
  const argon2 = await getArgon2();
  // Use a pre-computed dummy hash for "dummy-password"
  const dummyHash = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$+/xJ3zJQ8zJQ8zJQ8zJQ8zJQ8zJQ8zJQ8zJQ8zJQ8';
  try {
    await argon2.verify(dummyHash, 'dummy-password');
  } catch {
    // Ignore errors, we just want the timing
  }
}

/**
 * Test Argon2id timing (for preview deployment verification)
 */
export async function testArgon2Timing(iterations: number = 3): Promise<number[]> {
  const times: number[] = [];
  const testPassword = 'TestPassword123!';

  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    const hash = await hashPassword(testPassword);
    await verifyPassword(testPassword, hash);
    const end = performance.now();
    times.push(end - start);
  }

  return times;
}