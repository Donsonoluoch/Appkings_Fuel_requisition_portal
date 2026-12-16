import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getActorAndStore } from '@/lib/store';
import { getServerAuthProvider } from '@/lib/auth-server';
import { decodeRequestFormFlash, REQUEST_FORM_STATE_COOKIE } from '@/lib/request-form-state';
import { verifyRouteConfirmation, estimateFromConfirmation } from '@/lib/route-validation';
import { RouteConfirmationError } from '@/lib/route-validation';
import { MainLayout } from '@/components/layout/MainLayout';
import { SearchPage } from './SearchPage';
import { ConfirmationPage } from './ConfirmationPage';
import { SuccessPage } from './SuccessPage';
import type { TripType, UserRole } from '@/types';
import type { RequestFormFlash } from '@/lib/request-form-state';

type SearchParam = string | string[] | undefined;

function firstParam(param: SearchParam): string {
  if (Array.isArray(param)) return param[0] ?? '';
  return param ?? '';
}

interface PlaceOption {
  placeId: string;
  label: string;
  token?: string;
  resultType?: string;
  lat?: number;
  lon?: number;
}

function optionsFromParams(
  ids: SearchParam,
  labels: SearchParam,
  tokens: SearchParam,
  resultTypes: SearchParam,
  lats: SearchParam,
  lons: SearchParam,
  selectedId: string,
  selectedLabel: string
): PlaceOption[] {
  const idList = Array.isArray(ids) ? ids : ids ? [ids] : [];
  const labelList = Array.isArray(labels) ? labels : labels ? [labels] : [];
  const tokenList = Array.isArray(tokens) ? tokens : tokens ? [tokens] : [];
  const resultTypeList = Array.isArray(resultTypes) ? resultTypes : resultTypes ? [resultTypes] : [];
  const latList = Array.isArray(lats) ? lats : lats ? [lats] : [];
  const lonList = Array.isArray(lons) ? lons : lons ? [lons] : [];

  const options = new Map<string, PlaceOption>();
  for (let index = 0; index < Math.min(idList.length, labelList.length, 10); index += 1) {
    const placeId = idList[index];
    const label = labelList[index];
    const token = tokenList[index];
    const resultType = resultTypeList[index];
    const lat = latList[index] ? parseFloat(latList[index]) : undefined;
    const lon = lonList[index] ? parseFloat(lonList[index]) : undefined;
    if (placeId && placeId.length <= 300 && label && label.length <= 300) {
      options.set(placeId, { placeId, label, token, resultType, lat, lon });
    }
  }
  if (selectedId && selectedId.length <= 300 && selectedLabel) {
    // For the selected one, we don't have token/resultType from params, they'll be in the form
    options.set(selectedId, { placeId: selectedId, label: selectedLabel.slice(0, 300) });
  }
  return [...options.values()];
}

function tripTypeFromParam(value: string | undefined): TripType {
  return value === 'ROUND_TRIP' ? 'ROUND_TRIP' : 'ONE_WAY';
}

