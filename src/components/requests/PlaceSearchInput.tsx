'use client';

import { useEffect, useMemo, useState } from 'react';

interface PlaceOption {
  placeId: string;
  label: string;
  token?: string;
  resultType?: string;
  lat?: number;
  lon?: number;
}

interface PlaceSearchInputProps {
  label: string;
  queryName: string;
  placeIdName: string;
  tokenName: string;
  initialQuery?: string;
  initialPlaceId?: string;
  initialToken?: string;
  initialOptions: PlaceOption[];
}

const MIN_CHARS = 3;
const DEBOUNCE_MS = 250;
const NO_SUGGESTIONS: PlaceOption[] = [];

function getResultTypeLabel(resultType: string): string {
  const labels: Record<string, string> = {
    address: 'Address',
    building: 'Building',
    amenity: 'Amenity',
    commercial: 'Commercial',
    craft: 'Craft',
    education: 'Education',
    healthcare: 'Healthcare',
    historic: 'Historic',
    house: 'House',
    industrial: 'Industrial',
    leisure: 'Leisure',
    landmark: 'Landmark',
    man_made: 'Man-made',
    office: 'Office',
    railway: 'Railway',
    shop: 'Shop',
    sport: 'Sport',
    tourism: 'Tourism',
    street: 'Street',
    suburb: 'Suburb',
    neighbourhood: 'Neighbourhood',
    district: 'District',
    postcode: 'Postcode',
    city: 'City',
    county: 'County',
    state: 'State',
    country: 'Country',
    locality: 'Locality',
    coordinates: 'Coordinates',
  };
  return labels[resultType] || resultType;
}

// Geoapify can return the same place_id more than once. Keep the first of each.
function dedupeByPlaceId(items: PlaceOption[]): PlaceOption[] {
  const seen = new Set<string>();
  const unique: PlaceOption[] = [];
  for (const item of items) {
    if (seen.has(item.placeId)) continue;
    seen.add(item.placeId);
    unique.push(item);
  }
  return unique;
}

