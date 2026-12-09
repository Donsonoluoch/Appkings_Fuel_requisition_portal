import { NextRequest, NextResponse } from 'next/server';
import { login } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { payrollNumber, password } = body as { payrollNumber?: string; password?: string };

    if (!payrollNumber || !password) {
      return NextResponse.json(
        { error: 'Payroll number and password are required' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Get client IP
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      ?? request.headers.get('x-real-ip')
      ?? 'unknown';

    const result = await login({ payrollNumber, password }, ip);

    const response = NextResponse.json(
      result.success ? { ...result.result } : { error: result.error },
      {
        status: result.status,
        headers: { 'Cache-Control': 'no-store' }
      }
    );

    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'An error occurred during login' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}