export default async function NewRequestPage({
  searchParams,
}: {
  searchParams: Promise<{
    step?: string;
    token?: string;
    fromQuery?: SearchParam;
    toQuery?: SearchParam;
    fromPlaceId?: SearchParam;
    toPlaceId?: SearchParam;
    fromPlaceToken?: SearchParam;
    toPlaceToken?: SearchParam;
    fromOptionId?: SearchParam;
    fromOptionLabel?: SearchParam;
    fromOptionToken?: SearchParam;
    fromOptionResultType?: SearchParam;
    fromOptionLat?: SearchParam;
    fromOptionLon?: SearchParam;
    toOptionId?: SearchParam;
    toOptionLabel?: SearchParam;
    toOptionToken?: SearchParam;
    toOptionResultType?: SearchParam;
    toOptionLat?: SearchParam;
    toOptionLon?: SearchParam;
    tripType?: string;
    requestedLitres?: string;
    justificationNote?: string;
    error?: string;
    notice?: string;
    submitted?: string;
  }>;
}) {
  const params = await searchParams;
  const { actor } = await getActorAndStore();
  if (!actor) redirect('/login');
  const fromQuery = firstParam(params.fromQuery);
  const toQuery = firstParam(params.toQuery);
  const fromPlaceId = firstParam(params.fromPlaceId);
  const toPlaceId = firstParam(params.toPlaceId);
  const fromPlaceToken = firstParam(params.fromPlaceToken);
  const toPlaceToken = firstParam(params.toPlaceToken);

  const provider = getServerAuthProvider();
  const isPrototype = provider.isPrototypeMode();
  let availableUsers: { id: string; name: string; role: UserRole }[] = [];

  if (isPrototype && provider.getAvailableActors) {
    const actors = await provider.getAvailableActors();
    availableUsers = actors.map(a => ({
      id: a.id,
      name: a.name,
      role: a.role as UserRole,
    }));
  }

  // Success page
  if (params.submitted) {
    return (
      <MainLayout user={actor} isPrototype={isPrototype} availableUsers={availableUsers}>
        <SuccessPage reference={params.submitted} user={actor} />
      </MainLayout>
    );
  }

  // Step 2: Confirmation page
  if (params.step === 'confirm' && params.token) {
    let confirmation: Awaited<ReturnType<typeof verifyRouteConfirmation>> | null = null;
    let settings: {
      standardKmPerLitre: string;
      bufferPercent: string;
      maxOverridePercent: string;
      maxTankLitres: string;
      minTripKm: string;
      maxKm: string;
      samePlaceRadiusMeters: number;
      allowSuburbs: boolean;
      updatedAt: string;
    } | null = null;
    let routeEstimate: {
      baseDistanceKm: string;
      distanceKm: string;
      recommendedLitres: string;
    } | null = null;
    let settingsChanged = false;

    try {
      const { store } = await getActorAndStore();
      settings = await store.getCurrentFuelSettings();
      confirmation = verifyRouteConfirmation(params.token, actor.id);
      if (settings.updatedAt !== confirmation.settingsUpdatedAt) {
        settingsChanged = true;
      }
      routeEstimate = estimateFromConfirmation(confirmation, settings);
    } catch (error) {
      if (error instanceof RouteConfirmationError) {
        redirect(`/staff/new-request?error=${encodeURIComponent(error.message)}`);
      }
      throw error;
    }

    const savedFlash = await readAndClearFlash();
    const validFlash = savedFlash?.actorId === actor.id && savedFlash.confirmationId === confirmation?.id
      ? savedFlash
      : null;
    const flash = params.error || params.notice
      ? { error: params.error, notice: params.notice, requestedLitres: params.requestedLitres ?? '', justificationNote: params.justificationNote ?? '' }
      : validFlash ?? { requestedLitres: '', justificationNote: '', error: undefined, notice: undefined };

    return (
      <MainLayout user={actor} isPrototype={isPrototype} availableUsers={availableUsers}>
        <ConfirmationPage
          token={params.token}
          confirmation={confirmation!}
          routeEstimate={routeEstimate!}
          settings={settings!}
          settingsChanged={settingsChanged}
          initialRequestedLitres={flash.requestedLitres}
          initialJustificationNote={flash.justificationNote}
          error={flash.error}
          notice={flash.notice}
        />
      </MainLayout>
    );
  }

  // Step 1: Search page
  const savedFlash = await readAndClearFlash();
  const flash = savedFlash?.actorId === actor.id ? savedFlash : null;
  return (
    <MainLayout user={actor} isPrototype={isPrototype} availableUsers={availableUsers}>
      <SearchPage
        initialFromQuery={fromQuery}
        initialToQuery={toQuery}
        initialFromPlaceId={fromPlaceId}
        initialToPlaceId={toPlaceId}
        initialFromToken={flash?.fromPlaceToken ?? fromPlaceToken ?? ''}
        initialToToken={flash?.toPlaceToken ?? toPlaceToken ?? ''}
        initialFromOptions={optionsFromParams(
          params.fromOptionId, params.fromOptionLabel,
          params.fromOptionToken, params.fromOptionResultType,
          params.fromOptionLat, params.fromOptionLon,
          fromPlaceId, fromQuery
        )}
        initialToOptions={optionsFromParams(
          params.toOptionId, params.toOptionLabel,
          params.toOptionToken, params.toOptionResultType,
          params.toOptionLat, params.toOptionLon,
          toPlaceId, toQuery
        )}
        initialTripType={tripTypeFromParam(params.tripType)}
        error={params.error ?? flash?.error}
      />
    </MainLayout>
  );
}

async function readAndClearFlash(): Promise<RequestFormFlash & { error?: string; notice?: string } | null> {
  const cookieStore = await cookies();
  const flashCookie = cookieStore.get(REQUEST_FORM_STATE_COOKIE);
  if (!flashCookie?.value) return null;
  const flash = decodeRequestFormFlash(flashCookie.value);
  cookieStore.delete(REQUEST_FORM_STATE_COOKIE);
  return flash;
}