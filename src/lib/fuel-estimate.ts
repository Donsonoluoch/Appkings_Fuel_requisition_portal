import { Prisma } from '@/generated/prisma/client';
import type { FuelSettings, VarianceStatus } from '@/types';

const Decimal = Prisma.Decimal;

export class FuelEstimateValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FuelEstimateValidationError';
  }
}

export interface FuelEstimate {
  distanceKm: Prisma.Decimal;
  recommendedLitres: Prisma.Decimal;
  requestedLitres: Prisma.Decimal;
  variancePercent: Prisma.Decimal;
  varianceStatus: VarianceStatus;
  justificationNote?: string;
}

export function distanceKmFromMeters(distanceMeters: string): Prisma.Decimal {
  return new Decimal(distanceMeters).div(1000).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function calculateRecommendation(
  distanceKm: Prisma.Decimal,
  settings: FuelSettings
): Prisma.Decimal {
  const rate = new Decimal(settings.standardKmPerLitre);
  const bufferMultiplier = new Decimal(1).plus(new Decimal(settings.bufferPercent).div(100));
  const unrounded = distanceKm.div(rate).mul(bufferMultiplier);
  return unrounded.mul(10).ceil().div(10);
}

export function estimateRequestedFuel(
  distanceKm: Prisma.Decimal,
  settings: FuelSettings,
  requestedLitresValue: string,
  justificationValue: string
): FuelEstimate {
  if (!/^\d+(?:\.\d{1,2})?$/.test(requestedLitresValue)) {
    throw new FuelEstimateValidationError('Enter requested litres as a positive amount with at most 2 decimal places.');
  }

  const requestedLitres = new Decimal(requestedLitresValue);
  const maxTankLitres = new Decimal(settings.maxTankLitres);
  if (!requestedLitres.isFinite() || requestedLitres.lte(0) || requestedLitres.gt(maxTankLitres)) {
    throw new FuelEstimateValidationError(`Requested litres must be positive and no more than ${maxTankLitres.toString()} L.`);
  }

  const recommendedLitres = calculateRecommendation(distanceKm, settings);
  const variancePercent = requestedLitres
    .minus(recommendedLitres)
    .div(recommendedLitres)
    .mul(100);
  const maxOverridePercent = new Decimal(settings.maxOverridePercent);
  const varianceStatus: VarianceStatus = requestedLitres.lte(recommendedLitres)
    ? 'STANDARD'
    : variancePercent.gt(maxOverridePercent)
      ? 'HIGH_VARIANCE'
      : 'WITHIN_ALLOWANCE';

  const justificationNote = justificationValue.trim();
  if (varianceStatus === 'HIGH_VARIANCE' && (justificationNote.length < 10 || justificationNote.length > 300)) {
    throw new FuelEstimateValidationError(
      `Your request is more than ${maxOverridePercent.toString()}% above the recommended amount. Please explain why (10-300 characters).`
    );
  }

  return {
    distanceKm,
    recommendedLitres,
    requestedLitres,
    variancePercent: variancePercent.toDecimalPlaces(1, Decimal.ROUND_HALF_UP),
    varianceStatus,
    justificationNote: justificationNote || undefined,
  };
}

export function isReleaseAboveAllowance(
  releasedLitresValue: string,
  recommendedLitresValue: string | undefined,
  maxOverridePercentValue: string | undefined
): boolean {
  if (!releasedLitresValue || !recommendedLitresValue || !maxOverridePercentValue) return false;
  const released = new Decimal(releasedLitresValue);
  const threshold = new Decimal(recommendedLitresValue)
    .mul(new Decimal(1).plus(new Decimal(maxOverridePercentValue).div(100)));
  return released.gt(threshold);
}

export function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function formatLitres(litres: number): string {
  return `${litres.toFixed(1)} L`;
}
