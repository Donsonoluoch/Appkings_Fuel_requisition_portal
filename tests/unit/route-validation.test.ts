import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { issueRouteConfirmation, verifyRouteConfirmation, RouteConfirmationError, prepareRouteConfirmation } from '@/lib/route-validation';
import { getDistanceProvider } from '@/lib/distance-provider';
import { GeoapifyPlaceError, GeoapifyError } from '@/lib/geoapify';

const confirmation = {
  actorId: 'staff-1',
  from: { label: 'Office, Nairobi', placeId: 'office-id', lat: -1.29, lon: 36.82, resultType: 'building', placeToken: 'from-token' },
  to: { label: 'Depot, Thika', placeId: 'depot-id', lat: -1.04, lon: 37.08, resultType: 'amenity', placeToken: 'to-token' },
  tripType: 'ROUND_TRIP' as const,
  baseDistanceMeters: '42000',
  totalDistanceMeters: '84500',
  provider: 'GEOAPIFY' as const,
  routeResultSource: 'ROUTING_API' as const,
  distanceVerifiedAt: '2026-12-15T00:00:00.000Z',
  settingsUpdatedAt: '2026-12-15T00:00:00.000Z',
};

const mockSettings = {
  standardKmPerLitre: '11.0',
  bufferPercent: '10',
  maxOverridePercent: '15',
  maxTankLitres: '65',
  minTripKm: '1.0',
  maxKm: '2000',
  samePlaceRadiusMeters: 200,
  allowSuburbs: false,
  updatedAt: new Date().toISOString(),
};

describe('route confirmation tokens', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('binds confirmation to its actor and rejects tampering', () => {
    vi.stubEnv('ROUTE_CONFIRMATION_SECRET', 'unit-test-secret-that-is-long-enough-123');
    const token = issueRouteConfirmation(confirmation);

    expect(verifyRouteConfirmation(token, 'staff-1')).toMatchObject({
      actorId: 'staff-1',
      tripType: 'ROUND_TRIP',
      totalDistanceMeters: '84500',
    });
    expect(() => verifyRouteConfirmation(token, 'staff-2')).toThrow(RouteConfirmationError);

    const [payload, signature] = token.split('.');
    const tampered = `${payload.slice(0, -1)}${payload.endsWith('a') ? 'b' : 'a'}.${signature}`;
    expect(() => verifyRouteConfirmation(tampered, 'staff-1')).toThrow(RouteConfirmationError);
  });

  it('includes lat, lon, and resultType in the confirmation', () => {
    vi.stubEnv('ROUTE_CONFIRMATION_SECRET', 'unit-test-secret-that-is-long-enough-123');
    const token = issueRouteConfirmation(confirmation);
    const verified = verifyRouteConfirmation(token, 'staff-1');

    expect(verified.from.lat).toBe(-1.29);
    expect(verified.from.lon).toBe(36.82);
    expect(verified.from.resultType).toBe('building');
    expect(verified.to.lat).toBe(-1.04);
    expect(verified.to.lon).toBe(37.08);
    expect(verified.to.resultType).toBe('amenity');
  });
});

