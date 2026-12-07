import { getActorAndStore } from '@/lib/store';
import { getAuthProvider } from '@/lib/auth';
import StaffPageClient from './StaffPageClient';
import { redirect } from 'next/navigation';

export default async function StaffPage() {
  const { actor, store } = await getActorAndStore();

  if (!actor) {
    redirect('/');
  }

  // Staff and Finance Manager can access staff page
  if (actor.role !== 'staff' && actor.role !== 'finance_manager') {
    redirect('/finance');
  }

  const provider = getAuthProvider();
  const isPrototype = provider.isPrototypeMode();
  let availableUsers: { id: string; name: string; role: string }[] = [];

  if (isPrototype && provider.getAvailableActors) {
    availableUsers = await provider.getAvailableActors();
  }

  // Fetch initial requests
  const requests = await store.listRequests(actor, { page: 1, pageSize: 50 });

  return (
    <StaffPageClient
      initialUser={actor}
      initialRequests={requests}
      isPrototype={isPrototype}
      availableUsers={availableUsers}
      onSwitchUser={(userId) => {}}
    />
  );
}