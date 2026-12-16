import { NextRequest, NextResponse } from 'next/server';
import { getActorAndStore } from '@/lib/store';
import { getDistanceProvider } from '@/lib/distance-provider';
import { GeoapifyError } from '@/lib/geoapify';

// Place result types that are ACCEPTED for precise routing (PRECISE)
const ACCEPTED_RESULT_TYPES = new Set([
  'address', 'town', 'city', 'building', 'amenity', 'suburb', 'village',
  'landmark', 'commercial', 'craft', 'education', 'healthcare', 'historic',
  'house', 'industrial', 'leisure', 'man_made', 'office', 'railway', 'shop',
  'sport', 'tourism', 'coordinates',
]);

// Place result types that are CONDITIONALLY accepted (street needs house number)
const CONDITIONAL_RESULT_TYPES = new Set(['street']);

export async function GET(request: NextRequest) {
  try {
    const { actor } = await getActorAndStore();
    if (!actor) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

    const query = request.nextUrl.searchParams.get('q')?.trim() ?? '';
    if (query.length < 3 || query.length > 120) {
      return NextResponse.json({ places: [] });
    }

    const places = await getDistanceProvider().search(query, actor.id);

    // Filter out rejected result types (county, state, region, country, etc.)
    const filteredPlaces = places.filter(place => {
      if (ACCEPTED_RESULT_TYPES.has(place.resultType)) return true;
      if (CONDITIONAL_RESULT_TYPES.has(place.resultType) && place.hasHouseNumber) return true;
      return false;
    });

    return NextResponse.json({ places: filteredPlaces });
  } catch (error) {
    if (error instanceof GeoapifyError) {
      console.error('[GeoapifyError] /api/geoapify/places:', error.message);
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error('[UnexpectedError] /api/geoapify/places:', error);
    return NextResponse.json({ error: 'Place search failed' }, { status: 500 });
  }
}
