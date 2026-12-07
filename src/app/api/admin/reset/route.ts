import { NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import { seedDemoData } from '@/lib/seed';

export async function POST() {
  try {
    const { actor, store } = await getActorAndStore();

    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    // Check permission - only Finance Manager can reset demo data
    const permission = can(actor, 'manage_staff');
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason }, { status: 403 });
    }

    // Reset and seed
    await store.resetDemoData();
    const count = await seedDemoData();

    return NextResponse.json({ success: true, message: `Seeded ${count} demo requests` });
  } catch (error) {
    console.error('Reset demo data error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}