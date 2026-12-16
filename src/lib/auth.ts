/**
 * Authentication module - server-side only
 * Handles login, activation, password change, sessions, throttling
 * Following steering-prompt-authentication.md
 */

import { cookies, headers } from 'next/headers';
import { PrismaClient } from '@/generated/prisma/client';
import { PROTOTYPE_ACTOR_COOKIE, DEMO_STAFF, AUTH_CONSTANTS } from './auth-constants';
import type { User, UserRole, LoginInput, ActivateInput, ChangePasswordInput, LoginResult, MeResult, AccountState } from '@/types';
import { AUTH_CONFIG } from '@/types';
import {
  normalizePayrollNumber,
  isValidActivationCodeFormat,
  hashActivationCode,
  verifyActivationCode,
  generateSessionToken,
  generateCsrfToken,
  hashIp,
  validatePassword,
  sha256Hex,
  constantTimeEqual,
  generateActivationCode,
} from './auth-utils';
import { dummyArgon2Verify, hashPassword, verifyPassword } from './password';

// Re-export for backward compatibility (auth-client.ts and auth-server.ts import from './auth')
export { PROTOTYPE_ACTOR_COOKIE, DEMO_STAFF } from './auth-constants';

// ============================================
// Types
// ============================================

/** AuthProvider interface for both prototype and production */
export interface AuthProvider {
  isPrototypeMode(): boolean;
  currentActor(): Promise<User | null>;
  getAvailableActors?(): Promise<User[]>;
  switchActor?(actorId: string): Promise<void>;
  login(payrollNumber: string, password: string): Promise<User | null>;
  logout(): Promise<void>;
}

// ============================================
// Database timeout handling
// ============================================

const DB_TIMEOUT_REASON = 'DB_TIMEOUT';

function isConnectionTimeoutError(error: unknown): boolean {
  if (!error) return false;
  const message = String(error);
  return message.includes('connection timeout') || message.includes('Connection terminated');
}

async function withDbTimeoutRetry<T>(
  operation: () => Promise<T>,
  context: string
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isConnectionTimeoutError(error)) {
      console.warn(`[${DB_TIMEOUT_REASON}] ${context}: database connection timeout, retrying once`);
      try {
        return await operation();
      } catch (retryError) {
        if (isConnectionTimeoutError(retryError)) {
          console.error(`[${DB_TIMEOUT_REASON}] ${context}: database connection timeout on retry`);
          const timeoutError = new Error('The service is busy, please try again');
          (timeoutError as Error & { reasonCode?: string }).reasonCode = DB_TIMEOUT_REASON;
          throw timeoutError;
        }
        throw retryError;
      }
    }
    throw error;
  }
}

// ============================================
// Prisma Client Singleton
// ============================================

import { PrismaNeon } from '@prisma/adapter-neon';

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

const adapter = new PrismaNeon({
  connectionString: process.env.DATABASE_URL!,
  connectionTimeoutMillis: 15_000,
});

export const prisma = globalForPrisma.prisma ?? new PrismaClient({
  adapter,
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
});

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

// ============================================
// Session Management
// ============================================

const SESSION_COOKIE_NAME = AUTH_CONFIG.SESSION_COOKIE_NAME;

interface SessionData {
  staffId: string;
  role: UserRole;
  name: string;
  csrfToken: string;
  previousLoginAt?: Date;
  resetNoticeAt?: Date;
}

async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', // Allow cookie on top-level navigations
    path: '/',
    maxAge: AUTH_CONFIG.SESSION_ABSOLUTE_HOURS * 60 * 60,
  });
}

async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

async function getSessionCookie(): Promise<string | undefined> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}

// Read session cookie from request headers (for use in server components where cookies() may not work)
export async function getSessionCookieFromHeaders(): Promise<string | undefined> {
  const headersList = await headers();
  const cookieHeader = headersList.get('cookie');
  if (!cookieHeader) return undefined;

  const cookies = cookieHeader.split(';').map(c => c.trim());
  for (const cookie of cookies) {
    const [name, value] = cookie.split('=');
    if (name === SESSION_COOKIE_NAME) {
      return value;
    }
  }
  return undefined;
}

// ============================================
// Throttling
// ============================================

