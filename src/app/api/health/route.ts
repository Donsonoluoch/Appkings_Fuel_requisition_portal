import { NextResponse } from 'next/server';
import { prisma } from '@/lib/auth';

export async function GET() {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    const ms = Date.now() - start;
    return NextResponse.json({ ok: true, ms });
  } catch (error) {
    const ms = Date.now() - start;
    console.error('[DB_TIMEOUT] health check failed:', error);
    return NextResponse.json({ ok: false, ms }, { status: 503 });
  }
}