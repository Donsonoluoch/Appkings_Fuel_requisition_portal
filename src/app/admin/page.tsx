import { Suspense } from 'react';
import { getActorAndStore } from '@/lib/store';
import { getServerAuthProvider } from '@/lib/auth-server';
import { getCurrentUserFromHeaders } from '@/lib/auth';
import AdminPageClient from './AdminPageClient';
import { redirect } from 'next/navigation';
import { io } from 'next/cache';
import type { User, UserRole } from '@/types';

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="p-8" role="status">Loading admin page...</div>}>
      <AdminPageContent />
    </Suspense>
  );
}

async function AdminPageContent() {
  await io();

  // Get actor from store (for prototype) or auth (for production)
  const { actor: storeActor, store } = await getActorAndStore();
  const authUser = await getCurrentUserFromHeaders();

  // Determine the actual actor
  let actor: User | null = null;
  if (storeActor) {
    actor = storeActor;
  } else if (authUser) {
    actor = authUser;
  }

  if (!actor) {
    redirect('/login');
  }

  // Only Admin can access admin page (normalize role to lowercase)
  if (actor.role.toLowerCase() !== 'admin') {
    redirect('/staff');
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

  // Fetch initial staff list
  const staff = await store.listStaff(actor);
  const requests = await store.listRequests(actor, { page: 1, pageSize: 50 });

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
    <AdminPageClient
      initialUser={actor}
      initialStaff={staff}
      initialRequests={requests}
      isPrototype={isPrototype}
      availableUsers={availableUsers}
      csrfToken={csrfToken}
      previousLoginAt={previousLoginAt}
      passwordResetNotice={passwordResetNotice}
    />
  );
}