async function checkIpThrottle(ip: string): Promise<{ allowed: boolean; retryAfter?: number }> {
  return withDbTimeoutRetry(async () => {
    const secret = process.env.AUTH_THROTTLE_SECRET ?? 'dev-secret-change-in-production';
    const key = `ip:${hashIp(ip, secret)}`;
    const windowStart = new Date(Date.now() - AUTH_CONFIG.IP_THROTTLE_WINDOW_MINUTES * 60 * 1000);

    const throttle = await prisma.authThrottle.findUnique({ where: { key } });

    if (!throttle || throttle.windowStart < windowStart) {
      await prisma.authThrottle.upsert({
        where: { key },
        create: { key, count: 1, windowStart: new Date() },
        update: { count: 1, windowStart: new Date() },
      });
      return { allowed: true };
    }

    if (throttle.count >= AUTH_CONFIG.IP_THROTTLE_MAX_ATTEMPTS) {
      const retryAfter = Math.ceil((throttle.windowStart.getTime() + AUTH_CONFIG.IP_THROTTLE_WINDOW_MINUTES * 60 * 1000 - Date.now()) / 1000);
      return { allowed: false, retryAfter };
    }

    await prisma.authThrottle.update({
      where: { key },
      data: { count: { increment: 1 } },
    });
    return { allowed: true };
  }, 'checkIpThrottle');
}

async function checkActivationThrottle(payrollNumber: string): Promise<{ allowed: boolean; retryAfter?: number }> {
  return withDbTimeoutRetry(async () => {
    const secret = process.env.AUTH_THROTTLE_SECRET ?? 'dev-secret-change-in-production';
    const key = `act:${hashIp(payrollNumber, secret)}`; // Using same hash function
    const windowStart = new Date(Date.now() - AUTH_CONFIG.IP_THROTTLE_WINDOW_MINUTES * 60 * 1000);

    const throttle = await prisma.authThrottle.findUnique({ where: { key } });

    if (!throttle || throttle.windowStart < windowStart) {
      await prisma.authThrottle.upsert({
        where: { key },
        create: { key, count: 1, windowStart: new Date() },
        update: { count: 1, windowStart: new Date() },
      });
      return { allowed: true };
    }

    if (throttle.count >= AUTH_CONFIG.MAX_ACTIVATION_ATTEMPTS) {
      const retryAfter = Math.ceil((throttle.windowStart.getTime() + AUTH_CONFIG.IP_THROTTLE_WINDOW_MINUTES * 60 * 1000 - Date.now()) / 1000);
      return { allowed: false, retryAfter };
    }

    await prisma.authThrottle.update({
      where: { key },
      data: { count: { increment: 1 } },
    });
    return { allowed: true };
  }, 'checkActivationThrottle');
}

// ============================================
// Account State Helpers
// ============================================

function getAccountState(credential: { passwordHash: string | null; lockedUntil: Date | null } & { staff: { isActive: boolean } }): AccountState {
  if (!credential.staff.isActive) return 'disabled';
  if (credential.lockedUntil && credential.lockedUntil > new Date()) return 'locked';
  if (!credential.passwordHash) return 'not_activated';
  return 'active';
}

function getStoredPayrollCandidates(canonical: string): string[] {
  const match = /^ASL-PF(\d{3})$/i.exec(canonical);
  if (!match) return [canonical];

  const suffix = match[1];
  return [
    `ASL-PF${suffix}`,
    `PAY-${suffix}`,
    `PFN ASL - P${suffix}`,
  ];
}

// ============================================
// Login
// ============================================

