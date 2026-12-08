import { getActorAndStore } from '@/lib/store';
import { getServerAuthProvider } from '@/lib/auth-server';
import FinancePageClient from './FinancePageClient';
import { redirect } from 'next/navigation';
import { getWeekBoundsEAT } from '@/lib/date-utils';
import { unstable_noStore } from 'next/cache';
import type { User, UserRole } from '@/types';

// Prevent prerendering - this page uses cookies() for auth
export const instant = false;

export default async function FinancePage() {
  unstable_noStore();
  const { actor, store } = await getActorAndStore();

  if (!actor) {
    redirect('/');
  }

  // Only Finance Manager can access finance page
  if (actor.role !== 'finance_manager') {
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

  // Get current week bounds
  const now = new Date();
  const bounds = getWeekBoundsEAT(now);
  const weekStart = bounds.weekStart.toISOString();

  // Fetch initial dashboard data
  const [totals, tally, statusBoard, carryOver] = await Promise.all([
    store.getWeeklyTotals(actor, bounds.weekStart),
    store.getStaffTally(actor, bounds.weekStart),
    store.getStatusBoard(actor, bounds.weekStart),
    store.getCarryOver(actor),
  ]);

  return (
    <FinancePageClient
      initialUser={actor}
      initialData={{
        weekStart: bounds.weekStart.toISOString(),
        weekEnd: bounds.weekEnd.toISOString(),
        totals,
        tally,
        statusBoard,
        carryOver,
      }}
      isPrototype={isPrototype}
      availableUsers={availableUsers}
    />
  );
}