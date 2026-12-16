export const REQUEST_FORM_STATE_COOKIE = 'fuel_request_form_state';

export interface RequestFormFlash {
  actorId: string;
  confirmationId: string;
  requestedLitres: string;
  justificationNote: string;
  fromPlaceToken?: string;
  toPlaceToken?: string;
  error?: string;
  notice?: string;
}

export function encodeRequestFormFlash(state: RequestFormFlash): string {
  return Buffer.from(JSON.stringify(state)).toString('base64url');
}

export function decodeRequestFormFlash(value: string | undefined): RequestFormFlash | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (
      typeof parsed !== 'object'
      || parsed === null
      || !('actorId' in parsed)
      || typeof parsed.actorId !== 'string'
      || !('confirmationId' in parsed)
      || typeof parsed.confirmationId !== 'string'
      || !('requestedLitres' in parsed)
      || typeof parsed.requestedLitres !== 'string'
      || !('justificationNote' in parsed)
      || typeof parsed.justificationNote !== 'string'
    ) return null;

    return {
      actorId: parsed.actorId,
      confirmationId: parsed.confirmationId,
      requestedLitres: parsed.requestedLitres,
      justificationNote: parsed.justificationNote,
      fromPlaceToken: 'fromPlaceToken' in parsed && typeof parsed.fromPlaceToken === 'string' ? parsed.fromPlaceToken : undefined,
      toPlaceToken: 'toPlaceToken' in parsed && typeof parsed.toPlaceToken === 'string' ? parsed.toPlaceToken : undefined,
      error: 'error' in parsed && typeof parsed.error === 'string' ? parsed.error : undefined,
      notice: 'notice' in parsed && typeof parsed.notice === 'string' ? parsed.notice : undefined,
    };
  } catch {
    return null;
  }
}
