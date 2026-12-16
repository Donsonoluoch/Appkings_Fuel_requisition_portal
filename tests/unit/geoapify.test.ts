import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { geoapifyDistanceProvider } from '@/lib/geoapify';
import { GeoapifyPlaceError } from '@/lib/geoapify';

function geoapifyResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Geoapify distance provider', () => {
  beforeEach(() => {
    vi.stubEnv('GEOAPIFY_API_KEY', 'unit-test-key');
    vi.stubEnv('ROUTE_CONFIRMATION_SECRET', 'unit-test-secret-that-is-long-enough-123');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('limits autocomplete to Kenya and exposes only provider IDs and labels', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(geoapifyResponse({
      features: [
        { properties: { formatted: 'Nairobi, Kenya', lat: -1.29, lon: 36.82, place_id: 'ke-1', country_code: 'ke', result_type: 'city' } },
        { properties: { formatted: 'Nairobi, USA', lat: 41.5, lon: -87.5, place_id: 'us-1', country_code: 'us', result_type: 'city' } },
      ],
    }));

    await expect(geoapifyDistanceProvider.search('Nairobi', 'actor-1')).resolves.toEqual([
      { label: 'Nairobi, Kenya', placeId: 'ke-1', token: expect.any(String), resultType: 'city', lat: -1.29, lon: 36.82, hasHouseNumber: false },
    ]);

    const requestUrl = new URL(String(vi.mocked(fetch).mock.calls[0][0]));
    expect(requestUrl.searchParams.get('filter')).toBe('countrycode:ke');
    expect(requestUrl.searchParams.get('apiKey')).toBe('unit-test-key');
    expect(vi.mocked(fetch).mock.calls[0][1]?.cache).toBe('no-store');
  });

  it('returns 10 results (increased from 5)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(geoapifyResponse({
      features: Array.from({ length: 10 }, (_, i) => ({
        properties: {
          formatted: `Place ${i}, Kenya`,
          lat: -1.29 + i * 0.01,
          lon: 36.82 + i * 0.01,
          place_id: `ke-${i}`,
          country_code: 'ke',
          result_type: 'city',
        },
      })),
    }));

    const results = await geoapifyDistanceProvider.search('Nairobi', 'actor-1');
    expect(results.length).toBe(10);
  });

  it('resolves coordinates from Geoapify place details and routes verified places', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(geoapifyResponse({
        features: [{
          properties: {
            formatted: 'Office, Nairobi, Kenya',
            lat: -1.29,
            lon: 36.82,
            place_id: 'ke-office',
            country_code: 'ke',
            result_type: 'building',
          },
        }],
      }))
      .mockResolvedValueOnce(geoapifyResponse({
        features: [{
          properties: {
            formatted: 'Depot, Thika, Kenya',
            lat: -1.04,
            lon: 37.08,
            place_id: 'ke-depot',
            country_code: 'ke',
            result_type: 'amenity',
          },
        }],
      }))
      .mockResolvedValueOnce(geoapifyResponse({
        features: [{ properties: { distance: 15_234 } }],
      }));

    const from = await geoapifyDistanceProvider.resolve('ke-office');
    const to = await geoapifyDistanceProvider.resolve('ke-depot');
    await expect(geoapifyDistanceProvider.routeDistanceMeters([from, to])).resolves.toBe('15234');

    expect(new URL(String(fetchMock.mock.calls[0][0])).pathname).toBe('/v2/place-details');
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get('id')).toBe('ke-office');
    const routeUrl = new URL(String(fetchMock.mock.calls[2][0]));
    expect(routeUrl.pathname).toBe('/v1/routing');
    expect(routeUrl.searchParams.get('waypoints')).toBe('-1.29,36.82|-1.04,37.08');
  });

  it('rejects missing routes with ROUTING_NO_FEATURES', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(geoapifyResponse({ features: [] }));

    await expect(geoapifyDistanceProvider.routeDistanceMeters([
      { placeId: 'a', label: 'A', lat: -1.29, lon: 36.82, resultType: 'building', hasHouseNumber: false },
      { placeId: 'b', label: 'B', lat: -1.04, lon: 37.08, resultType: 'building', hasHouseNumber: false },
    ])).rejects.toThrow('ROUTING_NO_FEATURES');
  });

  it('creates and verifies place selection tokens', () => {
    const place = { placeId: 'ke-test', label: 'Test Place, Kenya', lat: -1.29, lon: 36.82, resultType: 'building', hasHouseNumber: false };
    const token = geoapifyDistanceProvider.createPlaceToken(place, 'actor-1');
    expect(token).toContain('.');

    const verified = geoapifyDistanceProvider.verifyPlaceToken(token, 'actor-1');
    expect(verified).not.toBeNull();
    expect(verified?.placeId).toBe('ke-test');
    expect(verified?.label).toBe('Test Place, Kenya');
    expect(verified?.lat).toBe(-1.29);
    expect(verified?.lon).toBe(36.82);
    expect(verified?.resultType).toBe('building');
  });

  it('rejects tampered place tokens', () => {
    const place = { placeId: 'ke-test', label: 'Test Place, Kenya', lat: -1.29, lon: 36.82, resultType: 'building', hasHouseNumber: false };
    const token = geoapifyDistanceProvider.createPlaceToken(place, 'actor-1');
    const [payload, signature] = token.split('.');
    const tampered = `${payload.slice(0, -1)}${payload.endsWith('a') ? 'b' : 'a'}.${signature}`;
    const verified = geoapifyDistanceProvider.verifyPlaceToken(tampered, 'actor-1');
    expect(verified).toBeNull();
  });

  it('rejects expired place tokens', () => {
    vi.useFakeTimers();
    const place = { placeId: 'ke-test', label: 'Test Place, Kenya', lat: -1.29, lon: 36.82, resultType: 'building', hasHouseNumber: false };
    const token = geoapifyDistanceProvider.createPlaceToken(place, 'actor-1');
    vi.advanceTimersByTime(16 * 60 * 1000); // Past 15 min expiry
    const verified = geoapifyDistanceProvider.verifyPlaceToken(token, 'actor-1');
    expect(verified).toBeNull();
    vi.useRealTimers();
  });

  it('rejects place tokens for different actors', () => {
    const place = { placeId: 'ke-test', label: 'Test Place, Kenya', lat: -1.29, lon: 36.82, resultType: 'building', hasHouseNumber: false };
    const token = geoapifyDistanceProvider.createPlaceToken(place, 'actor-1');
    const verified = geoapifyDistanceProvider.verifyPlaceToken(token, 'actor-2');
    expect(verified).toBeNull();
  });

  it('accepts 100-character place IDs', () => {
    const longId = 'a'.repeat(100);
    const place = { placeId: longId, label: 'Test Place, Kenya', lat: -1.29, lon: 36.82, resultType: 'building', hasHouseNumber: false };
    const token = geoapifyDistanceProvider.createPlaceToken(place, 'actor-1');
    const verified = geoapifyDistanceProvider.verifyPlaceToken(token, 'actor-1');
    expect(verified?.placeId).toBe(longId);
  });

  it('creates coordinate places within Kenya bounding box', () => {
    const input = { label: 'Custom Location', lat: -1.2921, lon: 36.8219, source: 'COORDINATES' as const };
    const place = geoapifyDistanceProvider.createCoordinatePlace(input, 'actor-1');
    expect(place.placeId).toContain('coord-');
    expect(place.lat).toBe(-1.2921);
    expect(place.lon).toBe(36.8219);
    expect(place.resultType).toBe('coordinates');
  });

  it('rejects coordinate places outside Kenya bounding box', () => {
    const input = { label: 'Outside Kenya', lat: 51.5, lon: -0.1, source: 'COORDINATES' as const }; // London
    expect(() => geoapifyDistanceProvider.createCoordinatePlace(input, 'actor-1'))
      .toThrow(GeoapifyPlaceError);
  });

  describe('place type classification (town/city accepted, county/region/country rejected)', () => {
    const settings = {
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

    const acceptedTypes = [
      'address', 'building', 'amenity', 'commercial', 'craft', 'education',
      'healthcare', 'historic', 'house', 'industrial', 'leisure', 'landmark',
      'man_made', 'office', 'railway', 'shop', 'sport', 'tourism',
      'street', 'suburb', 'village', 'town', 'city',
    ];

    for (const type of acceptedTypes) {
      it(`accepts ${type} as a valid place type`, () => {
        const place = { placeId: `ke-${type}`, label: `${type} test`, lat: -1.29, lon: 36.82, resultType: type, hasHouseNumber: false };
        const precision = geoapifyDistanceProvider.classifyPlace(place, false);
        if (type === 'street') {
          expect(precision).toBe('AREA');
        } else {
          expect(precision).toBe('PRECISE');
        }
      });
    }

    const rejectedTypes = ['county', 'state', 'region', 'country', 'locality', 'district', 'postcode', 'neighbourhood'];

    for (const type of rejectedTypes) {
      it(`rejects ${type} as an invalid place type`, () => {
        const place = { placeId: `ke-${type}`, label: `${type} test`, lat: -1.29, lon: 36.82, resultType: type, hasHouseNumber: false };
        const precision = geoapifyDistanceProvider.classifyPlace(place, false);
        expect(precision).not.toBe('PRECISE');
      });
    }
  });
});