export async function login(input: LoginInput, ip: string): Promise<{ success: boolean; result?: LoginResult; error?: string; status: number }> {
  // Normalize payroll number
  const normalized = normalizePayrollNumber(input.payrollNumber);
  if (!normalized.valid) {
    // Still run dummy verification for timing
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or password not recognised', status: 401 };
  }

  // Check IP throttle
  const throttle = await checkIpThrottle(ip);
  if (!throttle.allowed) {
    return { success: false, error: 'Payroll number or password not recognised', status: 429 };
  }

  // Look up account
  const staff = await prisma.staff.findFirst({
    where: { code: { in: getStoredPayrollCandidates(normalized.canonical!) } },
    include: { credential: true },
  });

  if (!staff || !staff.credential) {
    // Dummy verification for timing
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or password not recognised', status: 401 };
  }

  const credential = staff.credential;
  const state = getAccountState({ passwordHash: credential.passwordHash, lockedUntil: credential.lockedUntil, staff: { isActive: staff.isActive } });

  // Check if account is locked
  if (state === 'locked') {
    await prisma.auditEvent.create({
      data: {
        requestId: 'auth',
        actorId: staff.id,
        actorRole: staff.role,
        action: 'LOGIN_FAILED',
        outcome: 'FAILED',
        meta: { reason: 'locked', payrollNumber: normalized.canonical },
      },
    });
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or password not recognised', status: 401 };
  }

  // Check if disabled or not activated
  if (state === 'disabled' || state === 'not_activated') {
    await dummyArgon2Verify();
    await prisma.auditEvent.create({
      data: {
        requestId: 'auth',
        actorId: staff.id,
        actorRole: staff.role,
        action: 'LOGIN_FAILED',
        outcome: 'FAILED',
        meta: { reason: state === 'disabled' ? 'disabled' : 'not_activated', payrollNumber: normalized.canonical },
      },
    });
    return { success: false, error: 'Payroll number or password not recognised', status: 401 };
  }

  // Verify password
  const passwordValid = await verifyPassword(input.password, credential.passwordHash!);

  if (!passwordValid) {
    // Increment failed attempts
    const newFailedAttempts = credential.failedAttempts + 1;
    const updates: Record<string, unknown> = { failedAttempts: newFailedAttempts };

    if (newFailedAttempts >= AUTH_CONFIG.MAX_FAILED_ATTEMPTS) {
      updates.lockedUntil = new Date(Date.now() + AUTH_CONFIG.LOCKOUT_MINUTES * 60 * 1000);

      // Write ACCOUNT_LOCKED audit event
      await prisma.auditEvent.create({
        data: {
          requestId: 'auth',
          actorId: staff.id,
          actorRole: staff.role,
          action: 'ACCOUNT_LOCKED',
          outcome: 'ALLOWED',
          meta: { payrollNumber: normalized.canonical, failedAttempts: newFailedAttempts },
        },
      });
    }

    await prisma.credential.update({
      where: { staffId: staff.id },
      data: updates,
    });

    await prisma.auditEvent.create({
      data: {
        requestId: 'auth',
        actorId: staff.id,
        actorRole: staff.role,
        action: 'LOGIN_FAILED',
        outcome: 'FAILED',
        meta: { reason: 'bad-credentials', payrollNumber: normalized.canonical },
      },
    });

    return { success: false, error: 'Payroll number or password not recognised', status: 401 };
  }

  // Success - reset failed attempts, update login times
  const previousLoginAt = credential.lastLoginAt;

  await prisma.credential.update({
    where: { staffId: staff.id },
    data: {
      failedAttempts: 0,
      lockedUntil: null,
      previousLoginAt: credential.lastLoginAt,
      lastLoginAt: new Date(),
    },
  });

  // Create session
  const { token, hash: sessionHash } = generateSessionToken();
  const { token: csrfToken, hash: csrfHash } = generateCsrfToken();

  const now = new Date();
  const idleExpiresAt = new Date(now.getTime() + AUTH_CONFIG.SESSION_IDLE_MINUTES * 60 * 1000);
  const absoluteExpiresAt = new Date(now.getTime() + AUTH_CONFIG.SESSION_ABSOLUTE_HOURS * 60 * 60 * 1000);

  // Check existing sessions count and revoke oldest if needed
  const existingSessions = await prisma.session.findMany({
    where: { staffId: staff.id, revokedAt: null },
    orderBy: { createdAt: 'asc' },
  });

  if (existingSessions.length >= AUTH_CONFIG.SESSION_MAX_PER_USER) {
    // Revoke oldest
    await prisma.session.update({
      where: { id: existingSessions[0].id },
      data: { revokedAt: new Date() },
    });
  }

  await prisma.session.create({
    data: {
      id: sessionHash,
      staffId: staff.id,
      csrfHash,
      idleExpiresAt,
      absoluteExpiresAt,
    },
  });

  // Set cookie
  await setSessionCookie(token);

  // Write LOGIN_SUCCESS audit event
  await prisma.auditEvent.create({
    data: {
      requestId: 'auth',
      actorId: staff.id,
      actorRole: staff.role,
      action: 'LOGIN_SUCCESS',
      outcome: 'ALLOWED',
      meta: { payrollNumber: normalized.canonical },
    },
  });

  return {
    success: true,
    result: {
      name: staff.name,
      role: staff.role as UserRole,
      csrfToken,
      previousLoginAt: previousLoginAt?.toISOString(),
      passwordResetNotice: credential.resetNoticeAt ? `Your password was reset by the Admin on ${credential.resetNoticeAt.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}. If this was not you, tell the Finance Manager.` : undefined,
      staffId: staff.id,
      id: staff.id,
    },
    status: 200,
  };
}