export function PlaceSearchInput({
  label,
  queryName,
  placeIdName,
  tokenName,
  initialQuery = '',
  initialPlaceId = '',
  initialToken = '',
  initialOptions,
}: PlaceSearchInputProps) {
  const [query, setQuery] = useState(initialQuery);
  const [placeId, setPlaceId] = useState(initialPlaceId);
  const [placeToken, setPlaceToken] = useState(initialToken);
  const [options, setOptions] = useState(initialOptions);
  const [suggestions, setSuggestions] = useState<PlaceOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [showPasteCoords, setShowPasteCoords] = useState(false);
  const [pasteCoords, setPasteCoords] = useState('');
  const [pasteError, setPasteError] = useState('');

  // Decided while rendering, so the effect never has to reset state.
  const text = query.trim();
  const eligible = text.length >= MIN_CHARS && !options.some(option => option.label === text);
  const visibleSuggestions = useMemo(() => (eligible ? suggestions : NO_SUGGESTIONS), [eligible, suggestions]);
  const isSearching = eligible && searching;

  useEffect(() => {
    if (!eligible) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError('');
      try {
        const response = await fetch(`/api/geoapify/places?q=${encodeURIComponent(text)}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Place search failed.');
        const results = Array.isArray(data.places) ? dedupeByPlaceId(data.places as PlaceOption[]) : [];
        if (!controller.signal.aborted) setSuggestions(results);
      } catch (error) {
        if (!controller.signal.aborted) {
          setSuggestions([]);
          setSearchError(error instanceof Error ? error.message : 'Place search failed.');
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [eligible, text]);

  const selectOptions = useMemo(() => {
    const unique = new Map<string, PlaceOption>();
    for (const option of options) unique.set(option.placeId, option);
    for (const suggestion of visibleSuggestions) unique.set(suggestion.placeId, suggestion);
    return [...unique.values()];
  }, [options, visibleSuggestions]);

  const selectSuggestion = (place: PlaceOption) => {
    setQuery(place.label);
    setPlaceId(place.placeId);
    setPlaceToken(place.token ?? '');
    setOptions([{ placeId: place.placeId, label: place.label, token: place.token, resultType: place.resultType, lat: place.lat, lon: place.lon }]);
    setSuggestions([]);
    setSearching(false);
    setShowPasteCoords(false);
  };

  const handlePasteCoords = () => {
    const pasted = pasteCoords.trim();
    const match = pasted.match(/^(-?\d+\.?\d*)\s*,\s*(-?\d+\.?\d*)$/);
    if (!match) {
      setPasteError('Enter coordinates as "latitude, longitude" (e.g., -1.2921, 36.8219)');
      return;
    }
    const lat = parseFloat(match[1]);
    const lon = parseFloat(match[2]);
    if (lat < -4.7 || lat > 4.7 || lon < 33.9 || lon > 41.9) {
      setPasteError('Coordinates must be within Kenya.');
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setPasteError('Invalid coordinates.');
      return;
    }
    const coordId = `coord-${lat.toFixed(6)},${lon.toFixed(6)}`;
    setQuery(pasted);
    setPlaceId(coordId);
    setPlaceToken(''); // Token not needed for coordinates, server will validate
    setOptions([{ placeId: coordId, label: pasted, resultType: 'coordinates', lat, lon }]);
    setSuggestions([]);
    setSearching(false);
    setPasteError('');
    setShowPasteCoords(false);
  };

  return (
    <div className="space-y-2">
      <label htmlFor={queryName} className="block text-sm font-medium text-gray-700">
        {label}
      </label>
      <input
        id={queryName}
        name={queryName}
        value={query}
        onChange={event => {
          const value = event.target.value;
          setQuery(value);
          setPlaceId('');
          setPlaceToken('');
          setOptions([]);
          setSearchError('');
          setPasteError('');
          if (value.trim().length < MIN_CHARS) {
            setSuggestions([]);
            setSearching(false);
          }
        }}
        placeholder="Search a Kenyan address, building, business or landmark"
        autoComplete="off"
        maxLength={120}
        aria-autocomplete="list"
        aria-controls={`${queryName}-suggestions`}
        aria-expanded={visibleSuggestions.length > 0}
        className="w-full rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-base dark:border-[#26292D] dark:bg-[#1E2023] dark:text-white"
      />
      {isSearching && <p className="text-xs text-[#888]" role="status">Searching Kenyan locations…</p>}
      {searchError && <p className="text-sm text-red-600" role="alert">{searchError}</p>}
      {visibleSuggestions.length > 0 && (
        <ul
          id={`${queryName}-suggestions`}
          className="max-h-56 overflow-auto rounded-lg border border-[#E5E5E5] bg-white dark:border-[#26292D] dark:bg-[#1E2023]"
          role="listbox"
          aria-label={`${label} suggestions`}
        >
          {visibleSuggestions.map(place => (
            <li key={place.placeId} role="option" aria-selected={placeId === place.placeId}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-[#F9F8F6] dark:hover:bg-[#26292D]"
                onClick={() => selectSuggestion(place)}
              >
                <span className="flex items-center gap-2">
                  <span>{place.label}</span>
                  {place.resultType && (
                    <span className="text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">
                      {getResultTypeLabel(place.resultType)}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={() => setShowPasteCoords(!showPasteCoords)}
        className="text-sm text-blue-600 hover:text-blue-700 underline"
      >
        {showPasteCoords ? 'Cancel' : 'Or paste coordinates (latitude, longitude) from Google Maps'}
      </button>
      {showPasteCoords && (
        <div className="space-y-2">
          <input
            type="text"
            value={pasteCoords}
            onChange={e => { setPasteCoords(e.target.value); setPasteError(''); }}
            placeholder="-1.2921, 36.8219"
            className="w-full rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-base dark:border-[#26292D] dark:bg-[#1E2023] dark:text-white"
          />
          {pasteError && <p className="text-sm text-red-600" role="alert">{pasteError}</p>}
          <button
            type="button"
            onClick={handlePasteCoords}
            className="rounded-md border border-[#B5441F] px-4 py-2 text-sm font-medium text-[#B5441F]"
          >
            Use these coordinates
          </button>
          <p className="text-xs text-gray-500">Paste coordinates copied from Google Maps. Must be within Kenya.</p>
        </div>
      )}
      <label htmlFor={placeIdName} className="block text-sm font-medium text-gray-700">
        Select the verified {label.toLowerCase()}
      </label>
      <input
        type="hidden"
        id={tokenName}
        name={tokenName}
        value={placeToken}
      />
      <select
        id={placeIdName}
        name={placeIdName}
        value={placeId}
        onChange={event => {
          const selected = selectOptions.find(option => option.placeId === event.target.value);
          setPlaceId(event.target.value);
          setPlaceToken(selected?.token ?? '');
          if (selected) {
            setQuery(selected.label);
            setSuggestions([]);
            setSearching(false);
          }
        }}
        className="w-full rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-base dark:border-[#26292D] dark:bg-[#1E2023] dark:text-white"
      >
        <option value="">Choose a place from the search results</option>
        {selectOptions.map(option => (
          <option key={option.placeId} value={option.placeId}>{option.label}</option>
        ))}
      </select>
      {placeId && (
        <p className="text-xs text-green-700" role="status">Verified place selected.</p>
      )}
    </div>
  );
}
