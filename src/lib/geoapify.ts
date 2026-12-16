import type { GeoapifyPlace } from '@/types';
import type { DistanceProvider, PlacePrecision, ProviderPlace, PlaceCandidate } from './distance-provider';
import { createHmac, timingSafeEqual } from 'node:crypto';

export class GeoapifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeoapifyError';
  }
}

export class GeoapifyPlaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeoapifyPlaceError';
  }
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
// function hasDistanceProp(feature: JsonRecord): feature is JsonRecord & { distance: unknown } {
//   return typeof feature.distance === "number" || typeof feature.distance === "string";
// }

function extractDistance(feature: JsonRecord): string | number | undefined {
  const topLevel = feature.distance;
  if (typeof topLevel === 'number' || typeof topLevel === 'string') {
    return topLevel;
  }

  const properties = feature.properties;
  if (isRecord(properties)) {
    const nested = properties.distance;
    if (typeof nested === 'number' || typeof nested === 'string') {
      return nested;
    }
  }

  return undefined;
}
function getApiKey(): string {
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (!key) throw new GeoapifyError('Geoapify server API key is not configured.');
  return key;
}

function getSelectionSecret(): string {
  const secret = process.env.ROUTE_CONFIRMATION_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new GeoapifyError('Route confirmation secret not configured for place selection tokens.');
  }
  return secret;
}

interface PlaceSelectionTokenPayload {
  v: 1;
  provider: 'GEOAPIFY';
  placeId: string;
  label: string;
  lat: number;
  lon: number;
  resultType: string;
  actorId: string;
  exp: number;
}

