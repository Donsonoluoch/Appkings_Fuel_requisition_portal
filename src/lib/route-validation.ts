import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import type { FuelSettings, TripType } from '@/types';
import { distanceKmFromMeters, calculateRecommendation } from './fuel-estimate';
import { getDistanceProvider, type ProviderPlace, type PlaceCandidate } from './distance-provider';
import { GeoapifyError, GeoapifyPlaceError } from './geoapify';

const TOKEN_LIFETIME_MS = 15 * 60 * 1000;
const Decimal = Prisma.Decimal;

export class RouteConfirmationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouteConfirmationError';
  }
}

export class RouteConfirmationConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RouteConfirmationConfigurationError';
  }
}

export interface RouteConfirmation {
  id: string;
  actorId: string;
  from: { label: string; placeId: string; lat: number; lon: number; resultType: string; placeToken: string };
  to: { label: string; placeId: string; lat: number; lon: number; resultType: string; placeToken: string };
  tripType: TripType;
  baseDistanceMeters: string;
  totalDistanceMeters: string;
  provider: 'GEOAPIFY';
  routeResultSource: 'ROUTING_API';
  distanceVerifiedAt: string;
  settingsUpdatedAt: string;
  expiresAt: number;
}

export interface PreparedRoute {
  token: string;
  confirmation: RouteConfirmation;
  baseDistanceKm: string;
  distanceKm: string;
  recommendedLitres: string;
}

function getTokenSecret(): string {
  const secret = process.env.ROUTE_CONFIRMATION_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new RouteConfirmationConfigurationError(
      'Route confirmation is not configured. Set ROUTE_CONFIRMATION_SECRET to a random secret of at least 32 characters.'
    );
  }
  return secret;
}

function signPayload(payload: string): string {
  return createHmac('sha256', getTokenSecret()).update(payload).digest('base64url');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseConfirmation(value: unknown): RouteConfirmation | null {
  if (!isRecord(value)
    || value.v !== 1
    || typeof value.id !== 'string'
    || typeof value.actorId !== 'string'
    || !isRecord(value.from)
    || !isRecord(value.to)
    || typeof value.from.label !== 'string'
    || typeof value.from.placeId !== 'string'
    || typeof value.from.lat !== 'number'
    || typeof value.from.lon !== 'number'
    || typeof value.from.resultType !== 'string'
    || typeof value.from.placeToken !== 'string'
    || typeof value.to.label !== 'string'
    || typeof value.to.placeId !== 'string'
    || typeof value.to.lat !== 'number'
    || typeof value.to.lon !== 'number'
    || typeof value.to.resultType !== 'string'
    || typeof value.to.placeToken !== 'string'
    || (value.tripType !== 'ONE_WAY' && value.tripType !== 'ROUND_TRIP')
    || typeof value.baseDistanceMeters !== 'string'
    || typeof value.totalDistanceMeters !== 'string'
    || value.provider !== 'GEOAPIFY'
    || value.routeResultSource !== 'ROUTING_API'
    || typeof value.distanceVerifiedAt !== 'string'
    || typeof value.settingsUpdatedAt !== 'string'
    || typeof value.expiresAt !== 'number'
  ) return null;

  return {
    id: value.id,
    actorId: value.actorId,
    from: {
      label: value.from.label,
      placeId: value.from.placeId,
      lat: value.from.lat,
      lon: value.from.lon,
      resultType: value.from.resultType,
      placeToken: value.from.placeToken,
    },
    to: {
      label: value.to.label,
      placeId: value.to.placeId,
      lat: value.to.lat,
      lon: value.to.lon,
      resultType: value.to.resultType,
      placeToken: value.to.placeToken,
    },
    tripType: value.tripType,
    baseDistanceMeters: value.baseDistanceMeters,
    totalDistanceMeters: value.totalDistanceMeters,
    provider: value.provider,
    routeResultSource: value.routeResultSource,
    distanceVerifiedAt: value.distanceVerifiedAt,
    settingsUpdatedAt: value.settingsUpdatedAt,
    expiresAt: value.expiresAt,
  };
}

export function issueRouteConfirmation(confirmation: Omit<RouteConfirmation, 'id' | 'expiresAt'>): string {
  const payload = Buffer.from(JSON.stringify({
    v: 1,
    ...confirmation,
    id: randomUUID(),
    expiresAt: Date.now() + TOKEN_LIFETIME_MS,
  })).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

export function renewRouteConfirmation(
  confirmation: RouteConfirmation,
  settingsUpdatedAt: string
): string {
  const { id: _id, expiresAt: _expiresAt, ...rest } = confirmation;
  return issueRouteConfirmation({ ...rest, settingsUpdatedAt });
}

export function verifyRouteConfirmation(token: string, actorId: string): RouteConfirmation {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) {
    throw new RouteConfirmationError('The route confirmation is invalid. Verify the locations again.');
  }

  const expected = Buffer.from(signPayload(payload));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    throw new RouteConfirmationError('The route confirmation is invalid. Verify the locations again.');
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    throw new RouteConfirmationError('The route confirmation is invalid. Verify the locations again.');
  }
  const confirmation = parseConfirmation(decoded);
  if (!confirmation || confirmation.actorId !== actorId) {
    throw new RouteConfirmationError('The route confirmation is invalid. Verify the locations again.');
  }
  if (confirmation.expiresAt <= Date.now()) {
    throw new RouteConfirmationError('The route confirmation has expired. Verify the locations again.');
  }
  return confirmation;
}