// ============================================
// Activation
// ============================================

export async function activate(input: ActivateInput, ip: string): Promise<{ success: boolean; result?: LoginResult; error?: string; status: number }> {
  // Normalize payroll number
  const normalized = normalizePayrollNumber(input.payrollNumber);
  if (!normalized.valid) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Validate code format
  if (!isValidActivationCodeFormat(input.code)) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Validate password
  const staff = await prisma.staff.findFirst({
    where: { code: { in: getStoredPayrollCandidates(normalized.canonical!) } },
  });
  if (!staff) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  const passwordValidation = validatePassword(input.newPassword, input.payrollNumber, staff.name);
  if (!passwordValidation.valid) {
    return { success: false, error: passwordValidation.error, status: 400 };
  }

  // Check IP throttle
  const throttle = await checkActivationThrottle(normalized.canonical!);
  if (!throttle.allowed) {
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 429 };
  }

  // Look up credential
  const credential = await prisma.credential.findUnique({
    where: { staffId: staff.id },
  });

  if (!credential) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Check if already activated
  if (credential.passwordHash) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Check activation lock
  if (credential.activationLockedUntil && credential.activationLockedUntil > new Date()) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Check activation code expiry
  if (credential.activationExpiresAt && credential.activationExpiresAt < new Date()) {
    await dummyArgon2Verify();
    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Verify activation code
  const codeValid = credential.activationHash && verifyActivationCode(input.code, credential.activationHash);

  if (!codeValid) {
    // Increment failed attempts
    const newFailedAttempts = credential.activationFailedAttempts + 1;
    const updates: Record<string, unknown> = { activationFailedAttempts: newFailedAttempts };

    if (newFailedAttempts >= AUTH_CONFIG.MAX_ACTIVATION_ATTEMPTS) {
      updates.activationLockedUntil = new Date(Date.now() + AUTH_CONFIG.LOCKOUT_MINUTES * 60 * 1000);
    }

    await prisma.credential.update({
      where: { staffId: staff.id },
      data: updates,
    });

    await prisma.auditEvent.create({
      data: {
        requestId: 'auth',
        actorId: staff.id,
        actorRole: staff.role,
        action: 'ACTIVATION_FAILED',
        outcome: 'FAILED',
        meta: { payrollNumber: normalized.canonical },
      },
    });

    return { success: false, error: 'Payroll number or activation code not recognised or expired', status: 401 };
  }

  // Success - hash password, clear activation fields
  const passwordHash = await hashPassword(input.newPassword);

  await prisma.credential.update({
    where: { staffId: staff.id },
    data: {
      passwordHash,
      passwordChangedAt: new Date(),
      activationHash: null,
      activationIssuedAt: null,
      activationExpiresAt: null,
      activationFailedAttempts: 0,
      activationLockedUntil: null,
      failedAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    },
  });

  // Create session
  const { token, hash: sessionHash } = generateSessionToken();
  const { token: csrfToken, hash: csrfHash } = generateCsrfToken();

  const now = new Date();
  const idleExpiresAt = new Date(now.getTime() + AUTH_CONFIG.SESSION_IDLE_MINUTES * 60 * 1000);
  const absoluteExpiresAt = new Date(now.getTime() + AUTH_CONFIG.SESSION_ABSOLUTE_HOURS * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      id: sessionHash,
      staffId: staff.id,
      csrfHash,
      idleExpiresAt,
      absoluteExpiresAt,
    },
  });

  // Set cookie
  await setSessionCookie(token);

  // Write ACCOUNT_ACTIVATED audit event
  await prisma.auditEvent.create({
    data: {
      requestId: 'auth',
      actorId: staff.id,
      actorRole: staff.role,
      action: 'ACCOUNT_ACTIVATED',
      outcome: 'ALLOWED',
      meta: { payrollNumber: normalized.canonical },
    },
  });

  return {
    success: true,
    result: {
      name: staff.name,
      role: staff.role as UserRole,
      csrfToken,
      previousLoginAt: undefined,
      passwordResetNotice: undefined,
      staffId: staff.id,
      id: staff.id,
    },
    status: 200,
  };
}

