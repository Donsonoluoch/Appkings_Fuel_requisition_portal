/**
 * Client-side AuthProvider implementation
 * Uses document.cookie for persistence
 * ONLY import this in Client Components
 */

'use client';

import type { AuthProvider } from './auth';
import type { MeResult, User } from '@/types';
import { DEMO_STAFF, PROTOTYPE_ACTOR_COOKIE } from './auth-constants';

// ============================================
// Prototype AuthProvider (Client)
// ============================================

export class PrototypeAuthProviderClient implements AuthProvider {
  isPrototypeMode(): boolean {
    return true;
  }

  async currentActor(): Promise<User | null> {
    const actorId = this.getStoredActorId();
    const actor = DEMO_STAFF.find(a => a.id === actorId);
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
    this.setStoredActorId(actorId);
  }

  async login(): Promise<User | null> {
    throw new Error('Login not available in prototype mode');
  }

  async logout(): Promise<void> {
    // No-op in prototype
  }

  // Client-only cookie helpers
  private getStoredActorId(): string {
    if (typeof document === 'undefined') {
      return 'DEMO-001';
    }
    const cookies = document.cookie.split(';');
    for (const cookie of cookies) {
      const [name, value] = cookie.trim().split('=');
      if (name === PROTOTYPE_ACTOR_COOKIE) {
        return decodeURIComponent(value);
      }
    }
    return 'DEMO-001';
  }

  private setStoredActorId(actorId: string): void {
    if (typeof document === 'undefined') {
      return;
    }
    document.cookie = `${PROTOTYPE_ACTOR_COOKIE}=${encodeURIComponent(actorId)}; path=/; max-age=31536000; SameSite=Lax`;
  }
}

// ============================================
// Production AuthProvider (Client) - Phase 4 placeholder
// ============================================

export class ProductionAuthProviderClient implements AuthProvider {
  isPrototypeMode(): boolean {
    return false;
  }

  async currentActor(): Promise<User | null> {
    const response = await fetch('/api/auth/me', {
      cache: 'no-store',
      credentials: 'same-origin',
    });

    if (response.status === 401) return null;
    if (!response.ok) {
      throw new Error(`Could not load the current session (${response.status})`);
    }

    const session: MeResult = await response.json();
    return {
      id: session.staffId,
      name: session.name,
      role: session.role,
    };
  }

  async login(id: string, secret: string): Promise<User | null> {
    throw new Error('Production login not yet implemented');
  }

  async logout(): Promise<void> {
    // Production logout implementation goes here
  }
}

// ============================================
// Factory function for Client Components
// ============================================

let clientAuthProviderInstance: AuthProvider | null = null;

export function getClientAuthProvider(): AuthProvider {
  if (clientAuthProviderInstance) {
    return clientAuthProviderInstance;
  }

  const appMode = process.env.NEXT_PUBLIC_APP_MODE ?? 'prototype';

  if (appMode === 'prototype') {
    clientAuthProviderInstance = new PrototypeAuthProviderClient();
  } else {
    clientAuthProviderInstance = new ProductionAuthProviderClient();
  }

  return clientAuthProviderInstance;
}