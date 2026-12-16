import { geoapifyDistanceProvider } from './geoapify';

export type PlacePrecision = 'PRECISE' | 'AREA' | 'UNKNOWN';

export interface ProviderPlace {
  placeId: string;
  label: string;
  lat: number;
  lon: number;
  resultType: string;
  hasHouseNumber: boolean;
}

export interface PlaceCandidate extends ProviderPlace {
  token: string;
}

export interface CoordinatePlaceInput {
  label: string;
  lat: number;
  lon: number;
  source: 'COORDINATES';
}

export interface DistanceProvider {
  readonly id: 'GEOAPIFY';
  search(query: string, actorId: string): Promise<PlaceCandidate[]>;
  resolve(placeId: string): Promise<ProviderPlace>;
  verifyPlaceToken(token: string, actorId: string): ProviderPlace | null;
  createPlaceToken(place: ProviderPlace, actorId: string): string;
  createCoordinatePlace(input: CoordinatePlaceInput, actorId: string): ProviderPlace;
  routeDistanceMeters(waypoints: ProviderPlace[]): Promise<string>;
  classifyPlace(place: ProviderPlace, allowSuburbs: boolean): PlacePrecision;
}

export function getDistanceProvider(): DistanceProvider {
  return geoapifyDistanceProvider;
}
