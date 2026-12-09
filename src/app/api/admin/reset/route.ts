import { NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';

export async function POST() {
  try {
    const { actor } = await getActorAndStore();

    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    // Check permission - only Finance Manager can reset demo data
    const permission = can(actor, 'export_csv');
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason }, { status: 403 });
    }

    return NextResponse.json(
      { error: 'Demo data reset is disabled for the database-backed store' },
      { status: 410 }
    );
  } catch (error) {
    console.error('Reset demo data error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}