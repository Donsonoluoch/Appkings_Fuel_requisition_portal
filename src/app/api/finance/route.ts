import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import { toEAT, fromEAT, getWeekBoundsEAT } from '@/lib/date-utils';
import type { ConsumptionReportInput } from '@/types';

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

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
    || end - start > 366 * 24 * 60 * 60 * 1000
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
      return noStore({ error: 'Authentication required' }, 401);
    }

    const searchParams = request.nextUrl.searchParams;
    const action = searchParams.get('action');

    // Self-consumption is available to every signed-in role; the store returns only that actor's data.
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed && action !== 'self-consumption') {
      return noStore({ error: permission.reason }, 403);
    }
    if (action === 'admin-counts' && actor.role !== 'admin') {
      return noStore({ error: 'Only Admin can view Admin weekly counts' }, 403);
    }
    if (action === 'totals' && actor.role !== 'finance_manager') {
      return noStore({ error: 'Only Finance Manager can view weekly totals' }, 403);
    }
    if (!action && actor.role !== 'finance_manager') {
      return noStore({ error: 'Only Finance Manager can access the finance dashboard' }, 403);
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
      return noStore({ error: actionPermission.reason }, 403);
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
      return noStore({ counts });
    }

    if (action === 'totals') {
      const totals = await store.getWeeklyTotals(actor, weekStart);
      return noStore({ totals });
    }

    if (action === 'tally') {
      const tally = await store.getStaffTally(actor, weekStart);
      return noStore({ tally });
    }

    if (action === 'status-board') {
      const statusBoard = await store.getStatusBoard(actor, weekStart);
      return noStore({ statusBoard });
    }

    if (action === 'carry-over') {
      const carryOver = await store.getCarryOver(actor);
      return noStore({ carryOver });
    }

    if (action === 'consumption') {
      const input = getConsumptionInput(searchParams, weekStart.toISOString(), defaultReportEnd);
      if (!input) return noStore({ error: 'Invalid report period (maximum 366 days).' }, 400);
      const report = await store.getConsumptionReport(actor, input);
      return noStore({ report });
    }

    if (action === 'self-consumption') {
      const input = getConsumptionInput(searchParams, weekStart.toISOString(), defaultReportEnd);
      if (!input) return noStore({ error: 'Invalid report period (maximum 366 days).' }, 400);
      const report = await store.getSelfConsumption(actor, input);
      return noStore({ report });
    }

    if (action === 'consumption-export') {
      const input = getConsumptionInput(searchParams, weekStart.toISOString(), defaultReportEnd);
      if (!input) return noStore({ error: 'Invalid report period (maximum 366 days).' }, 400);
      const result = await store.exportConsumptionCsv(actor, input);
      return noStore(result);
    }

    if (action === 'audit') {
      const page = parseInt(searchParams.get('page') || '1', 10);
      const pageSize = parseInt(searchParams.get('pageSize') || '50', 10);
      const audit = await store.getAuditLog(actor, { page, pageSize });
      return noStore({ audit });
    }

    if (action === 'verify-audit') {
      const verification = await store.verifyAuditChain(actor);
      return noStore(verification);
    }

    if (action === 'export') {
      const result = await store.exportCsv(actor, { weekStart: weekStart.toISOString() });
      return noStore(result);
    }

    // Default: return all dashboard data
    const [totals, tally, statusBoard, carryOver] = await Promise.all([
      store.getWeeklyTotals(actor, weekStart),
      store.getStaffTally(actor, weekStart),
      store.getStatusBoard(actor, weekStart),
      store.getCarryOver(actor),
    ]);

    return noStore({
      weekStart: weekStart.toISOString(),
      weekEnd: fromEAT(weekEndEAT).toISOString(),
      totals,
      tally,
      statusBoard,
      carryOver,
    });
  } catch (error) {
    console.error('GET /api/finance error:', error);
    return noStore({ error: 'Internal server error' }, 500);
  }
}