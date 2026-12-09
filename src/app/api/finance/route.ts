import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import { toEAT, fromEAT, getWeekBoundsEAT } from '@/lib/date-utils';
import type { ConsumptionReportInput } from '@/types';

function getConsumptionInput(
  searchParams: URLSearchParams,
  defaultStart: string,
  defaultEnd: string
): ConsumptionReportInput | null {
  const periodType = searchParams.get('periodType') ?? 'week';
  const startDate = searchParams.get('startDate') ?? defaultStart;
  const endDate = searchParams.get('endDate') ?? defaultEnd;
  const start = Date.parse(startDate);
  const end = Date.parse(endDate);

  if (
    !['week', 'month', 'custom'].includes(periodType)
    || !Number.isFinite(start)
    || !Number.isFinite(end)
    || end < start
  ) {
    return null;
  }

  return {
    periodType: periodType as ConsumptionReportInput['periodType'],
    startDate,
    endDate,
    showKmPerLitre: searchParams.get('showKmPerLitre') === 'true',
  };
}

export async function GET(request: NextRequest) {
  try {
    const { actor, store } = await getActorAndStore();

    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const action = searchParams.get('action');

    // Self-consumption is available to every signed-in role; the store returns only that actor's data.
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed && action !== 'self-consumption') {
      return NextResponse.json({ error: permission.reason }, { status: 403 });
    }
    if (action === 'admin-counts' && actor.role !== 'admin') {
      return NextResponse.json({ error: 'Only Admin can view Admin weekly counts' }, { status: 403 });
    }
    if (action === 'totals' && actor.role !== 'finance_manager') {
      return NextResponse.json({ error: 'Only Finance Manager can view weekly totals' }, { status: 403 });
    }
    if (!action && actor.role !== 'finance_manager') {
      return NextResponse.json({ error: 'Only Finance Manager can access the finance dashboard' }, { status: 403 });
    }

    const actionPermission = action === 'tally'
      ? can(actor, 'view_staff_tally')
      : action === 'consumption'
        ? can(actor, 'view_consumption_report')
        : action === 'consumption-export' || action === 'export'
          ? can(actor, 'export_csv')
          : action === 'verify-audit'
            ? can(actor, 'verify_audit_integrity')
            : null;
    if (actionPermission && !actionPermission.allowed) {
      return NextResponse.json({ error: actionPermission.reason }, { status: 403 });
    }

    const weekParam = searchParams.get('week'); // ISO date string for Monday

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
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekEndEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);
    const defaultReportEnd = fromEAT(weekEndEAT).toISOString();

    if (action === 'admin-counts') {
      const counts = await store.getAdminWeeklyCounts(actor, weekStart);
      return NextResponse.json({ counts });
    }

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

    if (action === 'consumption') {
      const input = getConsumptionInput(searchParams, weekStart.toISOString(), defaultReportEnd);
      if (!input) return NextResponse.json({ error: 'Invalid report period' }, { status: 400 });
      const report = await store.getConsumptionReport(actor, input);
      return NextResponse.json({ report });
    }

    if (action === 'self-consumption') {
      const input = getConsumptionInput(searchParams, weekStart.toISOString(), defaultReportEnd);
      if (!input) return NextResponse.json({ error: 'Invalid report period' }, { status: 400 });
      const report = await store.getSelfConsumption(actor, input);
      return NextResponse.json({ report });
    }

    if (action === 'consumption-export') {
      const input = getConsumptionInput(searchParams, weekStart.toISOString(), defaultReportEnd);
      if (!input) return NextResponse.json({ error: 'Invalid report period' }, { status: 400 });
      const result = await store.exportConsumptionCsv(actor, input);
      return NextResponse.json(result);
    }

    if (action === 'audit') {
      const page = parseInt(searchParams.get('page') || '1', 10);
      const pageSize = parseInt(searchParams.get('pageSize') || '50', 10);
      const audit = await store.getAuditLog(actor, { page, pageSize });
      return NextResponse.json({ audit });
    }

    if (action === 'verify-audit') {
      const verification = await store.verifyAuditChain(actor);
      return NextResponse.json(verification);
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
      weekEnd: fromEAT(weekEndEAT).toISOString(),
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