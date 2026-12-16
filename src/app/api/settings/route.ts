import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { verifyCsrf, verifySession } from '@/lib/auth';
import { can } from '@/lib/policy';
import type { FuelSettingsUpdateInput } from '@/types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET() {
  try {
    const { actor, store } = await getActorAndStore();
    if (!actor) return noStore({ error: 'Authentication required' }, 401);
    const permission = can(actor, 'view_fuel_settings', 'settings');
    if (!permission.allowed) return noStore({ error: permission.reason }, 403);
    return noStore({ settings: await store.getFuelSettings(actor) });
  } catch (error) {
    console.error('GET /api/settings error:', error);
    return noStore({ error: 'Could not load fuel settings' }, 500);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const { actor, store } = await getActorAndStore();
    if (!actor) return noStore({ error: 'Authentication required' }, 401);
    const permission = can(actor, 'manage_fuel_settings', 'settings');
    if (!permission.allowed) return noStore({ error: permission.reason }, 403);

    const session = await verifySession();
    if (session) {
      const csrfToken = request.headers.get('X-CSRF-Token');
      if (!csrfToken || !await verifyCsrf(session.sessionHash, csrfToken)) {
        return noStore({ error: 'Invalid CSRF token' }, 403);
      }
      const origin = request.headers.get('origin');
      const host = request.headers.get('host');
      if (origin && host && new URL(origin).host !== host) {
        return noStore({ error: 'Invalid origin' }, 403);
      }
    } else if (process.env.NODE_ENV === 'production') {
      return noStore({ error: 'Not authenticated' }, 401);
    }

    const body: unknown = await request.json();
    if (!isRecord(body)) return noStore({ error: 'Invalid settings payload' }, 400);
    const input: FuelSettingsUpdateInput = {
      standardKmPerLitre: typeof body.standardKmPerLitre === 'string' ? body.standardKmPerLitre : '',
      bufferPercent: typeof body.bufferPercent === 'string' ? body.bufferPercent : '',
      maxOverridePercent: typeof body.maxOverridePercent === 'string' ? body.maxOverridePercent : '',
      maxTankLitres: typeof body.maxTankLitres === 'string' ? body.maxTankLitres : '',
      minTripKm: typeof body.minTripKm === 'string' ? body.minTripKm : '',
      maxKm: typeof body.maxKm === 'string' ? body.maxKm : '',
      samePlaceRadiusMeters: typeof body.samePlaceRadiusMeters === 'number' ? body.samePlaceRadiusMeters : Number.NaN,
      allowSuburbs: typeof body.allowSuburbs === 'boolean' ? body.allowSuburbs : false,
    };

    const result = await store.updateFuelSettings(actor, input);
    if (result.errors) return noStore({ errors: result.errors }, 400);
    return noStore({ settings: result.settings });
  } catch (error) {
    console.error('PUT /api/settings error:', error);
    return noStore({ error: 'Could not update fuel settings' }, 500);
  }
}
