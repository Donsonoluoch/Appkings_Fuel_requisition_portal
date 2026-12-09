import { NextRequest, NextResponse } from 'next/server';
import { verifySession, changePassword, verifyCsrf } from '@/lib/auth';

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

    // Get CSRF token from header
    const csrfToken = request.headers.get('X-CSRF-Token');
    if (!csrfToken || !await verifyCsrf(session.sessionHash, csrfToken)) {
      return NextResponse.json(
        { error: 'Invalid CSRF token' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Check Origin header
    const origin = request.headers.get('origin');
    const host = request.headers.get('host');
    if (origin && host && !origin.includes(host)) {
      return NextResponse.json(
        { error: 'Invalid origin' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const body = await request.json();
    const { currentPassword, newPassword } = body as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { error: 'Current password and new password are required' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await changePassword(
      session.staff.id,
      { currentPassword, newPassword },
      csrfToken,
      session.sessionHash
    );

    return NextResponse.json(
      result.success ? { success: true } : { error: result.error },
      {
        status: result.status,
        headers: { 'Cache-Control': 'no-store' }
      }
    );
  } catch (error) {
    console.error('Password change error:', error);
    return NextResponse.json(
      { error: 'An error occurred during password change' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}