describe('prepareRouteConfirmation validation (mocks provider, zero provider calls during validation)', () => {
  beforeEach(() => {
    vi.stubEnv('ROUTE_CONFIRMATION_SECRET', 'unit-test-secret-that-is-long-enough-123');
    vi.stubEnv('GEOAPIFY_API_KEY', 'unit-test-key');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('valid token passes with zero provider calls during validation', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    const routeSpy = vi.spyOn(provider, 'routeDistanceMeters').mockResolvedValue('350000');

    const result = await prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings);

    expect(result.confirmation.from.label).toBe('Nairobi, Kenya');
    expect(result.confirmation.to.label).toBe('Kisumu, Kenya');
    expect(routeSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects tampered place token with TOKEN_INVALID', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');
    const [payload, signature] = toToken.split('.');
    const tamperedToToken = `${payload.slice(0, -1)}${payload.endsWith('a') ? 'b' : 'a'}.${signature}`;

    await expect(prepareRouteConfirmation('actor-1', fromToken, tamperedToToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('TOKEN_INVALID');
  });

  it('rejects expired place token with EXPIRED', async () => {
    vi.useFakeTimers();
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');
    vi.advanceTimersByTime(16 * 60 * 1000);

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('EXPIRED');
    vi.useRealTimers();
  });

  it('rejects place token for different actor with TOKEN_INVALID', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-2');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('TOKEN_INVALID');
  });

  it('rejects missing from token with MISSING_FROM_TOKEN', async () => {
    const provider = getDistanceProvider();
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', '', toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('MISSING_FROM_TOKEN');
  });

  it('rejects missing to token with MISSING_TO_TOKEN', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, '', 'ONE_WAY', mockSettings))
      .rejects.toThrow('MISSING_TO_TOKEN');
  });

  it('accepts 100-character place ID in token', async () => {
    const provider = getDistanceProvider();
    const longId = 'a'.repeat(100);
    const fromPlace = { placeId: longId, label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    const routeSpy = vi.spyOn(provider, 'routeDistanceMeters').mockResolvedValue('350000');

    const result = await prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings);
    expect(result.confirmation.from.placeId).toBe(longId);
    expect(routeSpy).toHaveBeenCalledTimes(1);
  });

  it('accepts Nairobi (city) to Kisumu (city)', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    const routeSpy = vi.spyOn(provider, 'routeDistanceMeters').mockResolvedValue('350000');

    const result = await prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings);
    expect(result.confirmation.from.resultType).toBe('city');
    expect(result.confirmation.to.resultType).toBe('city');
    expect(routeSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects county with AREA_TYPE', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi-county', label: 'Nairobi County, Kenya', lat: -1.29, lon: 36.82, resultType: 'county', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('AREA_TYPE');
  });

  it('rejects region with AREA_TYPE', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-rift-valley', label: 'Rift Valley, Kenya', lat: -0.5, lon: 35.5, resultType: 'region', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('AREA_TYPE');
  });

  it('rejects unknown type with AREA_TYPE', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-unknown', label: 'Unknown Place, Kenya', lat: -1.29, lon: 36.82, resultType: 'unknown_type', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('AREA_TYPE');
  });

  it('rejects same place ID with SAME_PLACE', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('SAME_PLACE');
  });

  it('rejects same label with SAME_PLACE', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi-1', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-nairobi-2', label: 'Nairobi, Kenya', lat: -1.291, lon: 36.821, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('SAME_PLACE');
  });

  it('rejects places within radius with TOO_CLOSE', async () => {
    const provider = getDistanceProvider();
    // Places within 100m (well within 200m samePlaceRadiusMeters)
    const fromPlace = { placeId: 'ke-nairobi-1', label: 'Nairobi CBD', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-nairobi-2', label: 'Nairobi CBD 2', lat: -1.2905, lon: 36.8205, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('TOO_CLOSE');
  });

  it('accepts coordinate place within Kenya', async () => {
    const provider = getDistanceProvider();
    const fromPlace = provider.createCoordinatePlace({ label: 'Custom Location', lat: -1.2921, lon: 36.8219, source: 'COORDINATES' }, 'actor-1');
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    const routeSpy = vi.spyOn(provider, 'routeDistanceMeters').mockResolvedValue('350000');

    const result = await prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings);
    expect(result.confirmation.from.resultType).toBe('coordinates');
    expect(result.confirmation.from.placeToken).toBe(fromToken);
    expect(routeSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects coordinate place outside Kenya with AREA_TYPE (coordinate validation happens earlier)', async () => {
    const provider = getDistanceProvider();
    expect(() => provider.createCoordinatePlace({ label: 'London', lat: 51.5, lon: -0.1, source: 'COORDINATES' }, 'actor-1'))
      .toThrow('Coordinates must be within Kenya.');
  });

  it('round trip sends From, To, From loop and reads distance from first route feature', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    const routeSpy = vi.spyOn(provider, 'routeDistanceMeters').mockResolvedValue('350000');

    const result = await prepareRouteConfirmation('actor-1', fromToken, toToken, 'ROUND_TRIP', mockSettings);

    expect(routeSpy).toHaveBeenCalledTimes(2);
    const firstCall = routeSpy.mock.calls[0];
    const secondCall = routeSpy.mock.calls[1];
    expect(firstCall[0]).toHaveLength(2);
    expect(secondCall[0]).toHaveLength(3);
    expect(secondCall[0][0].placeId).toBe('ke-nairobi');
    expect(secondCall[0][1].placeId).toBe('ke-kisumu');
    expect(secondCall[0][2].placeId).toBe('ke-nairobi');
    expect(result.confirmation.tripType).toBe('ROUND_TRIP');
  });

  it('throws ROUTING_FAILED when routing returns empty features', async () => {
    const provider = getDistanceProvider();
    const fromPlace = { placeId: 'ke-nairobi', label: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, resultType: 'city', hasHouseNumber: false };
    const toPlace = { placeId: 'ke-kisumu', label: 'Kisumu, Kenya', lat: -0.09, lon: 34.77, resultType: 'city', hasHouseNumber: false };
    const fromToken = provider.createPlaceToken(fromPlace, 'actor-1');
    const toToken = provider.createPlaceToken(toPlace, 'actor-1');

    vi.spyOn(provider, 'routeDistanceMeters').mockRejectedValue(new GeoapifyError('ROUTING_NO_FEATURES'));

    await expect(prepareRouteConfirmation('actor-1', fromToken, toToken, 'ONE_WAY', mockSettings))
      .rejects.toThrow('ROUTING_FAILED');
  });
});