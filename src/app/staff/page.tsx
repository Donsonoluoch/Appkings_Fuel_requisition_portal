import { getActorAndStore } from '@/lib/store';
import { getServerAuthProvider } from '@/lib/auth-server';
import StaffPageClient from './StaffPageClient';
import { redirect } from 'next/navigation';
import { unstable_noStore } from 'next/cache';
import type { User, UserRole } from '@/types';

// Prevent prerendering - this page uses cookies() for auth
export const instant = false;

export default async function StaffPage() {
  unstable_noStore();
  const { actor, store } = await getActorAndStore();

  if (!actor) {
    redirect('/');
  }

  // Staff and Finance Manager can access staff page
  if (actor.role !== 'staff' && actor.role !== 'finance_manager') {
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
  const requests = await store.listRequests(actor, { page: 1, pageSize: 50 });

  return (
    <StaffPageClient
      initialUser={actor}
      initialRequests={requests}
      isPrototype={isPrototype}
      availableUsers={availableUsers}
    />
  );
}