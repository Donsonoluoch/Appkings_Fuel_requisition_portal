import { NextRequest, NextResponse } from 'next/server';
import { activate } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { payrollNumber, code, newPassword } = body as {
      payrollNumber?: string;
      code?: string;
      newPassword?: string;
    };

    if (!payrollNumber || !code || !newPassword) {
      return NextResponse.json(
        { error: 'Payroll number, activation code, and new password are required' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Get client IP
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      ?? request.headers.get('x-real-ip')
      ?? 'unknown';

    const result = await activate({ payrollNumber, code, newPassword }, ip);

    const response = NextResponse.json(
      result.success ? { ...result.result } : { error: result.error },
      {
        status: result.status,
        headers: { 'Cache-Control': 'no-store' }
      }
    );

    return response;
  } catch (error) {
    console.error('Activation error:', error);
    return NextResponse.json(
      { error: 'An error occurred during activation' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}