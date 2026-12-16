import { describe, expect, it } from 'vitest';
import { Prisma } from '@/generated/prisma/client';
import { calculateRecommendation, estimateRequestedFuel, FuelEstimateValidationError } from '@/lib/fuel-estimate';
import type { FuelSettings } from '@/types';

const settings: FuelSettings = {
  standardKmPerLitre: '11',
  bufferPercent: '10',
  maxOverridePercent: '15',
  maxTankLitres: '65',
  minTripKm: '1',
  maxKm: '2000',
  samePlaceRadiusMeters: 200,
  allowSuburbs: false,
  updatedAt: '2026-12-15T00:00:00.000Z',
};

describe('fuel estimate calculations', () => {
  it('rounds recommendations up to the next tenth of a litre', () => {
    expect(calculateRecommendation(new Prisma.Decimal('11.01'), settings).toFixed(1)).toBe('1.2');
  });

  it('allows the exact variance boundary and requires a reason above it', () => {
    const distance = new Prisma.Decimal('110');
    expect(estimateRequestedFuel(distance, settings, '12.65', '').varianceStatus).toBe('WITHIN_ALLOWANCE');
    expect(() => estimateRequestedFuel(distance, settings, '12.66', 'short'))
      .toThrow(FuelEstimateValidationError);
    expect(estimateRequestedFuel(distance, settings, '12.66', 'Unexpected route conditions').varianceStatus)
      .toBe('HIGH_VARIANCE');
  });
});
