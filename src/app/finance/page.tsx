import { getActorAndStore } from '@/lib/store';
import { getAuthProvider } from '@/lib/auth';
import FinancePageClient from './FinancePageClient';
import { redirect } from 'next/navigation';
import { getWeekBoundsEAT } from '@/lib/store';

export default async function FinancePage() {
  const { actor, store } = await getActorAndStore();

  if (!actor) {
    redirect('/');
  }

  // Only Finance Manager can access finance page
  if (actor.role !== 'finance_manager') {
    redirect('/staff');
  }

  const provider = getAuthProvider();
  const isPrototype = provider.isPrototypeMode();
  let availableUsers: { id: string; name: string; role: string }[] = [];

  if (isPrototype && provider.getAvailableActors) {
    availableUsers = await provider.getAvailableActors();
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
      onSwitchUser={(userId) => {}}
    />
  );
}