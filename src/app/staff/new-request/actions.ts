'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getActorAndStore } from '@/lib/store';
import { can } from '@/lib/policy';
import { getDistanceProvider } from '@/lib/distance-provider';
import {
  GeoapifyError,
  GeoapifyPlaceError,
} from '@/lib/geoapify';
import { FuelEstimateValidationError } from '@/lib/fuel-estimate';
import {
  estimateFromConfirmation,
  prepareRouteConfirmation,
  renewRouteConfirmation,
  RouteConfirmationConfigurationError,
  RouteConfirmationError,
  verifyRouteConfirmation,
} from '@/lib/route-validation';
import {
  encodeRequestFormFlash,
  REQUEST_FORM_STATE_COOKIE,
} from '@/lib/request-form-state';
import type { TripType } from '@/types';

function value(formData: FormData, key: string): string {
  const field = formData.get(key);
  return typeof field === 'string' ? field : '';
}

function searchPageUrl(fields: Record<string, string>, error?: string): string {
  const params = new URLSearchParams(fields);
  appendSelectedOption(params, fields, 'from');
  appendSelectedOption(params, fields, 'to');
  // Include tokens so they survive redirect
  if (fields.fromPlaceToken) params.set('fromPlaceToken', fields.fromPlaceToken);
  if (fields.toPlaceToken) params.set('toPlaceToken', fields.toPlaceToken);
  if (error) params.set('error', error);
  return `/staff/new-request?${params.toString()}`;
}

function appendSelectedOption(
  params: URLSearchParams,
  fields: Record<string, string>,
  side: 'from' | 'to'
): void {
  const placeId = fields[`${side}PlaceId`];
  const label = fields[`${side}Query`];
  if (!placeId || !label) return;
  params.append(`${side}OptionId`, placeId);
  params.append(`${side}OptionLabel`, label);
}

function searchResultsUrl(
  fields: Record<string, string>,
  side: 'from' | 'to',
  _options: Array<{ placeId: string; label: string; token?: string; resultType?: string; lat?: number; lon?: number }>,
  selectedPlaceId?: string,
  selectedLabel?: string
): string {
  const params = new URLSearchParams(fields);
  // Preserve the other side's selected option AND token (if any)
  const otherSide = side === 'from' ? 'to' : 'from';
  appendSelectedOption(params, fields, otherSide);
  // Also preserve the other side's token
  const otherToken = fields[`${otherSide}PlaceToken`];
  if (otherToken) params.set(`${otherSide}PlaceToken`, otherToken);
  // Only include the selected option for this side (not all 10 results)
  if (selectedPlaceId && selectedLabel) {
    params.append(`${side}OptionId`, selectedPlaceId);
    params.append(`${side}OptionLabel`, selectedLabel);
  }
  if (_options.length === 0) params.set('error', `No matching ${side === 'from' ? 'starting' : 'destination'} places found. Try a more specific Kenyan address or landmark.`);
  return `/staff/new-request?${params.toString()}`;
}

function searchFields(formData: FormData): Record<string, string> {
  return {
    fromQuery: value(formData, 'fromQuery').trim().slice(0, 120),
    toQuery: value(formData, 'toQuery').trim().slice(0, 120),
    fromPlaceId: value(formData, 'fromPlaceId').slice(0, 300),
    toPlaceId: value(formData, 'toPlaceId').slice(0, 300),
    fromPlaceToken: value(formData, 'fromPlaceToken'),
    toPlaceToken: value(formData, 'toPlaceToken'),
    tripType: value(formData, 'tripType'),
  };
}

function confirmationPageUrl(token: string): string {
  return `/staff/new-request?step=confirm&token=${encodeURIComponent(token)}`;
}

async function saveFlash(
  actorId: string,
  confirmationId: string,
  requestedLitres: string,
  justificationNote: string,
  values: { error?: string; notice?: string; fromPlaceToken?: string; toPlaceToken?: string }
): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(
    REQUEST_FORM_STATE_COOKIE,
    encodeRequestFormFlash({
      actorId,
      confirmationId,
      requestedLitres,
      justificationNote,
      fromPlaceToken: values.fromPlaceToken,
      toPlaceToken: values.toPlaceToken,
      ...values,
    }),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/staff/new-request',
      maxAge: 5 * 60,
    }
  );
}