function normalizeLabel(label: string): string {
  return label.normalize('NFKC').trim().toLocaleLowerCase('en').replace(/\s+/g, ' ');
}

function distanceBetweenMeters(from: ProviderPlace, to: ProviderPlace): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.lat - from.lat);
  const longitudeDelta = radians(to.lon - from.lon);
  const fromLatitude = radians(from.lat);
  const toLatitude = radians(to.lat);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function assertDistinctPlaces(
  from: ProviderPlace,
  to: ProviderPlace,
  radiusMeters: number
): void {
  if (from.placeId === to.placeId || normalizeLabel(from.label) === normalizeLabel(to.label)) {
    throw new GeoapifyPlaceError('SAME_PLACE');
  }
  if (distanceBetweenMeters(from, to) <= radiusMeters) {
    throw new GeoapifyPlaceError('TOO_CLOSE');
  }
}

function assertPrecisePlace(place: ProviderPlace, allowSuburbs: boolean): void {
  const precision = getDistanceProvider().classifyPlace(place, allowSuburbs);
  if (precision !== 'PRECISE') {
    throw new GeoapifyPlaceError('AREA_TYPE');
  }
}

function validateRouteDistance(distanceMeters: string, settings: FuelSettings): Prisma.Decimal {
  const exactDistanceKm = new Decimal(distanceMeters).div(1000);
  if (!exactDistanceKm.isFinite() || exactDistanceKm.lte(0)) {
    throw new GeoapifyPlaceError('NO_ROUTE');
  }
  if (exactDistanceKm.lt(new Decimal(settings.minTripKm))) {
    throw new GeoapifyPlaceError('TOO_CLOSE');
  }
  if (exactDistanceKm.gt(new Decimal(settings.maxKm))) {
    throw new GeoapifyPlaceError('This trip is longer than the allowed limit. Please contact the Admin.');
  }
  return distanceKmFromMeters(distanceMeters);
}

function assertRecommendationWithinTank(distanceKm: Prisma.Decimal, settings: FuelSettings): Prisma.Decimal {
  const recommendation = calculateRecommendation(distanceKm, settings);
  if (recommendation.gt(new Decimal(settings.maxTankLitres))) {
    throw new GeoapifyPlaceError(
      'This trip needs more than one tank. Please submit two requests or ask the Admin.'
    );
  }
  return recommendation;
}

export function estimateFromConfirmation(
  confirmation: RouteConfirmation,
  settings: FuelSettings
): {
  baseDistanceKm: string;
  distanceKm: string;
  recommendedLitres: string;
} {
  const exactDistance = validateRouteDistance(confirmation.totalDistanceMeters, settings);
  const distanceKm = distanceKmFromMeters(confirmation.totalDistanceMeters);
  const baseDistanceKm = distanceKmFromMeters(confirmation.baseDistanceMeters);
  const recommendedLitres = assertRecommendationWithinTank(exactDistance, settings);
  return {
    baseDistanceKm: baseDistanceKm.toFixed(2),
    distanceKm: distanceKm.toFixed(2),
    recommendedLitres: recommendedLitres.toFixed(1),
  };
}

function decodeTokenPayload(token: string): { exp: number } | null {
  try {
    const [data] = token.split('.');
    if (!data) return null;
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    return { exp: payload.exp };
  } catch {
    return null;
  }
}

