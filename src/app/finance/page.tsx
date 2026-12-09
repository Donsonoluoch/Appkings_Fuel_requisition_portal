import { Suspense } from 'react';
import { getActorAndStore } from '@/lib/store';
import { getServerAuthProvider } from '@/lib/auth-server';
import { getCurrentUserFromHeaders } from '@/lib/auth';
import FinancePageClient from './FinancePageClient';
import { redirect } from 'next/navigation';
import { getWeekBoundsEAT } from '@/lib/date-utils';
import { io } from 'next/cache';
import type { User, UserRole } from '@/types';

export default function FinancePage() {
  return (
    <Suspense fallback={<div className="p-8" role="status">Loading finance page...</div>}>
      <FinancePageContent />
    </Suspense>
  );
}

async function FinancePageContent() {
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

  // Only Finance Manager can access finance page (normalize role to lowercase)
  if (actor.role.toLowerCase() !== 'finance_manager') {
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
      csrfToken={csrfToken}
      previousLoginAt={previousLoginAt}
      passwordResetNotice={passwordResetNotice}
    />
  );
}