import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';

export async function GET() {
  try {
    const { actor, store } = await getActorAndStore();
    if (!actor) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    return NextResponse.json({ staff: await store.listStaff(actor) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 403 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { actor, store } = await getActorAndStore();
    if (!actor) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const body = await request.json();

    if (body.action === 'create') {
      const now = new Date().toISOString();
      const staff = await store.addStaff(actor, {
        code: body.code,
        name: body.name,
        role: 'staff',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      return NextResponse.json({ staff }, { status: 201 });
    }

    if (body.action === 'rename') {
      const staff = await store.updateStaff(actor, body.staffId, { name: body.name });
      return NextResponse.json({ staff });
    }

    if (body.action === 'deactivate') {
      const staff = await store.updateStaff(actor, body.staffId, { isActive: false });
      return NextResponse.json({ staff });
    }

    if (body.action === 'activate') {
      const staff = await store.updateStaff(actor, body.staffId, { isActive: true });
      return NextResponse.json({ staff });
    }

    if (body.action === 'reset-credential') {
      const credential = await store.resetStaffCredential(actor, body.staffId);
      return NextResponse.json({ credential });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 403 });
  }
}