function signPlaceToken(payload: PlaceSelectionTokenPayload): string {
  const secret = getSelectionSecret();
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${signature}`;
}

function verifyPlaceToken(token: string, actorId: string): PlaceSelectionTokenPayload | null {
  const [data, signature] = token.split('.');
  if (!data || !signature || token.split('.').length !== 2) return null;

  const expected = Buffer.from(createHmac('sha256', getSelectionSecret()).update(data).digest('base64url'));
  const provided = Buffer.from(signature);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;

  let payload: PlaceSelectionTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (payload.v !== 1 || payload.provider !== 'GEOAPIFY' || payload.actorId !== actorId) return null;
  if (payload.exp <= Date.now()) return null;

  return payload;
}

function createPlaceToken(place: ProviderPlace, actorId: string): string {
  return signPlaceToken({
    v: 1,
    provider: 'GEOAPIFY',
    placeId: place.placeId,
    label: place.label,
    lat: place.lat,
    lon: place.lon,
    resultType: place.resultType,
    actorId,
    exp: Date.now() + 15 * 60 * 1000, // 15 minutes
  });
}

async function getGeoapifyJson(url: URL): Promise<JsonRecord> {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new GeoapifyError('Geoapify request timed out. Please try again.');
    }
    throw new GeoapifyError('Geoapify could not be reached. Please try again.');
  }

  if (response.status === 401 || response.status === 403) {
    throw new GeoapifyError('Geoapify rejected the server API key. Check the server environment configuration.');
  }
  if (!response.ok) {
    throw new GeoapifyError(`Geoapify could not complete the request (HTTP ${response.status}).`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new GeoapifyError('Geoapify returned an unreadable response.');
  }
  if (!isRecord(data)) throw new GeoapifyError('Geoapify returned an invalid response.');
  return data;
}

function getFeatures(data: JsonRecord): JsonRecord[] {
  if (!Array.isArray(data.features)) throw new GeoapifyError('Geoapify returned an invalid location response.');
  return data.features.filter(isRecord);
}

function toResolvedPlace(properties: JsonRecord): ProviderPlace | null {
  const lat = properties.lat;
  const lon = properties.lon;
  const label = properties.formatted;
  const placeId = properties.place_id;
  const resultType = properties.result_type;

  if (
    typeof lat !== 'number'
    || !Number.isFinite(lat)
    || typeof lon !== 'number'
    || !Number.isFinite(lon)
    || typeof label !== 'string'
    || typeof placeId !== 'string'
    || typeof resultType !== 'string'
    || properties.country_code !== 'ke'
  ) return null;

  return {
    label,
    lat,
    lon,
    placeId,
    resultType,
    hasHouseNumber: typeof properties.housenumber === 'string' && properties.housenumber.trim().length > 0,
  };
}

const GEOAPIFY_PLACE_TYPE_TABLE: Record<string, PlacePrecision> = {
  // Accepted precise place types (owner's recommended default)
  address: 'PRECISE',
  town: 'PRECISE',
  city: 'PRECISE',
  building: 'PRECISE',
  amenity: 'PRECISE',
  suburb: 'PRECISE',
  coordinates: 'PRECISE',
  // Additional precise types from Geoapify that map to specific locations
  commercial: 'PRECISE',
  craft: 'PRECISE',
  education: 'PRECISE',
  healthcare: 'PRECISE',
  historic: 'PRECISE',
  house: 'PRECISE',
  industrial: 'PRECISE',
  leisure: 'PRECISE',
  landmark: 'PRECISE',
  man_made: 'PRECISE',
  office: 'PRECISE',
  railway: 'PRECISE',
  shop: 'PRECISE',
  sport: 'PRECISE',
  tourism: 'PRECISE',
  village: 'PRECISE',
  // Area-based types (rejected or conditional)
  street: 'AREA',
  neighbourhood: 'AREA',
  district: 'AREA',
  postcode: 'AREA',
  county: 'AREA',
  state: 'AREA',
  region: 'AREA',
  country: 'AREA',
  locality: 'AREA',
};

function classifyGeoapifyPlace(place: ProviderPlace, allowSuburbs: boolean): PlacePrecision {
  if (place.resultType === 'street' && place.hasHouseNumber) return 'PRECISE';
  const precision = GEOAPIFY_PLACE_TYPE_TABLE[place.resultType] ?? 'UNKNOWN';
  if (place.resultType === 'suburb' && allowSuburbs) return 'PRECISE';
  return precision;
}

async function search(query: string, actorId: string): Promise<PlaceCandidate[]> {
  const url = new URL('https://api.geoapify.com/v1/geocode/autocomplete');
  url.search = new URLSearchParams({
    text: query,
    filter: 'countrycode:ke',
    limit: '10',
    lang: 'en',
    format: 'geojson',
    apiKey: getApiKey(),
  }).toString();

  const data = await getGeoapifyJson(url);
  return getFeatures(data)
    .map(feature => isRecord(feature.properties) ? toResolvedPlace(feature.properties) : null)
    .filter((place): place is ProviderPlace => place !== null)
    .map(place => ({
      placeId: place.placeId,
      label: place.label,
      resultType: place.resultType,
      lat: place.lat,
      lon: place.lon,
      hasHouseNumber: place.hasHouseNumber,
      token: createPlaceToken(place, actorId),
    }));
}

async function resolve(placeId: string): Promise<ProviderPlace> {
  const url = new URL('https://api.geoapify.com/v2/place-details');
  url.search = new URLSearchParams({
    id: placeId,
    features: 'details',
    lang: 'en',
    apiKey: getApiKey(),
  }).toString();

  const data = await getGeoapifyJson(url);
  const feature = getFeatures(data)[0];
  if (!feature || !isRecord(feature.properties)) {
    throw new GeoapifyPlaceError('Please choose a place from the suggestions.');
  }
  const place = toResolvedPlace(feature.properties);
  if (!place) throw new GeoapifyPlaceError('Please choose a place from the suggestions.');
  return place;
}

async function routeDistanceMeters(waypoints: ProviderPlace[]): Promise<string> {
  if (waypoints.length < 2) throw new Error('A route requires at least two verified places.');
  const url = new URL('https://api.geoapify.com/v1/routing');
  const waypointsStr = waypoints.map(place => `${place.lat},${place.lon}`).join('|');
  url.search = new URLSearchParams({
    waypoints: waypointsStr,
    mode: 'drive',
    type: 'balanced',
    units: 'metric',
    apiKey: getApiKey(),
  }).toString();

  let response: Response;
  let responseText: string;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    responseText = await response.text();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      console.error('[geoapify] routing timeout', { waypoints: waypointsStr });
      throw new GeoapifyError('TIMEOUT');
    }
    console.error('[geoapify] routing network error', { waypoints: waypointsStr, error: String(error) });
    throw new GeoapifyError('Geoapify could not be reached. Please try again.');
  }

  // Check HTTP status first
  if (response.status === 401 || response.status === 403) {
    console.error('[geoapify] routing auth error', { status: response.status, body: responseText });
    throw new GeoapifyError('ROUTING_HTTP_401');
  }
  if (response.status === 429) {
    console.error('[geoapify] routing rate limited', { status: response.status, body: responseText });
    throw new GeoapifyError('ROUTING_HTTP_429');
  }
  if (response.status === 400) {
    // Check if it's a coordinate order / no suitable edges error
    const isCoordOrderError = /no suitable edges near location|waypoint coordinate order/i.test(responseText);
    if (isCoordOrderError) {
      console.error('[geoapify] routing coordinate order error', { status: response.status, body: responseText, waypoints: waypointsStr });
      throw new GeoapifyError('ROUTING_COORDINATE_ORDER');
    }
    console.error('[geoapify] routing bad request', { status: response.status, body: responseText, waypoints: waypointsStr });
    throw new GeoapifyError('ROUTING_HTTP_400');
  }
  if (!response.ok) {
    console.error('[geoapify] routing http error', { status: response.status, body: responseText });
    throw new GeoapifyError(`ROUTING_HTTP_${response.status}`);
  }

  // Parse JSON from the already-read text
  let data: unknown;
  try {
    data = JSON.parse(responseText);
  } catch {
    throw new GeoapifyError('ROUTING_BAD_SHAPE');
  }
  if (!isRecord(data)) {
    throw new GeoapifyError('ROUTING_BAD_SHAPE');
  }

  // Validate features array
  const features = data.features;
  if (!Array.isArray(features) || features.length === 0) {
    throw new GeoapifyError('ROUTING_NO_FEATURES');
  }

  const feature = features[0];
  if (!isRecord(feature)) {
    throw new GeoapifyError('ROUTING_BAD_SHAPE');
  }

  const properties = feature.properties;
  if (!isRecord(properties)) {
    throw new GeoapifyError('ROUTING_BAD_SHAPE');
  }

  // Validate distance - accept numeric strings
// Extract distance from either top-level `distance` or nested `properties.distance`
const distanceRaw = extractDistance(feature);
let distance: number;
if (typeof distanceRaw === "number") {
  distance = distanceRaw;
} else if (typeof distanceRaw === "string") {
  const parsed = Number(distanceRaw);
  if (!Number.isFinite(parsed)) {
    throw new GeoapifyError("ROUTING_BAD_SHAPE");
  }
  distance = parsed;
} else {
  throw new GeoapifyError("ROUTING_BAD_SHAPE");
}

  if (distance <= 0) {
    throw new GeoapifyError('ROUTING_NO_FEATURES');
  }

  return String(distance);
}

function verifyPlaceTokenFn(token: string, actorId: string): ProviderPlace | null {
  const payload = verifyPlaceToken(token, actorId);
  if (!payload) return null;
  return {
    placeId: payload.placeId,
    label: payload.label,
    lat: payload.lat,
    lon: payload.lon,
    resultType: payload.resultType,
    hasHouseNumber: false,
  };
}

function createCoordinatePlace(input: { label: string; lat: number; lon: number; source: 'COORDINATES' }, actorId: string): ProviderPlace {
  // Validate Kenya bounding box (approximately)
  const kenyaMinLat = -4.7, kenyaMaxLat = 4.7;
  const kenyaMinLon = 33.9, kenyaMaxLon = 41.9;

  if (input.lat < kenyaMinLat || input.lat > kenyaMaxLat || input.lon < kenyaMinLon || input.lon > kenyaMaxLon) {
    throw new GeoapifyPlaceError('Coordinates must be within Kenya.');
  }

  const place: ProviderPlace = {
    placeId: `coord-${input.lat.toFixed(6)},${input.lon.toFixed(6)}`,
    label: input.label,
    lat: input.lat,
    lon: input.lon,
    resultType: 'coordinates',
    hasHouseNumber: false,
  };
  return place;
}
export const geoapifyDistanceProvider: DistanceProvider = {
  id: 'GEOAPIFY',
  search,
  resolve,
  verifyPlaceToken: verifyPlaceTokenFn,
  createPlaceToken,
  createCoordinatePlace,
  routeDistanceMeters,
  classifyPlace: classifyGeoapifyPlace,
};
