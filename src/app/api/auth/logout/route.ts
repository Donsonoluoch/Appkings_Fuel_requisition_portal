import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifySession, logout, sha256Hex } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('__Host-session')?.value;

    if (token) {
      const sessionHash = sha256Hex(token);
      await logout(sessionHash);
    }

    // Clear cookie
    cookieStore.delete('__Host-session');

    return NextResponse.json(
      { success: true },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Logout error:', error);
    return NextResponse.json(
      { error: 'An error occurred during logout' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}