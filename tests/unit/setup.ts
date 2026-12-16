// Vitest setup file
import { beforeEach, afterEach, vi } from 'vitest';

// Mock Prisma Client BEFORE any imports that use it
vi.mock('@/generated/prisma/client', () => {
  class Decimal {
    constructor(public value: string | number) {}
    toString() { return String(this.value); }
    toNumber() { return Number(this.value); }
    private num(other: Decimal | string | number): number {
      return Number(other instanceof Decimal ? other.value : other);
    }
    plus(other: Decimal | string | number) { return new Decimal(this.num(this) + this.num(other)); }
    minus(other: Decimal | string | number) { return new Decimal(this.num(this) - this.num(other)); }
    times(other: Decimal | string | number) { return new Decimal(this.num(this) * this.num(other)); }
    mul(other: Decimal | string | number) { return new Decimal(this.num(this) * this.num(other)); }
    div(other: Decimal | string | number) { return new Decimal(Math.round((this.num(this) / this.num(other)) * 1e10) / 1e10); }
    abs() { return new Decimal(Math.abs(this.num(this))); }
    lt(other: Decimal | string | number) { return this.num(this) < this.num(other); }
    lte(other: Decimal | string | number) { return this.num(this) <= this.num(other); }
    gt(other: Decimal | string | number) { return this.num(this) > this.num(other); }
    gte(other: Decimal | string | number) { return this.num(this) >= this.num(other); }
    equals(other: Decimal | string | number) { return this.num(this) === this.num(other); }
    toDecimalPlaces(places: number, rounding?: string) { return this; }
    ceil() { return new Decimal(Math.ceil(this.num(this))); }
    isFinite() { return Number.isFinite(this.num(this)); }
    toFixed(places?: number) { return Number(this.num(this)).toFixed(places); }
    static ROUND_HALF_UP = 'half_up';
    static Decimal = Decimal;
  }

  const mockPrisma = {
    staff: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    credential: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      upsert: vi.fn(),
    },
    session: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    authThrottle: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    auditEvent: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    fuelRequest: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    appSetting: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(async (fn) => fn(mockPrisma)),
    $disconnect: vi.fn(),
    $connect: vi.fn(),
  };

  return {
    Prisma: { Decimal, TransactionIsolationLevel: { Serializable: 'serializable' } },
    PrismaClient: vi.fn(() => mockPrisma),
  };
});

// Reset any global state before each test
beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Mock environment variables for testing
process.env.APP_MODE = 'test';
process.env.E2E_NOW = new Date('2026-01-05T12:00:00.000Z').toISOString();