import { Suspense } from 'react';
import { getActorAndStore } from '@/lib/store';
import { getServerAuthProvider } from '@/lib/auth-server';
import { getCurrentUserFromHeaders } from '@/lib/auth';
import StaffPageClient from './StaffPageClient';
import { redirect } from 'next/navigation';
import { io } from 'next/cache';
import type { User, UserRole } from '@/types';

export default function StaffPage() {
  return (
    <Suspense fallback={<div className="p-8" role="status">Loading staff page...</div>}>
      <StaffPageContent />
    </Suspense>
  );
}

async function StaffPageContent() {
  await io();

  // Get actor from store (for prototype) or auth (for production)
  const { actor: storeActor, store } = await getActorAndStore();
  const authUser = await getCurrentUserFromHeaders();

  // Determine the actual actor
  let actor: User | null = null;
  if (storeActor) {
    actor = storeActor;
  } else if (authUser) {
    // In production mode, we need to get the full user from the database
    // For now, use the auth user
    actor = authUser;
  }

  if (!actor) {
    redirect('/login');
  }

  // Staff, Admin, and Finance Manager can access staff page
  // Admin needs to process requests
  if (actor.role !== 'staff' && actor.role !== 'finance_manager' && actor.role !== 'admin') {
    redirect('/finance');
  }

  const provider = getServerAuthProvider();
  const isPrototype = provider.isPrototypeMode();
  let availableUsers: User[] = [];

  if (isPrototype && provider.getAvailableActors) {
    const actors = await provider.getAvailableActors();
    availableUsers = actors.map(a => ({
      ...a,
      role: a.role as UserRole,
    }));
  }

  // Fetch initial requests
  const requests = await store.listOwnRequests(actor, { page: 1, pageSize: 50 });

  // Get CSRF token for production mode
  let csrfToken: string | undefined;
  let previousLoginAt: string | undefined;
  let passwordResetNotice: string | undefined;

  if (!isPrototype && authUser) {
    csrfToken = authUser.csrfToken;
    previousLoginAt = authUser.previousLoginAt;
    passwordResetNotice = authUser.passwordResetNotice;
  }

  return (
    <StaffPageClient
      initialUser={actor}
      initialRequests={requests}
      isPrototype={isPrototype}
      availableUsers={availableUsers}
      csrfToken={csrfToken}
      previousLoginAt={previousLoginAt}
      passwordResetNotice={passwordResetNotice}
    />
  );
}