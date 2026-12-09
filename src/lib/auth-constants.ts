/**
 * Shared authentication constants
 * Can be imported by both client and server components
 */

import type { User, UserRole } from '@/types';

/** Cookie name for storing the active actor in prototype mode */
export const PROTOTYPE_ACTOR_COOKIE = 'prototype_actor_id';

/** Demo staff data for prototype mode */
export const DEMO_STAFF: User[] = [
  { id: 'DEMO-001', name: 'Bernard Onyango', role: 'staff' },
  { id: 'DEMO-002', name: 'Collins Kiprop', role: 'staff' },
  { id: 'DEMO-003', name: 'David Ochieng', role: 'staff' },
  { id: 'DEMO-004', name: 'Dennis Mutua', role: 'staff' },
  { id: 'DEMO-005', name: 'Eliud Kosgei', role: 'staff' },
  { id: 'DEMO-006', name: 'Eric Wanyama', role: 'staff' },
  { id: 'DEMO-007', name: 'Geoffrey Otieno', role: 'staff' },
  { id: 'DEMO-008', name: 'Hillary Kibet', role: 'staff' },
  { id: 'DEMO-009', name: 'James Mwangi', role: 'admin' },
  { id: 'DEMO-010', name: 'Kevin Cheruiyot', role: 'finance_manager' },
  { id: 'DEMO-011', name: 'Shadrack Ngetich', role: 'staff' },
];

/** Auth config constants (subset that doesn't require server-only modules) */
export const AUTH_CONSTANTS = {
  SESSION_COOKIE_NAME: 'session',
  SESSION_IDLE_MINUTES: 20,
  SESSION_ABSOLUTE_HOURS: 12,
  SESSION_MAX_PER_USER: 3,
  MAX_FAILED_ATTEMPTS: 5,
  LOCKOUT_MINUTES: 15,
  ACTIVATION_CODE_LENGTH: 12,
  ACTIVATION_BULK_VALID_DAYS: 7,
  ACTIVATION_REISSUE_VALID_HOURS: 48,
  MAX_ACTIVATION_ATTEMPTS: 5,
  IP_THROTTLE_MAX_ATTEMPTS: 30,
  IP_THROTTLE_WINDOW_MINUTES: 15,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_MAX_LENGTH: 128,
  CSRF_HEADER: 'X-CSRF-Token',
} as const;