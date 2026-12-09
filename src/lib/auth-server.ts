/**
 * Server-side AuthProvider implementation
 * Uses next/headers cookies() for persistence
 * ONLY import this in Server Components and API Routes
 */

import { cookies } from 'next/headers';
import { getCurrentActor as getAuthenticatedActor, type AuthProvider } from './auth';
import type { User } from '@/types';
import { DEMO_STAFF, PROTOTYPE_ACTOR_COOKIE } from './auth-constants';

// ============================================
// Prototype AuthProvider (Server)
// ============================================

export class PrototypeAuthProviderServer implements AuthProvider {
  isPrototypeMode(): boolean {
    return true;
  }

  async currentActor(): Promise<User | null> {
    const actorId = await this.getStoredActorId();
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
    await this.setStoredActorId(actorId);
  }

  async login(): Promise<User | null> {
    throw new Error('Login not available in prototype mode');
  }

  async logout(): Promise<void> {
    // No-op in prototype
  }

  // Server-only cookie helpers
  private async getStoredActorId(): Promise<string> {
    try {
      const cookieStore = await cookies();
      return cookieStore.get(PROTOTYPE_ACTOR_COOKIE)?.value ?? 'DEMO-001';
    } catch {
      return 'DEMO-001';
    }
  }

  private async setStoredActorId(actorId: string): Promise<void> {
    try {
      const cookieStore = await cookies();
      cookieStore.set(PROTOTYPE_ACTOR_COOKIE, actorId, {
        httpOnly: false, // Allow client-side access for switching
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 365, // 1 year
        path: '/',
      });
    } catch {
      // cookies() not available
    }
  }
}

// ============================================
// Production AuthProvider (Server) - Phase 4 placeholder
// ============================================

export class ProductionAuthProviderServer implements AuthProvider {
  isPrototypeMode(): boolean {
    return false;
  }

  async currentActor(): Promise<User | null> {
    return getAuthenticatedActor();
  }

  async login(id: string, secret: string): Promise<User | null> {
    throw new Error('Production login not yet implemented');
  }

  async logout(): Promise<void> {
    // Production logout implementation goes here
  }
}

// ============================================
// Factory function for Server Components
// ============================================

let serverAuthProviderInstance: AuthProvider | null = null;

export function getServerAuthProvider(): AuthProvider {
  if (serverAuthProviderInstance) {
    return serverAuthProviderInstance;
  }

  const appMode = process.env.APP_MODE ?? 'prototype';

  if (appMode === 'prototype') {
    serverAuthProviderInstance = new PrototypeAuthProviderServer();
  } else {
    serverAuthProviderInstance = new ProductionAuthProviderServer();
  }

  return serverAuthProviderInstance;
}

// ============================================
// Server-side helpers (for API routes and Server Components)
// ============================================

export async function getCurrentActor(): Promise<User | null> {
  const provider = getServerAuthProvider();
  return provider.currentActor();
}

export async function requireAuth(): Promise<User> {
  const actor = await getCurrentActor();
  if (!actor) {
    throw new Error('Unauthorized');
  }
  return actor;
}