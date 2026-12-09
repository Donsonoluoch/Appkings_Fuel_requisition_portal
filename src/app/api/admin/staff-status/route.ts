import { NextRequest, NextResponse } from 'next/server';
import { verifySession, getStaffWithCredentialStatus, verifyCsrf } from '@/lib/auth';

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

    // Only Admin can view staff status
    if (session.staff.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only Admin can view staff status' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const staff = await getStaffWithCredentialStatus();

    return NextResponse.json(
      { staff },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Staff status error:', error);
    return NextResponse.json(
      { error: 'An error occurred' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}