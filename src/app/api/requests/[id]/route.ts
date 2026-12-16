import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import type { CancelRequestInput } from '@/types';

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

    if (action === 'mark_processed') {
      const result = await store.markProcessed(actor, {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
        processingRef: body.processingRef,
        litresReleased: Number(body.litresReleased),
        releaseNote: typeof body.releaseNote === 'string' ? body.releaseNote : undefined,
      });
      if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
      return NextResponse.json({ request: result.request });
    }

    if (action === 'mark_stored') {
      const result = await store.markStored(actor, {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
        selfReviewAck: body.selfReviewAck,
      });
      if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
      return NextResponse.json({ request: result.request });
    }

    if (action === 'decline') {
      const result = await store.declineRequest(actor, {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
        closeNote: body.closeNote,
      });
      if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
      return NextResponse.json({ request: result.request });
    }

    if (action === 'withdraw') {
      const result = await store.withdrawRequest(actor, {
        requestId: id,
        expectedStatus: body.expectedStatus,
        expectedVersion: body.expectedVersion,
        closeNote: body.closeNote,
      });
      if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
      return NextResponse.json({ request: result.request });
    }

    if (action === 'advance') {
      return NextResponse.json(
        { error: 'Generic status advancement is disabled; use the explicit process or store action' },
        { status: 403 }
      );
    }

    if (action === 'revert') {
      return NextResponse.json({ error: 'Request status cannot be reverted' }, { status: 403 });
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