export async function prepareRouteConfirmation(
  actorId: string,
  fromPlaceToken: string,
  toPlaceToken: string,
  tripType: TripType,
  settings: FuelSettings
): Promise<PreparedRoute> {
  if (!fromPlaceToken) throw new GeoapifyPlaceError('MISSING_FROM_TOKEN');
  if (!toPlaceToken) throw new GeoapifyPlaceError('MISSING_TO_TOKEN');
  if (fromPlaceToken.length > 500 || toPlaceToken.length > 500) {
    throw new GeoapifyPlaceError('Please choose a place from the suggestions.');
  }
  if (tripType !== 'ONE_WAY' && tripType !== 'ROUND_TRIP') {
    throw new GeoapifyPlaceError('Choose one way or round trip.');
  }

  // Check token expiration before verification
  const now = Date.now();
  const fromPayload = decodeTokenPayload(fromPlaceToken);
  const toPayload = decodeTokenPayload(toPlaceToken);
  if (fromPayload && fromPayload.exp <= now) throw new GeoapifyPlaceError('EXPIRED');
  if (toPayload && toPayload.exp <= now) throw new GeoapifyPlaceError('EXPIRED');

  const provider = getDistanceProvider();

  // Verify signed tokens instead of re-querying the provider
  const from = provider.verifyPlaceToken(fromPlaceToken, actorId) ?? null!;
  const to = provider.verifyPlaceToken(toPlaceToken, actorId) ?? null!;

  if (!from || !to) {
    throw new GeoapifyPlaceError('TOKEN_INVALID');
  }

  assertPrecisePlace(from, settings.allowSuburbs);
  assertPrecisePlace(to, settings.allowSuburbs);
  assertDistinctPlaces(from, to, settings.samePlaceRadiusMeters);

  let baseDistanceMeters: string;
  let totalDistanceMeters: string;
  try {
    baseDistanceMeters = await provider.routeDistanceMeters([from, to]);
    totalDistanceMeters = tripType === 'ROUND_TRIP'
      ? await provider.routeDistanceMeters([from, to, from])
      : baseDistanceMeters;
  } catch (error) {
    if (error instanceof GeoapifyError) {
      // Routing-specific error codes that indicate provider/transient issues
      const transientRoutingCodes = ['ROUTING_HTTP_401', 'ROUTING_HTTP_429', 'ROUTING_HTTP_400', 'ROUTING_NO_FEATURES', 'ROUTING_BAD_SHAPE', 'TIMEOUT'];
      if (transientRoutingCodes.some(code => error.message === code)) {
        throw new GeoapifyPlaceError('ROUTING_FAILED');
      }
      // Coordinate order error - specific user-facing message
      if (error.message === 'ROUTING_COORDINATE_ORDER') {
        throw new GeoapifyPlaceError('We could not find a road near one of these places. Please choose a nearby town or a specific landmark.');
      }
      // Other Geoapify errors (like NO_ROUTE from validateRouteDistance)
      throw new GeoapifyPlaceError('NO_ROUTE');
    }
    if (error instanceof GeoapifyPlaceError) {
      throw error;
    }
    throw new GeoapifyPlaceError('ROUTING_FAILED');
  }

  const exactDistance = validateRouteDistance(totalDistanceMeters, settings);
  const recommendation = assertRecommendationWithinTank(exactDistance, settings);
  const distanceVerifiedAt = new Date().toISOString();
  const confirmationData = {
    actorId,
    from: { label: from.label, placeId: from.placeId, lat: from.lat, lon: from.lon, resultType: from.resultType, placeToken: fromPlaceToken },
    to: { label: to.label, placeId: to.placeId, lat: to.lat, lon: to.lon, resultType: to.resultType, placeToken: toPlaceToken },
    tripType,
    baseDistanceMeters,
    totalDistanceMeters,
    provider: 'GEOAPIFY' as const,
    routeResultSource: 'ROUTING_API' as const,
    distanceVerifiedAt,
    settingsUpdatedAt: settings.updatedAt,
  };
  const token = issueRouteConfirmation(confirmationData);
  const confirmation = verifyRouteConfirmation(token, actorId);

  return {
    token,
    confirmation,
    baseDistanceKm: distanceKmFromMeters(baseDistanceMeters).toFixed(2),
    distanceKm: distanceKmFromMeters(totalDistanceMeters).toFixed(2),
    recommendedLitres: recommendation.toFixed(1),
  };
}
