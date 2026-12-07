import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import type { AdvanceStatusInput, RevertStatusInput, CancelRequestInput } from '@/types';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, store } = await getActorAndStore();
    const { id } = await params;

    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const req = await store.getRequest(actor, id);

    if (!req) {
      return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    }

    return NextResponse.json({ request: req });
  } catch (error) {
    console.error('GET /api/requests/[id] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { actor, store } = await getActorAndStore();
    const { id } = await params;

    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const action = body.action;

    if (action === 'advance') {
      const input: AdvanceStatusInput = {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
      };

      // Check permission
      const req = await store.getRequest(actor, id);
      if (!req) {
        return NextResponse.json({ error: 'Request not found' }, { status: 404 });
      }

      const permission = can(actor, 'advance_status', 'request', req);
      if (!permission.allowed) {
        return NextResponse.json({ error: permission.reason }, { status: 403 });
      }

      const result = await store.advanceStatus(actor, input);

      if (result.error) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }

      return NextResponse.json({ request: result.request });
    }

    if (action === 'revert') {
      const input: RevertStatusInput = {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
        reason: body.reason,
      };

      // Check permission
      const req = await store.getRequest(actor, id);
      if (!req) {
        return NextResponse.json({ error: 'Request not found' }, { status: 404 });
      }

      const permission = can(actor, 'revert_status', 'request', req);
      if (!permission.allowed) {
        return NextResponse.json({ error: permission.reason }, { status: 403 });
      }

      const result = await store.revertStatus(actor, input);

      if (result.error) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }

      return NextResponse.json({ request: result.request });
    }

    if (action === 'cancel') {
      const input: CancelRequestInput = {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
      };

      // Check permission
      const req = await store.getRequest(actor, id);
      if (!req) {
        return NextResponse.json({ error: 'Request not found' }, { status: 404 });
      }

      const permission = can(actor, 'cancel_own_request', 'request', req);
      if (!permission.allowed) {
        return NextResponse.json({ error: permission.reason }, { status: 403 });
      }

      const result = await store.cancelRequest(actor, input);

      if (result.error) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }

      return NextResponse.json({ request: result.request });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error) {
    console.error('PATCH /api/requests/[id] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}