// ============================================
// Change Password
// ============================================

export async function changePassword(
  staffId: string,
  input: ChangePasswordInput,
  csrfToken: string,
  sessionHash: string
): Promise<{ success: boolean; error?: string; status: number }> {
  // Verify CSRF
  const session = await prisma.session.findUnique({ where: { id: sessionHash } });
  if (!session || session.staffId !== staffId || session.revokedAt || session.idleExpiresAt < new Date() || session.absoluteExpiresAt < new Date()) {
    return { success: false, error: 'Invalid session', status: 401 };
  }

  if (!constantTimeEqual(session.csrfHash, sha256Hex(csrfToken))) {
    return { success: false, error: 'Invalid CSRF token', status: 403 };
  }

  // Get credential
  const credential = await prisma.credential.findUnique({ where: { staffId } });
  if (!credential || !credential.passwordHash) {
    return { success: false, error: 'Not authorized', status: 401 };
  }

  // Verify current password
  const currentValid = await verifyPassword(input.currentPassword, credential.passwordHash);
  if (!currentValid) {
    return { success: false, error: 'Current password is incorrect', status: 401 };
  }

  // Get staff for validation
  const staff = await prisma.staff.findUnique({ where: { id: staffId } });
  if (!staff) {
    return { success: false, error: 'Not found', status: 404 };
  }

  // Validate new password
  const passwordValidation = validatePassword(input.newPassword, staff.code, staff.name);
  if (!passwordValidation.valid) {
    return { success: false, error: passwordValidation.error, status: 400 };
  }

  // Hash new password
  const passwordHash = await hashPassword(input.newPassword);

  // Revoke all other sessions
  await prisma.session.updateMany({
    where: { staffId, id: { not: sessionHash }, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  // Update credential and rotate this session (new CSRF)
  const { token: newCsrfToken, hash: newCsrfHash } = generateCsrfToken();

  await prisma.credential.update({
    where: { staffId },
    data: {
      passwordHash,
      passwordChangedAt: new Date(),
    },
  });

  await prisma.session.update({
    where: { id: sessionHash },
    data: { csrfHash: newCsrfHash },
  });

  // Write PASSWORD_CHANGED audit event
  await prisma.auditEvent.create({
    data: {
      requestId: 'auth',
      actorId: staffId,
      actorRole: staff.role,
      action: 'PASSWORD_CHANGED',
      outcome: 'ALLOWED',
    },
  });

  return { success: true, status: 200 };
}

// ============================================
// Logout
// ============================================

export async function logout(sessionHash: string): Promise<{ success: boolean }> {
  const session = await prisma.session.findUnique({ where: { id: sessionHash } });
  if (session) {
    await prisma.session.update({
      where: { id: sessionHash },
      data: { revokedAt: new Date() },
    });

    await prisma.auditEvent.create({
      data: {
        requestId: 'auth',
        actorId: session.staffId,
        actorRole: 'STAFF', // Prisma Role enum
        action: 'LOGOUT',
        outcome: 'ALLOWED',
      },
    });
  }

  await clearSessionCookie();
  return { success: true };
}

// ============================================
// Get Current User (me)
// ============================================

export async function getCurrentActor(): Promise<User | null> {
  const token = await getSessionCookie();
  if (!token) return null;

  const sessionHash = sha256Hex(token);
  const session = await withDbTimeoutRetry(async () => {
    return prisma.session.findUnique({
      where: { id: sessionHash },
      include: { staff: true },
    });
  }, 'getCurrentActor:findSession');
  const now = new Date();

  if (
    !session ||
    session.revokedAt ||
    session.idleExpiresAt < now ||
    session.absoluteExpiresAt < now ||
    !session.staff.isActive
  ) {
    return null;
  }

  if (session.lastSeenAt < new Date(now.getTime() - 60 * 1000)) {
    await withDbTimeoutRetry(async () => {
      await prisma.session.update({
        where: { id: sessionHash },
        data: {
          lastSeenAt: now,
          idleExpiresAt: new Date(now.getTime() + AUTH_CONFIG.SESSION_IDLE_MINUTES * 60 * 1000),
        },
      });
    }, 'getCurrentActor:updateSession');
  }

  return {
    id: session.staff.id,
    name: session.staff.name,
    role: session.staff.role.toLowerCase() as UserRole,
  };
}

export async function getCurrentUser(): Promise<MeResult | null> {
  return getCurrentUserFromHeaders();
}

// Get current user from request headers (for server components where cookies() may not work)
export async function getCurrentUserFromHeaders(): Promise<MeResult | null> {
  const token = await getSessionCookieFromHeaders();
  if (!token) return null;

  const sessionHash = sha256Hex(token);
  const session = await withDbTimeoutRetry(async () => {
    return prisma.session.findUnique({
      where: { id: sessionHash },
      include: { staff: { include: { credential: true } } },
    });
  }, 'getCurrentUserFromHeaders:findSession');

  if (
    !session ||
    session.revokedAt ||
    session.idleExpiresAt < new Date() ||
    session.absoluteExpiresAt < new Date() ||
    !session.staff.isActive
  ) {
    return null;
  }

  // Update lastSeenAt (at most once per minute)
  const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
  if (session.lastSeenAt < oneMinuteAgo) {
    const newIdleExpiresAt = new Date(Date.now() + AUTH_CONFIG.SESSION_IDLE_MINUTES * 60 * 1000);
    await withDbTimeoutRetry(async () => {
      await prisma.session.update({
        where: { id: sessionHash },
        data: { lastSeenAt: new Date(), idleExpiresAt: newIdleExpiresAt },
      });
    }, 'getCurrentUserFromHeaders:updateSession');
  }

  const { token: csrfToken } = generateCsrfToken();
  const csrfHash = sha256Hex(csrfToken);

  await withDbTimeoutRetry(async () => {
    await prisma.session.update({
      where: { id: sessionHash },
      data: { csrfHash },
    });
  }, 'getCurrentUserFromHeaders:updateCsrf');

  return {
    name: session.staff.name,
    role: session.staff.role.toLowerCase() as UserRole,
    csrfToken,
    previousLoginAt: session.staff.credential?.previousLoginAt?.toISOString(),
    passwordResetNotice: session.staff.credential?.resetNoticeAt
      ? `Your password was reset by the Admin on ${session.staff.credential.resetNoticeAt.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}. If this was not you, tell the Finance Manager.`
      : undefined,
    staffId: session.staff.id,
    id: session.staff.id,
  };
}

// ============================================
// Verify Session (for API routes)
// ============================================

export async function verifySession(): Promise<{ staff: User; sessionHash: string; csrfToken: string } | null> {
  const token = await getSessionCookie();
  if (!token) return null;

  const sessionHash = sha256Hex(token);
  const session = await withDbTimeoutRetry(async () => {
    return prisma.session.findUnique({
      where: { id: sessionHash },
      include: { staff: true },
    });
  }, 'verifySession:findSession');

  if (!session || session.revokedAt || session.idleExpiresAt < new Date() || session.absoluteExpiresAt < new Date()) {
    return null;
  }

  // Update lastSeenAt (at most once per minute)
  const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
  if (session.lastSeenAt < oneMinuteAgo) {
    const newIdleExpiresAt = new Date(Date.now() + AUTH_CONFIG.SESSION_IDLE_MINUTES * 60 * 1000);
    await withDbTimeoutRetry(async () => {
      await prisma.session.update({
        where: { id: sessionHash },
        data: { lastSeenAt: new Date(), idleExpiresAt: newIdleExpiresAt },
      });
    }, 'verifySession:updateSession');
  }

  const { token: csrfToken, hash: csrfHash } = generateCsrfToken();
  await withDbTimeoutRetry(async () => {
    await prisma.session.update({
      where: { id: sessionHash },
      data: { csrfHash },
    });
  }, 'verifySession:updateCsrf');

  return {
    staff: { id: session.staff.id, name: session.staff.name, role: session.staff.role.toLowerCase() as UserRole },
    sessionHash,
    csrfToken,
  };
}

// ============================================
// Verify CSRF Token
// ============================================

export async function verifyCsrf(sessionHash: string, csrfToken: string): Promise<boolean> {
  const session = await withDbTimeoutRetry(async () => {
    return prisma.session.findUnique({ where: { id: sessionHash } });
  }, 'verifyCsrf:findSession');
  if (!session) return false;
  return constantTimeEqual(session.csrfHash, sha256Hex(csrfToken));
}

// ============================================
// Issue Activation Code (Admin only)
// ============================================

export async function issueActivationCode(
  adminId: string,
  targetStaffId: string,
  isBulk: boolean = false
): Promise<{ success: boolean; code?: string; error?: string; expiresAt?: Date }> {
  // Get admin and target
  const [admin, target] = await Promise.all([
    prisma.staff.findUnique({ where: { id: adminId } }),
    prisma.staff.findUnique({ where: { id: targetStaffId }, include: { credential: true } }),
  ]);

  if (!admin || admin.role !== 'ADMIN') {
    return { success: false, error: 'Only Admin can issue activation codes' };
  }

  if (!target) {
    return { success: false, error: 'Staff not found' };
  }

  // Admin can only issue for STAFF role (not themselves, not FM)
  if (target.role !== 'STAFF' || target.id === adminId) {
    return { success: false, error: 'Admin can only issue codes for STAFF accounts' };
  }

  // Generate code
  const code = generateActivationCode();
  const activationHash = hashActivationCode(code);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (isBulk ? AUTH_CONFIG.ACTIVATION_BULK_VALID_DAYS : AUTH_CONFIG.ACTIVATION_REISSUE_VALID_HOURS) * (isBulk ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000));

  // Update credential
  await prisma.credential.upsert({
    where: { staffId: target.id },
    create: {
      staffId: target.id,
      activationHash,
      activationIssuedAt: now,
      activationExpiresAt: expiresAt,
      activationFailedAttempts: 0,
      activationLockedUntil: null,
    },
    update: {
      passwordHash: null,
      passwordChangedAt: null,
      activationHash,
      activationIssuedAt: now,
      activationExpiresAt: expiresAt,
      activationFailedAttempts: 0,
      activationLockedUntil: null,
      // If reissuing for active account, set reset notice
      resetNoticeAt: target.credential?.passwordHash ? now : undefined,
    },
  });

  // Revoke all sessions if reissuing for active account
  if (target.credential?.passwordHash) {
    await prisma.session.updateMany({
      where: { staffId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  // Write CREDENTIAL_ISSUED audit event
  await prisma.auditEvent.create({
    data: {
      requestId: 'auth',
      actorId: adminId,
      actorRole: 'ADMIN',
      action: 'CREDENTIAL_ISSUED',
      outcome: 'ALLOWED',
      meta: { targetStaffId: target.id, targetCode: target.code, isBulk },
    },
  });

  return { success: true, code, expiresAt };
}

// ============================================
// Get Staff with Credential Status (for Admin screen)
// ============================================

export async function getStaffWithCredentialStatus(): Promise<Array<{
  id: string;
  code: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  state: AccountState;
  activationExpiresAt?: Date;
}>> {
  const staff = await prisma.staff.findMany({
    include: { credential: true },
    orderBy: { code: 'asc' },
  });

  return staff.map(s => ({
    id: s.id,
    code: s.code,
    name: s.name,
    role: s.role.toLowerCase() as UserRole,
    isActive: s.isActive,
    state: getAccountState({ passwordHash: s.credential?.passwordHash ?? null, lockedUntil: s.credential?.lockedUntil ?? null, staff: { isActive: s.isActive } }),
    activationExpiresAt: s.credential?.activationExpiresAt ?? undefined,
  }));
}

// Re-export for API routes
export { sha256Hex } from './auth-utils';