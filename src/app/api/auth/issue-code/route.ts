import { NextRequest, NextResponse } from 'next/server';
import { verifySession, issueActivationCode, verifyCsrf } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    // Verify session
    const session = await verifySession();
    if (!session) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Only Admin can issue codes
    if (session.staff.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only Admin can issue activation codes' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Get CSRF token from header
    const csrfToken = request.headers.get('X-CSRF-Token');
    if (!csrfToken || !await verifyCsrf(session.sessionHash, csrfToken)) {
      return NextResponse.json(
        { error: 'Invalid CSRF token' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const body = await request.json();
    const { staffId } = body as { staffId?: string };

    if (!staffId) {
      return NextResponse.json(
        { error: 'Staff ID is required' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await issueActivationCode(session.staff.id, staffId);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { code: result.code, expiresAt: result.expiresAt?.toISOString() },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Issue code error:', error);
    return NextResponse.json(
      { error: 'An error occurred while issuing activation code' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}