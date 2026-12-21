'use client';

import { PlaceSearchInput } from '@/components/requests/PlaceSearchInput';
import { prepareRouteAction } from './actions';
import type { TripType } from '@/types';
import { useRef, useState } from 'react';

// Keep Server Action as form action - Next.js intercepts and calls it
// The redirect URLs are now clean (no tokens, no 10 options) so URL stays clean

interface SearchPageProps {
  initialFromQuery: string;
  initialToQuery: string;
  initialFromPlaceId: string;
  initialToPlaceId: string;
  initialFromToken: string;
  initialToToken: string;
  initialFromOptions: Array<{ placeId: string; label: string; token?: string; resultType?: string; lat?: number; lon?: number }>;
  initialToOptions: Array<{ placeId: string; label: string; token?: string; resultType?: string; lat?: number; lon?: number }>;
  initialTripType: TripType;
  error?: string;
}

export function SearchPage({
  initialFromQuery,
  initialToQuery,
  initialFromPlaceId,
  initialToPlaceId,
  initialFromToken,
  initialToToken,
  initialFromOptions,
  initialToOptions,
  initialTripType,
  error,
}: SearchPageProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [clientError, setClientError] = useState('');

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const submitter = (event as React.FormEvent<HTMLFormElement> & { nativeEvent: { submitter: HTMLButtonElement | null } }).nativeEvent.submitter;
    const intent = submitter?.value;

    // Only validate for the "calculate" intent
    if (intent === 'calculate') {
      const fromTokenInput = form.querySelector<HTMLInputElement>('input[name="fromPlaceToken"]');
      const toTokenInput = form.querySelector<HTMLInputElement>('input[name="toPlaceToken"]');
      const fromToken = fromTokenInput?.value ?? '';
      const toToken = toTokenInput?.value ?? '';

      if (!fromToken || !toToken) {
        event.preventDefault();
        setClientError('Please choose both a starting place and a destination from the search suggestions before calculating the route.');
        return;
      }
    }
    setClientError('');
  };

  return (
    <div className="mx-auto max-w-2xl p-6">
      <form ref={formRef} action={prepareRouteAction} onSubmit={handleSubmit} className="space-y-6">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">New Fuel Request</h1>
          <p className="mt-1 text-gray-600 dark:text-gray-300">
            Search for two specific Kenyan places, choose your trip type, then review the routed estimate.
          </p>
        </div>

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-red-700" role="alert">
            {error}
          </div>
        )}
        {clientError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-red-700" role="alert">
            {clientError}
          </div>
        )}

        <PlaceSearchInput
          label="From location"
          queryName="fromQuery"
          placeIdName="fromPlaceId"
          tokenName="fromPlaceToken"
          initialQuery={initialFromQuery}
          initialPlaceId={initialFromPlaceId}
          initialToken={initialFromToken}
          initialOptions={initialFromOptions}
        />
        <button
          type="submit"
          name="intent"
          value="search-from"
          className="rounded-md border border-[#B5441F] px-4 py-2 text-sm font-medium text-[#B5441F]"
        >
          Find starting places
        </button>

        <PlaceSearchInput
          label="To location"
          queryName="toQuery"
          placeIdName="toPlaceId"
          tokenName="toPlaceToken"
          initialQuery={initialToQuery}
          initialPlaceId={initialToPlaceId}
          initialToken={initialToToken}
          initialOptions={initialToOptions}
        />
        <button
          type="submit"
          name="intent"
          value="search-to"
          className="rounded-md border border-[#B5441F] px-4 py-2 text-sm font-medium text-[#B5441F]"
        >
          Find destination places
        </button>

        <fieldset className="rounded-lg border border-gray-200 p-4">
          <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-200">Trip type</legend>
          <div className="mt-2 flex gap-6">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="tripType" value="ONE_WAY" defaultChecked={initialTripType === 'ONE_WAY'} required />
              <span className="text-sm">One way</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="radio" name="tripType" value="ROUND_TRIP" defaultChecked={initialTripType === 'ROUND_TRIP'} />
              <span className="text-sm">Round trip (routed return)</span>
            </label>
          </div>
        </fieldset>

        <button
          type="submit"
          name="intent"
          value="calculate"
          className="w-full rounded-md bg-blue-600 px-6 py-3 text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          Calculate Route & Estimate
        </button>
        <p className="text-xs text-gray-500">
          If JavaScript is unavailable, enter a location and use the matching &quot;Find&quot; button to load server-rendered choices.
        </p>
        <p className="text-xs text-[#666] dark:text-[#AAA] mt-2 flex items-center gap-1">
          <span role="img" aria-label="Geoapify">📍</span>
          Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-700 underline">Geoapify</a>{' '}
          | © OpenStreetMap contributors
        </p>
      </form>
    </div>
  );
}
