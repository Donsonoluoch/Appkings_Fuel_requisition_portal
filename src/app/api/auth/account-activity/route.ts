import { NextRequest, NextResponse } from 'next/server';
import { verifySession, verifyCsrf } from '@/lib/auth';
import { prisma } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Verify session
    const session = await verifySession();
    if (!session) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Only Finance Manager can view account activity
    if (session.staff.role !== 'finance_manager') {
      return NextResponse.json(
        { error: 'Only Finance Manager can view account activity' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const searchParams = request.nextUrl.searchParams;
    const page = parseInt(searchParams.get('page') || '1', 10);
    const pageSize = parseInt(searchParams.get('pageSize') || '50', 10);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const where: Record<string, unknown> = {
      OR: [
        {
          requestId: 'auth',
          action: {
            in: ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'ACCOUNT_ACTIVATED', 'ACTIVATION_FAILED', 'ACCOUNT_LOCKED', 'PASSWORD_CHANGED', 'CREDENTIAL_ISSUED', 'SESSION_EXPIRED'],
          },
        },
        { requestId: 'credential', action: 'CREDENTIAL_RESET' },
      ],
    };

    if (startDate) {
      where.timestamp = { ...(where.timestamp as Record<string, unknown>), gte: new Date(startDate) };
    }
    if (endDate) {
      where.timestamp = { ...(where.timestamp as Record<string, unknown>), lte: new Date(endDate) };
    }

    const [events, total] = await Promise.all([
      prisma.auditEvent.findMany({
        where,
        include: { actor: { select: { id: true, code: true, name: true, role: true } } },
        orderBy: { timestamp: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.auditEvent.count({ where }),
    ]);

    return NextResponse.json(
      {
        events: events.map(e => ({
          id: e.id,
          actorId: e.actorId,
          actorName: e.actor?.name ?? 'Unknown',
          actorCode: e.actor?.code ?? 'Unknown',
          actorRole: e.actorRole,
          action: e.action,
          outcome: e.outcome,
          meta: e.meta,
          timestamp: e.timestamp.toISOString(),
        })),
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Account activity error:', error);
    return NextResponse.json(
      { error: 'An error occurred' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}