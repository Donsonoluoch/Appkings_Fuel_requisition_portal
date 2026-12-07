import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import { toEAT, fromEAT, getWeekBoundsEAT } from '@/lib/date-utils';

export async function GET(request: NextRequest) {
  try {
    const { actor, store } = await getActorAndStore();

    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    // Check permission
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason }, { status: 403 });
    }

    const searchParams = request.nextUrl.searchParams;
    const weekParam = searchParams.get('week'); // ISO date string for Monday
    const action = searchParams.get('action'); // 'totals', 'tally', 'status-board', 'carry-over', 'export'

    // Default to current week
    let weekStart: Date;
    if (weekParam) {
      weekStart = new Date(weekParam);
    } else {
      const now = new Date();
      const bounds = getWeekBoundsEAT(now);
      weekStart = bounds.weekStart;
    }

    // Ensure weekStart is Monday 00:00 EAT
    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    weekStart = fromEAT(weekStartEAT);

    if (action === 'totals') {
      const totals = await store.getWeeklyTotals(actor, weekStart);
      return NextResponse.json({ totals });
    }

    if (action === 'tally') {
      const tally = await store.getStaffTally(actor, weekStart);
      return NextResponse.json({ tally });
    }

    if (action === 'status-board') {
      const statusBoard = await store.getStatusBoard(actor, weekStart);
      return NextResponse.json({ statusBoard });
    }

    if (action === 'carry-over') {
      const carryOver = await store.getCarryOver(actor);
      return NextResponse.json({ carryOver });
    }

    if (action === 'export') {
      const result = await store.exportCsv(actor, { weekStart: weekStart.toISOString() });
      return NextResponse.json(result);
    }

    // Default: return all dashboard data
    const [totals, tally, statusBoard, carryOver] = await Promise.all([
      store.getWeeklyTotals(actor, weekStart),
      store.getStaffTally(actor, weekStart),
      store.getStatusBoard(actor, weekStart),
      store.getCarryOver(actor),
    ]);

    return NextResponse.json({
      weekStart: weekStart.toISOString(),
      weekEnd: new Date(weekStartEAT.getTime() + 6 * 24 * 60 * 60 * 1000).toISOString(),
      totals,
      tally,
      statusBoard,
      carryOver,
    });
  } catch (error) {
    console.error('GET /api/finance error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}