import { submitVerifiedRequestAction } from './actions';
import { formatDistance, formatLitres } from '@/lib/fuel-estimate';
import type { RouteConfirmation } from '@/lib/route-validation';
import type { FuelSettings } from '@/types';

interface ConfirmationPageProps {
  token: string;
  confirmation: RouteConfirmation;
  routeEstimate: {
    baseDistanceKm: string;
    distanceKm: string;
    recommendedLitres: string;
  };
  settings: FuelSettings;
  settingsChanged: boolean;
  initialRequestedLitres: string;
  initialJustificationNote: string;
  error?: string;
  notice?: string;
}

export async function ConfirmationPage({
  token,
  confirmation,
  routeEstimate,
  settings,
  settingsChanged,
  initialRequestedLitres,
  initialJustificationNote,
  error,
  notice,
}: ConfirmationPageProps) {
  const totalDistanceKm = Number(confirmation.totalDistanceMeters) / 1000;
  const isRoundTrip = confirmation.tripType === 'ROUND_TRIP';
  const estimatedLitres = Number(routeEstimate.recommendedLitres);
  const maxOverridePercent = Number(settings.maxOverridePercent);
  const maxAllowedLitres = Math.ceil(estimatedLitres * (1 + maxOverridePercent / 100));

  const fromName = confirmation.from.label;
  const toName = confirmation.to.label;

  return (
    <form action={submitVerifiedRequestAction} className="space-y-6 max-w-2xl mx-auto p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">Confirm Route & Submit Request</h1>
        <p className="text-gray-600 mt-1">
          Review the calculated route and estimated fuel. Adjust litres if needed (within policy variance).
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="bg-blue-50 border border-blue-200 text-blue-700 px-4 py-3 rounded-md" role="status">
          {notice}
        </div>
      )}

      {settingsChanged && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-md" role="alert">
          <strong>Notice:</strong> Fuel settings have changed since this route was calculated. The estimate below uses the
          <strong>new settings</strong> (efficiency: {Number(settings.standardKmPerLitre).toFixed(1)} km/L, buffer: {Number(settings.bufferPercent).toFixed(1)}%).
        </div>
      )}

      <input type="hidden" name="confirmationToken" value={token} />
      <input type="hidden" name="fromPlaceToken" value={confirmation.from.placeToken} />
      <input type="hidden" name="toPlaceToken" value={confirmation.to.placeToken} />

      <div className="bg-gray-50 rounded-lg p-4 space-y-3">
        <h2 className="text-lg font-medium text-gray-900">Route Summary</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-500">From</dt>
          <dd className="text-gray-900 font-medium">{fromName}</dd>
          <dt className="text-gray-500">To</dt>
          <dd className="text-gray-900 font-medium">{toName}</dd>
          <dt className="text-gray-500">Trip Type</dt>
          <dd className="text-gray-900">{isRoundTrip ? 'Round Trip' : 'One Way'}</dd>
          <dt className="text-gray-500">Distance</dt>
          <dd className="text-gray-900 font-medium">{formatDistance(totalDistanceKm)}</dd>
          {isRoundTrip && (
            <>
              <dt className="text-gray-500">Outbound distance</dt>
              <dd className="text-gray-900">{formatDistance(Number(routeEstimate.baseDistanceKm))}</dd>
              <dt className="text-gray-500">Distance basis</dt>
              <dd className="text-gray-900">Geoapify-routed return loop</dd>
            </>
          )}
          <dt className="text-gray-500">Source</dt>
          <dd className="text-gray-900">
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-700">
              {confirmation.routeResultSource === 'ROUTING_API' ? 'Auto-routed' : 'Manual override'}
            </span>
          </dd>
        </dl>
        <p className="text-xs text-gray-600 mt-2">
          Distance is measured between the centre points of the places you chose. For a more exact figure, choose a specific building or landmark.
        </p>
      </div>

      <div className="bg-blue-50 rounded-lg p-4 space-y-3 border border-blue-100">
        <h2 className="text-lg font-medium text-blue-900">Fuel Estimate</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-blue-700">Efficiency</dt>
          <dd className="text-blue-900 font-medium">{Number(settings.standardKmPerLitre).toFixed(1)} km / L</dd>
          <dt className="text-blue-700">Buffer</dt>
          <dd className="text-blue-900 font-medium">{Number(settings.bufferPercent).toFixed(1)}%</dd>
          <dt className="text-blue-700">Variance Allowance</dt>
          <dd className="text-blue-900">±{Number(settings.maxOverridePercent).toFixed(1)}%</dd>
          <dt className="text-blue-700">Recommended</dt>
          <dd className="text-blue-900 font-semibold text-lg">{formatLitres(estimatedLitres)}</dd>
          <dt className="text-blue-700">Maximum Allowed</dt>
          <dd className="text-blue-900 font-medium">{formatLitres(maxAllowedLitres)}</dd>
        </dl>
      </div>

      <div className="space-y-4">
        <div>
          <label htmlFor="requestedLitres" className="block text-sm font-medium text-gray-700 mb-1">
            Requested Litres <span className="text-red-500">*</span>
          </label>
          <input
            type="number"
            id="requestedLitres"
            name="requestedLitres"
            step="0.1"
            min="0.1"
            max={maxAllowedLitres}
            defaultValue={initialRequestedLitres || estimatedLitres.toFixed(1)}
            required
            className="w-full md:w-1/2 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder={estimatedLitres.toFixed(1)}
          />
          <p className="text-xs text-gray-500 mt-1">
            Must be between 0.1 and {formatLitres(maxAllowedLitres)} (recommended: {formatLitres(estimatedLitres)})
          </p>
        </div>

        <div>
          <label htmlFor="justificationNote" className="block text-sm font-medium text-gray-700 mb-1">
            Justification Note
          </label>
          <textarea
            id="justificationNote"
            name="justificationNote"
            rows={3}
            defaultValue={initialJustificationNote}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="Optional: Explain why you need more/less than the recommended amount..."
          />
        </div>
      </div>

      <div className="flex gap-4 pt-4">
        <button
          type="submit"
          className="flex-1 bg-green-600 text-white px-6 py-3 rounded-md hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 transition-colors"
        >
          Submit Request
        </button>
        <a
          href="/staff/new-request"
          className="flex-1 bg-gray-200 text-gray-700 px-6 py-3 rounded-md text-center hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2 transition-colors"
        >
          Back to Search
        </a>
      </div>

      <p className="text-xs text-[#666] dark:text-[#AAA] mt-4 flex items-center gap-1">
        <span role="img" aria-label="Geoapify">📍</span>
        Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-700 underline">Geoapify</a>{' '}
        | © OpenStreetMap contributors
      </p>

    </form>
  );
}