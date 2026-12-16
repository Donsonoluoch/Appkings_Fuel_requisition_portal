import type { FuelRequest } from '@/types';

export function DistanceDisplay({ request }: { request: FuelRequest }) {
  const source = request.distanceSource === 'GEOAPIFY_ROUTE'
    ? 'Geoapify road route'
    : request.distanceSource === 'MANUAL_OVERRIDE'
      ? 'Manual override'
      : 'Legacy manual distance';

  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="tabular-nums">{request.distanceKm.toFixed(2)} km</span>
      <span className="text-xs text-[#666] dark:text-[#AAA]">{source}</span>
      {request.distanceSource === 'MANUAL_OVERRIDE' && request.distanceOverrideReason && (
        <span className="max-w-64 whitespace-normal text-xs text-amber-800 dark:text-amber-200">
          Reason: {request.distanceOverrideReason}
        </span>
      )}
      {request.distanceSource === 'GEOAPIFY_ROUTE' && (
        <span className="text-xs text-[#666] dark:text-[#AAA]">
          Powered by Geoapify | © OpenStreetMap contributors
        </span>
      )}
    </span>
  );
}
