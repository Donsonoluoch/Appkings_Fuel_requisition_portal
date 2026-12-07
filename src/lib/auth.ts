/**
 * AuthProvider interface and implementations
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
// Prototype AuthProvider (Phase 1-3)
// ============================================

interface PrototypeActor extends User {
  _prototype: true;
}

const DEMO_STAFF: PrototypeActor[] = [
  { id: 'DEMO-001', name: 'Bernard Onyango', role: 'staff', _prototype: true },
  { id: 'DEMO-002', name: 'Collins Kiprop', role: 'staff', _prototype: true },
  { id: 'DEMO-003', name: 'David Ochieng', role: 'staff', _prototype: true },
  { id: 'DEMO-004', name: 'Dennis Mutua', role: 'staff', _prototype: true },
  { id: 'DEMO-005', name: 'Eliud Kosgei', role: 'staff', _prototype: true },
  { id: 'DEMO-006', name: 'Eric Wanyama', role: 'staff', _prototype: true },
  { id: 'DEMO-007', name: 'Geoffrey Otieno', role: 'staff', _prototype: true },
  { id: 'DEMO-008', name: 'Hillary Kibet', role: 'staff', _prototype: true },
  { id: 'DEMO-009', name: 'James Mwangi', role: 'staff', _prototype: true },
  { id: 'DEMO-010', name: 'Kevin Cheruiyot', role: 'staff', _prototype: true },
  { id: 'DEMO-011', name: 'Shadrack Ngetich', role: 'staff', _prototype: true },
  { id: 'DEMO-FM-001', name: 'Finance Manager', role: 'finance_manager', _prototype: true },
];

let currentPrototypeActorId: string = 'DEMO-001';

export class PrototypeAuthProvider implements AuthProvider {
  isPrototypeMode(): boolean {
    return true;
  }

  async currentActor(): Promise<User | null> {
    const actor = DEMO_STAFF.find(a => a.id === currentPrototypeActorId);
    return actor ?? null;
  }

  async getAvailableActors(): Promise<User[]> {
    return [...DEMO_STAFF];
  }

  async switchActor(actorId: string): Promise<void> {
    const actor = DEMO_STAFF.find(a => a.id === actorId);
    if (!actor) {
      throw new Error(`Unknown actor: ${actorId}`);
    }
    currentPrototypeActorId = actorId;
  }

  async login(): Promise<User | null> {
    throw new Error('Login not available in prototype mode');
  }

  async logout(): Promise<void> {
    // No-op in prototype
  }
}

// ============================================
// Production AuthProvider (Phase 4)
// ============================================

// This will be implemented in Phase 4 with real authentication
// For now, we export a placeholder that throws if used

export class ProductionAuthProvider implements AuthProvider {
  isPrototypeMode(): boolean {
    return false;
  }

  async currentActor(): Promise<User | null> {
    // In production, this would read from session cookie
    // For now, return null to enforce login
    return null;
  }

  async login(id: string, secret: string): Promise<User | null> {
    // Production login implementation goes here (Phase 4)
    throw new Error('Production login not yet implemented');
  }

  async logout(): Promise<void> {
    // Production logout implementation goes here
  }
}

// ============================================
// Factory function
// ============================================

let authProviderInstance: AuthProvider | null = null;

export function getAuthProvider(): AuthProvider {
  if (authProviderInstance) {
    return authProviderInstance;
  }

  const appMode = process.env.APP_MODE ?? 'prototype';

  if (appMode === 'prototype') {
    authProviderInstance = new PrototypeAuthProvider();
  } else {
    authProviderInstance = new ProductionAuthProvider();
  }

  return authProviderInstance;
}

export function setAuthProvider(provider: AuthProvider): void {
  authProviderInstance = provider;
}

// ============================================
// Server-side helper (for API routes)
// ============================================

export async function getCurrentActor(): Promise<User | null> {
  const provider = getAuthProvider();
  return provider.currentActor();
}

export function requireAuth(): User {
  // This is a synchronous check for use in API routes after async currentActor()
  // Actual auth check happens in each API route
  throw new Error('Use await getCurrentActor() in async context');
}