export async function prepareRouteAction(formData: FormData): Promise<void> {
  const { actor, store } = await getActorAndStore();
  if (!actor) redirect('/login');
  const permission = can(actor, 'submit_request');
  if (!permission.allowed) redirect('/staff');

  const fields = searchFields(formData);
  const intent = value(formData, 'intent');
  if (intent === 'search-from' || intent === 'search-to') {
    const side = intent === 'search-from' ? 'from' : 'to';
    const query = fields[`${side}Query`];
    // Preserve the selected place ID/label for this side BEFORE clearing (for redirect)
    const selectedPlaceId = fields[`${side}PlaceId`] || '';
    const selectedLabel = fields[`${side}Query`] || '';
    fields[`${side}PlaceId`] = '';
    if (query.length < 3) {
      redirect(searchPageUrl(fields, 'Enter at least 3 characters to search for a place.'));
    }

    let searchDestination: string;
    try {
      const options = await getDistanceProvider().search(query, actor.id);
      searchDestination = searchResultsUrl(fields, side, options, selectedPlaceId, selectedLabel);
    } catch (error) {
      const message = error instanceof GeoapifyError || error instanceof GeoapifyPlaceError
        ? error.message
        : 'Place search failed. Please try again.';
      searchDestination = searchPageUrl(fields, message);
    }
    redirect(searchDestination);
  }

  const fromQuery = value(formData, 'fromQuery').trim();
  const toQuery = value(formData, 'toQuery').trim();
  const fromPlaceId = value(formData, 'fromPlaceId');
  const toPlaceId = value(formData, 'toPlaceId');
  const fromPlaceToken = value(formData, 'fromPlaceToken');
  const toPlaceToken = value(formData, 'toPlaceToken');
  const tripTypeValue = value(formData, 'tripType');
  const tripType: TripType | '' = tripTypeValue === 'ONE_WAY' || tripTypeValue === 'ROUND_TRIP'
    ? tripTypeValue
    : '';

  let destination: string;
  try {
    if (!fromPlaceToken) throw new GeoapifyPlaceError('MISSING_FROM_TOKEN');
    if (!toPlaceToken) throw new GeoapifyPlaceError('MISSING_TO_TOKEN');
    if (!tripType) throw new GeoapifyPlaceError('Choose one way or round trip.');
    const settings = await store.getCurrentFuelSettings();
    const prepared = await prepareRouteConfirmation(
      actor.id,
      fromPlaceToken,
      toPlaceToken,
      tripType,
      settings
    );
    destination = confirmationPageUrl(prepared.token);
  } catch (error) {
    console.error('prepareRouteAction error:', error, error instanceof Error ? error.message : error);
    let message: string;
    if (error instanceof GeoapifyPlaceError) {
      switch (error.message) {
        case 'MISSING_FROM_TOKEN':
          message = 'Please choose a starting place.';
          break;
        case 'MISSING_TO_TOKEN':
          message = 'Please choose a destination.';
          break;
        case 'TOKEN_INVALID':
          message = 'The selected place is invalid. Please choose again.';
          break;
        case 'EXPIRED':
          message = 'The place selection has expired. Please choose again.';
          break;
        case 'AREA_TYPE':
          message = 'Please choose a town, address or landmark, not a county or region.';
          break;
        case 'SAME_PLACE':
          message = 'From and To are the same place. Please choose two different places.';
          break;
        case 'TOO_CLOSE':
          message = 'These places are too close together to need fuel. Please check them.';
          break;
        case 'NO_ROUTE':
          message = 'We could not find a driving route between these places.';
          break;
        case 'ROUTING_FAILED':
          message = 'We could not calculate the route right now. Please try again.';
          break;
        case 'PROVIDER_ERROR':
          message = 'Place verification failed. Please try again.';
          break;
        default:
          message = error.message;
      }
    } else {
      message = error instanceof Error ? error.message : 'Route verification failed. Please try again.';
    }
    destination = searchPageUrl({ ...fields, fromQuery, toQuery, tripType: tripTypeValue, fromPlaceId, toPlaceId }, message);
  }
  redirect(destination);
}

export async function submitVerifiedRequestAction(formData: FormData): Promise<void> {
  const { actor, store } = await getActorAndStore();
  if (!actor) redirect('/login');
  const permission = can(actor, 'submit_request');
  if (!permission.allowed) redirect('/staff');

  const token = value(formData, 'confirmationToken');
  const requestedLitres = value(formData, 'requestedLitres').trim();
  const justificationNote = value(formData, 'justificationNote');
  const fromPlaceToken = value(formData, 'fromPlaceToken');
  const toPlaceToken = value(formData, 'toPlaceToken');
  const fallbackFields = searchFields(formData);
  let destination: string;
  try {
    const confirmation = verifyRouteConfirmation(token, actor.id);
    const settings = await store.getCurrentFuelSettings();
    if (settings.updatedAt !== confirmation.settingsUpdatedAt) {
      const renewedToken = renewRouteConfirmation(confirmation, settings.updatedAt);
      const renewedConfirmation = verifyRouteConfirmation(renewedToken, actor.id);
      await saveFlash(actor.id, renewedConfirmation.id, requestedLitres, justificationNote, {
        notice: 'Fuel settings changed. Review the updated estimate before submitting.',
        fromPlaceToken,
        toPlaceToken,
      });
      destination = confirmationPageUrl(renewedToken);
    } else {
      const result = await store.createVerifiedRequest(actor, confirmation, requestedLitres, justificationNote);
      if (result.settingsChanged) {
        const latestSettings = await store.getCurrentFuelSettings();
        const renewedToken = renewRouteConfirmation(confirmation, latestSettings.updatedAt);
        const renewedConfirmation = verifyRouteConfirmation(renewedToken, actor.id);
        await saveFlash(actor.id, renewedConfirmation.id, requestedLitres, justificationNote, {
          notice: 'Fuel settings changed. Review the updated estimate before submitting.',
          fromPlaceToken,
          toPlaceToken,
        });
        destination = confirmationPageUrl(renewedToken);
      } else if (result.error || !result.request) {
        throw new FuelEstimateValidationError(result.error ?? 'The request could not be saved.');
      } else {
        const cookieStore = await cookies();
        cookieStore.delete(REQUEST_FORM_STATE_COOKIE);
        destination = `/staff/new-request?submitted=${encodeURIComponent(result.request.reference)}`;
      }
    }
  } catch (error) {
    const message = error instanceof GeoapifyPlaceError
      || error instanceof GeoapifyError
      || error instanceof FuelEstimateValidationError
      || error instanceof RouteConfirmationError
      || error instanceof RouteConfirmationConfigurationError
      ? error.message
      : 'The request could not be submitted. Please try again.';
    try {
      const confirmation = verifyRouteConfirmation(token, actor.id);
      await saveFlash(actor.id, confirmation.id, requestedLitres, justificationNote, { error: message, fromPlaceToken, toPlaceToken });
      destination = confirmationPageUrl(token);
    } catch {
      destination = searchPageUrl(fallbackFields, message);
    }
  }
  redirect(destination);
}
