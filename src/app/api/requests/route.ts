import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import { CONFIG } from '@/types';
import { GeoapifyError, GeoapifyPlaceError } from '@/lib/geoapify';
import { FuelEstimateValidationError } from '@/lib/fuel-estimate';
import {
  RouteConfirmationConfigurationError,
  RouteConfirmationError,
  verifyRouteConfirmation,
} from '@/lib/route-validation';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function GET(request: NextRequest) {
  try {
    const { actor, store } = await getActorAndStore();
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const page = parseInt(searchParams.get('page') || '1', 10);
    const pageSize = parseInt(searchParams.get('pageSize') || String(CONFIG.PAGE_SIZE), 10);
    const result = searchParams.get('scope') === 'own'
      ? await store.listOwnRequests(actor, { page, pageSize })
      : await store.listRequests(actor, { page, pageSize });

    return NextResponse.json(result);
  } catch (error) {
    console.error('GET /api/requests error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { actor, store } = await getActorAndStore();
    if (!actor) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const permission = can(actor, 'submit_request');
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason }, { status: 403 });
    }

    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    if (body.action === 'bulk_process') {
      if (!Array.isArray(body.items)) {
        return NextResponse.json({ error: 'Bulk processing items are required' }, { status: 400 });
      }
      const result = await store.bulkProcess(actor, { items: body.items });
      return NextResponse.json(result);
    }

    if (typeof body.confirmationToken !== 'string') {
      return NextResponse.json({ error: 'Verify the selected locations before submitting.' }, { status: 400 });
    }
    const requestedLitres = typeof body.requestedLitres === 'string'
      ? body.requestedLitres
      : typeof body.requestedLitres === 'number'
        ? String(body.requestedLitres)
        : '';
    const justificationNote = typeof body.justificationNote === 'string' ? body.justificationNote : '';
    const confirmation = verifyRouteConfirmation(body.confirmationToken, actor.id);
    const result = await store.createVerifiedRequest(actor, confirmation, requestedLitres, justificationNote);

    if (result.settingsChanged) {
      return NextResponse.json({ error: result.error, settingsChanged: true }, { status: 409 });
    }
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    return NextResponse.json({ request: result.request }, { status: 201 });
  } catch (error) {
    if (error instanceof GeoapifyPlaceError || error instanceof FuelEstimateValidationError || error instanceof RouteConfirmationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof GeoapifyError || error instanceof RouteConfirmationConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error('POST /api/requests error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
