import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import type { SubmitRequestInput, PaginatedResult, FuelRequest } from '@/types';
import { CONFIG } from '@/types';

function sanitizeText(text: string): string {
  return text.trim().slice(0, CONFIG.MAX_LOCATION_LENGTH);
}

function validateSubmitInput(input: SubmitRequestInput): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  if (typeof input.distanceKm !== 'number' || !Number.isFinite(input.distanceKm) || input.distanceKm <= 0) {
    errors.distanceKm = 'This is a required question';
  } else if (input.distanceKm > CONFIG.MAX_DISTANCE_KM) {
    errors.distanceKm = `Distance must not exceed ${CONFIG.MAX_DISTANCE_KM} km`;
  } else if (!/^\d+(\.\d{1,2})?$/.test(input.distanceKm.toString())) {
    errors.distanceKm = 'Distance must have at most 2 decimal places';
  }

  if (typeof input.litres !== 'number' || !Number.isFinite(input.litres) || input.litres <= 0) {
    errors.litres = 'This is a required question';
  } else if (input.litres > CONFIG.MAX_LITRES) {
    errors.litres = `Litres must not exceed ${CONFIG.MAX_LITRES} L`;
  } else if (!/^\d+(\.\d{1,2})?$/.test(input.litres.toString())) {
    errors.litres = 'Litres must have at most 2 decimal places';
  }

  return { valid: Object.keys(errors).length === 0, errors };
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

    const result = await store.listRequests(actor, { page, pageSize });

    // Transform for client - add computed fields
    const itemsWithComputed = result.items.map(req => ({
      ...req,
      lkm: req.distanceKm > 0 ? req.litres / req.distanceKm : 0,
    }));

    return NextResponse.json({
      ...result,
      items: itemsWithComputed,
    });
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

    // Check permission
    const permission = can(actor, 'submit_request');
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason }, { status: 403 });
    }

    const body = await request.json();

    // Sanitize input
    const input: SubmitRequestInput = {
      from: sanitizeText(body.from || ''),
      to: sanitizeText(body.to || ''),
      distanceKm: Number(body.distanceKm),
      litres: Number(body.litres),
    };

    // Validate
    const validation = validateSubmitInput(input);
    if (!validation.valid) {
      return NextResponse.json({ errors: validation.errors }, { status: 400 });
    }

    // Create request
    const result = await store.createRequest(actor, input);

    if (result.errors) {
      return NextResponse.json({ errors: result.errors }, { status: 400 });
    }

    return NextResponse.json({ request: result.request }, { status: 201 });
  } catch (error) {
    console.error('POST /api/requests error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}