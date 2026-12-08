/**
 * AuthProvider interface and types
 * Following spec Section 7 - swapping providers changes no screen
 */

import type { User, UserRole } from '@/types';

// ============================================
// AuthProvider Interface
// ============================================

export interface AuthProvider {
  /** Get the current authenticated actor */
  currentActor(): Promise<User | null>;

  /** Get all available actors (for prototype switcher) */
  getAvailableActors?(): Promise<User[]>;

  /** Switch to a different actor (prototype only) */
  switchActor?(actorId: string): Promise<void>;

  /** Login with credentials (production) */
  login?(id: string, secret: string): Promise<User | null>;

  /** Logout */
  logout?(): Promise<void>;

  /** Check if running in prototype mode */
  isPrototypeMode(): boolean;
}

// ============================================
// Constants
// ============================================

export const PROTOTYPE_ACTOR_COOKIE = 'prototype_actor_id';

export const DEMO_STAFF: User[] = [
  { id: 'DEMO-001', name: 'Bernard Onyango', role: 'staff' },
  { id: 'DEMO-002', name: 'Collins Kiprop', role: 'staff' },
  { id: 'DEMO-003', name: 'David Ochieng', role: 'staff' },
  { id: 'DEMO-004', name: 'Dennis Mutua', role: 'staff' },
  { id: 'DEMO-005', name: 'Eliud Kosgei', role: 'staff' },
  { id: 'DEMO-006', name: 'Eric Wanyama', role: 'staff' },
  { id: 'DEMO-007', name: 'Geoffrey Otieno', role: 'staff' },
  { id: 'DEMO-008', name: 'Hillary Kibet', role: 'staff' },
  { id: 'DEMO-009', name: 'James Mwangi', role: 'staff' },
  { id: 'DEMO-010', name: 'Kevin Cheruiyot', role: 'staff' },
  { id: 'DEMO-011', name: 'Shadrack Ngetich', role: 'staff' },
  { id: 'DEMO-FM-001', name: 'Finance Manager', role: 'finance_manager' },
];

// ============================================
// Factory function (used by both server and client)
// ============================================

let authProviderInstance: AuthProvider | null = null;

export function getAuthProvider(): AuthProvider {
  if (authProviderInstance) {
    return authProviderInstance;
  }

  const appMode = process.env.APP_MODE ?? 'prototype';

  // Dynamic import to avoid bundling server-only code in client
  if (appMode === 'prototype') {
    // This will be replaced by the appropriate implementation
    // Server components import from auth-server, client components from auth-client
    throw new Error('getAuthProvider() must be called from auth-server or auth-client');
  } else {
    throw new Error('Production auth not yet implemented');
  }
}

export function setAuthProvider(provider: AuthProvider): void {
  authProviderInstance = provider;
}