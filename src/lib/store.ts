/**
 * Store/Repository module - all reads and writes go through this
 * Following spec Section 7: screens never touch storage directly
 * This allows swapping in a real database by changing only this module
 */

import type {
  FuelRequest,
  AuditEntry,
  User,
  AdminWeeklyCounts,
  WeeklyTotals,
  StaffTally,
  StatusBoardColumn,
  CarryOverRequest,
  CancelRequestInput,
  ExportCsvInput,
  PaginationParams,
  PaginatedResult,
  RequestStatus,
  StaffMember,
  UserRole,
  MarkProcessedInput,
  MarkStoredInput,
  DeclineRequestInput,
  WithdrawRequestInput,
  BulkProcessInput,
  ConsumptionReportInput,
  ConsumptionReport,
  ConsumptionRow,
  FuelSettings,
  FuelSettingsUpdateInput,
} from '../types';
import { can } from './policy';
import { getServerAuthProvider } from './auth-server';
import { CONFIG } from '../types';
import { toEAT, fromEAT, getWeekBoundsEAT } from './date-utils';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import type { AuditAction as PrismaAuditAction } from '@/generated/prisma/enums';
import { issueActivationCode, prisma } from './auth';
import { normalizePayrollNumber } from './auth-utils';
import { estimateRequestedFuel, isReleaseAboveAllowance } from './fuel-estimate';
import { estimateFromConfirmation, type RouteConfirmation } from './route-validation';

// ============================================
// Utility functions
// ============================================

function generateReference(): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `FR-${dateStr}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function generateId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

const requestInclude = {
  staff: true,
  processedBy: true,
  storedBy: true,
  closedBy: true,
} satisfies Prisma.FuelRequestInclude;

type RequestRecord = Prisma.FuelRequestGetPayload<{ include: typeof requestInclude }>;
type StaffRecord = Prisma.StaffGetPayload<Record<string, never>>;
type AuditRecord = Prisma.AuditEventGetPayload<{ include: { actor: true } }>;

function toDatabaseRole(role: UserRole): 'STAFF' | 'ADMIN' | 'FINANCE_MANAGER' {
  const roles = {
    staff: 'STAFF',
    admin: 'ADMIN',
    finance_manager: 'FINANCE_MANAGER',
  } as const;
  return roles[role];
}

function mapRequest(record: RequestRecord): FuelRequest {
  return {
    id: record.id,
    reference: record.reference,
    staffId: record.staffId,
    staffName: record.staff.name,
    from: record.from,
    to: record.to,
    fromLat: record.fromLat === null ? undefined : Number(record.fromLat),
    fromLon: record.fromLon === null ? undefined : Number(record.fromLon),
    fromPlaceId: record.fromPlaceId ?? undefined,
    toLat: record.toLat === null ? undefined : Number(record.toLat),
    toLon: record.toLon === null ? undefined : Number(record.toLon),
    toPlaceId: record.toPlaceId ?? undefined,
    tripType: record.tripType ?? undefined,
    baseDistanceKm: record.baseDistanceKm === null ? undefined : Number(record.baseDistanceKm),
    distanceKm: Number(record.distanceKm),
    distanceSource: record.distanceSource,
    routeResultSource: record.routeResultSource ?? undefined,
    distanceVerifiedAt: record.distanceVerifiedAt?.toISOString(),
    routeProfile: record.routeProfile ?? undefined,
    distanceOverrideReason: record.distanceOverrideReason ?? undefined,
    litresRequested: Number(record.litresRequested),
    appliedKmPerLitre: record.appliedKmPerLitre === null ? undefined : Number(record.appliedKmPerLitre),
    appliedBufferPercent: record.appliedBufferPercent === null ? undefined : Number(record.appliedBufferPercent),
    appliedMaxOverridePercent: record.appliedMaxOverridePercent === null ? undefined : Number(record.appliedMaxOverridePercent),
    appliedMaxTankLitres: record.appliedMaxTankLitres === null ? undefined : Number(record.appliedMaxTankLitres),
    recommendedLitres: record.recommendedLitres === null ? undefined : Number(record.recommendedLitres),
    variancePercent: record.variancePercent === null ? undefined : Number(record.variancePercent),
    varianceStatus: record.varianceStatus ?? undefined,
    justificationNote: record.justificationNote ?? undefined,
    status: record.status,
    version: record.version,
    submittedAt: record.submittedAt.toISOString(),
    processedAt: record.processedAt?.toISOString(),
    storedAt: record.storedAt?.toISOString(),
    processedById: record.processedById ?? undefined,
    processedByName: record.processedBy?.name,
    processingRef: record.processingRef ?? undefined,
    litresReleased: record.litresReleased === null ? undefined : Number(record.litresReleased),
    releaseNote: record.releaseNote ?? undefined,
    releaseNeedsReview: isReleaseAboveAllowance(
      record.litresReleased?.toString() ?? '',
      record.recommendedLitres?.toString(),
      record.appliedMaxOverridePercent?.toString()
    ),
    releaseVariance: record.releaseVariance,
    selfProcessed: record.selfProcessed,
    storedById: record.storedById ?? undefined,
    storedByName: record.storedBy?.name,
    selfStored: record.selfStored,
    selfReviewAck: record.selfReviewAck,
    closedKind: record.closedKind ?? undefined,
    closedAt: record.closedAt?.toISOString(),
    closedById: record.closedById ?? undefined,
    closedByName: record.closedBy?.name,
    closeNote: record.closeNote ?? undefined,
    outlierFlag: record.outlierFlag,
    raisedByFinance: record.raisedByFinance,
  };
}

function mapStaff(record: StaffRecord): StaffMember {
  return {
    id: record.id,
    code: record.code,
    name: record.name,
    role: record.role.toLowerCase() as UserRole,
    isActive: record.isActive,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function mapAudit(record: AuditRecord): AuditEntry {
  return {
    id: record.id,
    requestId: record.requestId ?? undefined,
    actorId: record.actorId,
    actorName: record.actor.name,
    actorRole: record.actorRole.toLowerCase() as UserRole,
    action: record.action,
    outcome: record.outcome,
    correlationId: record.correlationId,
    selfAction: record.selfAction,
    fromStatus: record.fromStatus ?? undefined,
    toStatus: record.toStatus ?? undefined,
    processingRef: record.processingRef ?? undefined,
    litresReleased: record.litresReleased === null ? undefined : Number(record.litresReleased),
    prevHash: record.prevHash ?? undefined,
    hash: record.hash ?? undefined,
    meta: record.meta && typeof record.meta === 'object' && !Array.isArray(record.meta)
      ? record.meta as Record<string, unknown>
      : undefined,
    timestamp: record.timestamp.toISOString(),
  };
}

function mapFuelSettings(record: Prisma.AppSettingGetPayload<Record<string, never>>): FuelSettings {
  return {
    standardKmPerLitre: record.standardKmPerLitre.toString(),
    bufferPercent: record.bufferPercent.toString(),
    maxOverridePercent: record.maxOverridePercent.toString(),
    maxTankLitres: record.maxTankLitres.toString(),
    minTripKm: record.minTripKm.toString(),
    maxKm: record.maxKm.toString(),
    samePlaceRadiusMeters: record.samePlaceRadiusMeters,
    allowSuburbs: record.allowSuburbs,
    updatedAt: record.updatedAt.toISOString(),
  };
}

function isOutlier(distanceKm: number, litres: number): boolean {
  if (distanceKm <= 0) return false;
  const lkm = litres / distanceKm;
  return lkm < CONFIG.LKM_BAND_MIN || lkm > CONFIG.LKM_BAND_MAX;
}

function sanitizeText(text: string): string {
  return text.trim().slice(0, CONFIG.MAX_LOCATION_LENGTH);
}

function validateFuelSettings(input: FuelSettingsUpdateInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const fields = [
    { key: 'standardKmPerLitre', min: '3', max: '30', scale: 1 },
    { key: 'bufferPercent', min: '0', max: '50', scale: 2 },
    { key: 'maxOverridePercent', min: '0', max: '100', scale: 2 },
    { key: 'maxTankLitres', min: '10', max: '200', scale: 1 },
    { key: 'minTripKm', min: '0.1', max: '50', scale: 1 },
    { key: 'maxKm', min: '50', max: '5000', scale: 2 },
  ] as const;

  for (const field of fields) {
    const value = input[field.key];
    if (typeof value !== 'string' || !new RegExp(`^\\d+(?:\\.\\d{1,${field.scale}})?$`).test(value)) {
      errors[field.key] = `Enter a number with at most ${field.scale} decimal place(s).`;
      continue;
    }
    const decimal = new Prisma.Decimal(value);
    if (decimal.lt(field.min) || decimal.gt(field.max)) {
      errors[field.key] = `Value must be between ${field.min} and ${field.max}.`;
    }
  }

  if (!Number.isInteger(input.samePlaceRadiusMeters)
    || input.samePlaceRadiusMeters < 0
    || input.samePlaceRadiusMeters > 2000) {
    errors.samePlaceRadiusMeters = 'Value must be a whole number between 0 and 2000.';
  }
  if (typeof input.allowSuburbs !== 'boolean') {
    errors.allowSuburbs = 'Choose whether suburbs are allowed.';
  }
  return errors;
}

// ============================================
// Store class - single export for all operations
// ============================================

export class Store {
  async getCurrentFuelSettings(): Promise<FuelSettings> {
    const record = await prisma.appSetting.findUnique({ where: { id: 1 } });
    if (!record) throw new Error('Fuel settings are not initialized.');
    return mapFuelSettings(record);
  }

  async getFuelSettings(actor: User): Promise<FuelSettings> {
    const permission = can(actor, 'view_fuel_settings', 'settings');
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to view fuel settings');
    return this.getCurrentFuelSettings();
  }

  async updateFuelSettings(
    actor: User,
    input: FuelSettingsUpdateInput
  ): Promise<{ settings?: FuelSettings; errors?: Record<string, string> }> {
    const permission = can(actor, 'manage_fuel_settings', 'settings');
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to manage fuel settings');

    const errors = validateFuelSettings(input);
    if (Object.keys(errors).length) return { errors };

    return prisma.$transaction(async tx => {
      const currentRecord = await tx.appSetting.findUnique({ where: { id: 1 } });
      if (!currentRecord) throw new Error('Fuel settings are not initialized.');
      const current = mapFuelSettings(currentRecord);
      const changes = (Object.keys(input) as Array<keyof FuelSettingsUpdateInput>)
        .filter(key => String(current[key]) !== String(input[key]))
        .map(key => ({
          key,
          oldValue: String(current[key]),
          newValue: String(input[key]),
        }));

      if (changes.length === 0) return { settings: current };

      const updated = await tx.appSetting.update({
        where: { id: 1 },
        data: {
          standardKmPerLitre: new Prisma.Decimal(input.standardKmPerLitre),
          bufferPercent: new Prisma.Decimal(input.bufferPercent),
          maxOverridePercent: new Prisma.Decimal(input.maxOverridePercent),
          maxTankLitres: new Prisma.Decimal(input.maxTankLitres),
          minTripKm: new Prisma.Decimal(input.minTripKm),
          maxKm: new Prisma.Decimal(input.maxKm),
          samePlaceRadiusMeters: input.samePlaceRadiusMeters,
          allowSuburbs: input.allowSuburbs,
        },
      });

      for (const change of changes) {
        await this.appendAudit({
          requestId: null,
          actorId: actor.id,
          actorName: actor.name,
          action: 'SETTING_CHANGED',
          meta: change,
        }, actor.role, tx);
      }

      return { settings: mapFuelSettings(updated) };
    });
  }

  // ---- Request operations ----

  async listRequests(
    actor: User,
    params: PaginationParams = { page: 1, pageSize: CONFIG.PAGE_SIZE }
  ): Promise<PaginatedResult<FuelRequest>> {
    const permission = can(actor, 'view_all_requests');
    let where: Prisma.FuelRequestWhereInput = {};

    if (!permission.allowed) {
      // Staff can only see their own
      const ownPermission = can(actor, 'view_own_requests');
      if (!ownPermission.allowed) {
        return { items: [], total: 0, page: 1, pageSize: params.pageSize, totalPages: 0 };
      }
      where = { staffId: actor.id };
    } else if (actor.role === 'admin') {
      where = { status: { not: 'Stored' } };
    } else if (actor.role === 'finance_manager') {
      where = {
        OR: [
          { status: { in: ['Processed', 'Stored'] } },
          { staffId: actor.id, status: 'Requested' },
        ],
      };
    }

    const [records, total] = await Promise.all([
      prisma.fuelRequest.findMany({
        where,
        include: requestInclude,
        orderBy: { submittedAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      prisma.fuelRequest.count({ where }),
    ]);
    const totalPages = Math.ceil(total / params.pageSize);

    return { items: records.map(mapRequest), total, page: params.page, pageSize: params.pageSize, totalPages };
  }

  async listOwnRequests(
    actor: User,
    params: PaginationParams = { page: 1, pageSize: CONFIG.PAGE_SIZE }
  ): Promise<PaginatedResult<FuelRequest>> {
    const permission = can(actor, 'view_own_requests');
    if (!permission.allowed) {
      return { items: [], total: 0, page: 1, pageSize: params.pageSize, totalPages: 0 };
    }

    const where: Prisma.FuelRequestWhereInput = { staffId: actor.id };
    const [records, total] = await Promise.all([
      prisma.fuelRequest.findMany({
        where,
        include: requestInclude,
        orderBy: { submittedAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      prisma.fuelRequest.count({ where }),
    ]);
    return {
      items: records.map(mapRequest),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.ceil(total / params.pageSize),
    };
  }

  async getRequest(actor: User, requestId: string): Promise<FuelRequest | null> {
    const record = await this.findRequestRecord(requestId);
    if (!record) return null;
    const request = mapRequest(record);

    if (
      (actor.role === 'staff' && request.staffId !== actor.id)
      || (actor.role === 'admin' && request.status === 'Stored')
      || (actor.role === 'finance_manager' && request.status === 'Requested' && request.staffId !== actor.id)
    ) {
      return null;
    }

    return request;
  }

  async createVerifiedRequest(
    actor: User,
    confirmation: RouteConfirmation,
    requestedLitresValue: string,
    justificationNote: string
  ): Promise<{ request: FuelRequest | null; error?: string; settingsChanged?: boolean }> {
    const permission = can(actor, 'submit_request');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to submit request');
    }

    const result = await prisma.$transaction(async tx => {
      const settingsRecord = await tx.appSetting.findUnique({ where: { id: 1 } });
      if (!settingsRecord) throw new Error('Fuel settings are not initialized.');
      const settings = mapFuelSettings(settingsRecord);
      if (settings.updatedAt !== confirmation.settingsUpdatedAt) {
        return {
          request: null,
          error: 'Fuel settings changed. Review the updated estimate before submitting.',
          settingsChanged: true,
        };
      }

      const routeEstimate = estimateFromConfirmation(confirmation, settings);
      const fuelEstimate = estimateRequestedFuel(
        new Prisma.Decimal(routeEstimate.distanceKm),
        settings,
        requestedLitresValue,
        justificationNote
      );
      const submittedAt = new Date();
      const record = await tx.fuelRequest.create({
        data: {
          id: randomUUID(),
          reference: generateReference(),
          staffId: actor.id,
          from: sanitizeText(confirmation.from.label),
          to: sanitizeText(confirmation.to.label),
          fromPlaceId: confirmation.from.placeId,
          toPlaceId: confirmation.to.placeId,
          tripType: confirmation.tripType,
          baseDistanceKm: new Prisma.Decimal(routeEstimate.baseDistanceKm),
          distanceKm: fuelEstimate.distanceKm,
          distanceSource: 'GEOAPIFY_ROUTE',
          routeResultSource: confirmation.routeResultSource,
          distanceVerifiedAt: new Date(confirmation.distanceVerifiedAt),
          routeProfile: 'drive',
          litresRequested: fuelEstimate.requestedLitres,
          appliedKmPerLitre: new Prisma.Decimal(settings.standardKmPerLitre),
          appliedBufferPercent: new Prisma.Decimal(settings.bufferPercent),
          appliedMaxOverridePercent: new Prisma.Decimal(settings.maxOverridePercent),
          appliedMaxTankLitres: new Prisma.Decimal(settings.maxTankLitres),
          recommendedLitres: fuelEstimate.recommendedLitres,
          variancePercent: fuelEstimate.variancePercent,
          varianceStatus: fuelEstimate.varianceStatus,
          justificationNote: fuelEstimate.justificationNote,
          releaseVariance: false,
          selfProcessed: false,
          selfStored: false,
          selfReviewAck: false,
          status: 'Requested',
          version: 1,
          submittedAt,
          outlierFlag: isOutlier(fuelEstimate.distanceKm.toNumber(), fuelEstimate.requestedLitres.toNumber()),
          raisedByFinance: actor.role === 'finance_manager',
        },
        include: requestInclude,
      });
      return { request: mapRequest(record) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!result.request) return result;

    await this.appendAudit({
      requestId: result.request.id,
      actorId: actor.id,
      actorName: actor.name,
      action: 'REQUEST_CREATED',
      fromStatus: undefined,
      toStatus: 'Requested',
      meta: {
        tripType: result.request.tripType,
        routeResultSource: result.request.routeResultSource,
        varianceStatus: result.request.varianceStatus,
      },
    }, actor.role);

    return result;
  }

  async markProcessed(actor: User, input: MarkProcessedInput): Promise<{ request: FuelRequest | null; error?: string }> {
    const record = await this.findRequestRecord(input.requestId);
    const request = record ? mapRequest(record) : null;
    if (!request) return { request: null, error: 'Request not found' };
    const permission = can(actor, 'mark_processed', 'request', request);
    if (!permission.allowed) return { request: null, error: permission.reason };
    if (request.closedKind) return { request: null, error: 'Closed requests cannot be processed' };
    if (request.status !== 'Requested') return { request: null, error: 'Only Requested requests can be processed' };
    if (request.status !== input.expectedStatus || request.version !== input.expectedVersion) {
      return { request: null, error: 'This request was changed by someone else. Refresh.' };
    }
    if (typeof input.processingRef !== 'string' || input.processingRef.trim().length < 3 || input.processingRef.trim().length > 40) {
      return { request: null, error: 'Processing reference must be 3-40 characters' };
    }
    const processingRef = input.processingRef.trim();
    if (await prisma.fuelRequest.findFirst({ where: { id: { not: request.id }, processingRef } })) {
      return { request: null, error: 'Processing reference must be unique' };
    }
    if (!Number.isFinite(input.litresReleased) || input.litresReleased <= 0 || input.litresReleased > CONFIG.MAX_LITRES
      || !/^\d+(\.\d{1,2})?$/.test(input.litresReleased.toString())) {
      return { request: null, error: 'Released litres must be positive, within limits, and have at most 2 decimal places' };
    }
    const releaseNote = input.releaseNote?.trim() ?? '';
    const releaseNeedsReview = isReleaseAboveAllowance(
      String(input.litresReleased),
      request.recommendedLitres === undefined ? undefined : String(request.recommendedLitres),
      request.appliedMaxOverridePercent === undefined ? undefined : String(request.appliedMaxOverridePercent)
    );
    if (releaseNeedsReview && (releaseNote.length < 10 || releaseNote.length > 300)) {
      return { request: null, error: 'A release note between 10 and 300 characters is required for this amount.' };
    }
    if (releaseNote && (releaseNote.length < 10 || releaseNote.length > 300)) {
      return { request: null, error: 'Release notes must be between 10 and 300 characters.' };
    }
    if (actor.role === 'admin' && request.staffId === actor.id
      && new Prisma.Decimal(String(input.litresReleased)).gt(String(request.litresRequested))) {
      return { request: null, error: 'Litres released cannot exceed the amount requested on an Admin self-raised request' };
    }

    const update = await prisma.fuelRequest.updateMany({
      where: { id: request.id, status: 'Requested', version: request.version, closedKind: null },
      data: {
        status: 'Processed',
        version: { increment: 1 },
        processedAt: new Date(),
        processedById: actor.id,
        processingRef,
        litresReleased: new Prisma.Decimal(String(input.litresReleased)),
        releaseNote: releaseNote || null,
        releaseVariance: new Prisma.Decimal(String(input.litresReleased))
          .minus(String(request.litresRequested))
          .abs()
          .div(String(request.litresRequested))
          .mul(100)
          .gt(CONFIG.VARIANCE_THRESHOLD_PERCENT),
        selfProcessed: request.staffId === actor.id || request.raisedByFinance,
      },
    });
    if (update.count === 0) return { request: null, error: 'This request was changed by someone else. Refresh.' };
    const updated = await prisma.fuelRequest.findUnique({ where: { id: request.id }, include: requestInclude });
    if (!updated) throw new Error('Updated request could not be loaded');
    const updatedRequest = mapRequest(updated);

    await this.appendAudit({
      requestId: updatedRequest.id, actorId: actor.id, actorName: actor.name,
      action: 'REQUEST_PROCESSED', fromStatus: 'Requested', toStatus: 'Processed',
      processingRef: updatedRequest.processingRef, litresReleased: updatedRequest.litresReleased,
      meta: {
        raisedByFinance: updatedRequest.raisedByFinance,
        selfProcessed: updatedRequest.selfProcessed,
        releaseNeedsReview: updatedRequest.releaseNeedsReview,
        releaseNote: updatedRequest.releaseNote,
      },
    }, actor.role);
    return { request: updatedRequest };
  }

  async markStored(actor: User, input: MarkStoredInput): Promise<{ request: FuelRequest | null; error?: string }> {
    const record = await this.findRequestRecord(input.requestId);
    const request = record ? mapRequest(record) : null;
    if (!request) return { request: null, error: 'Request not found' };
    const permission = can(actor, 'mark_stored', 'request', request);
    if (!permission.allowed) return { request: null, error: permission.reason };
    if (request.closedKind) return { request: null, error: 'Closed requests cannot be stored' };
    if (request.status !== 'Processed') return { request: null, error: 'Only Processed requests can be stored' };
    if (request.status !== input.expectedStatus || request.version !== input.expectedVersion) {
      return { request: null, error: 'This request was changed by someone else. Refresh.' };
    }
    const selfStored = request.staffId === actor.id;
    const requiresSelfReview = request.selfProcessed || selfStored;
    if (requiresSelfReview && input.selfReviewAck !== true) {
      return { request: null, error: 'Self-review acknowledgement is required' };
    }

    const update = await prisma.fuelRequest.updateMany({
      where: { id: request.id, status: 'Processed', version: request.version, closedKind: null },
      data: {
        status: 'Stored',
        version: { increment: 1 },
        storedAt: new Date(),
        storedById: actor.id,
        selfStored,
        selfReviewAck: requiresSelfReview && input.selfReviewAck === true,
      },
    });
    if (update.count === 0) return { request: null, error: 'This request was changed by someone else. Refresh.' };
    const updated = await prisma.fuelRequest.findUnique({ where: { id: request.id }, include: requestInclude });
    if (!updated) throw new Error('Updated request could not be loaded');

    await this.appendAudit({
      requestId: request.id, actorId: actor.id, actorName: actor.name,
      action: 'REQUEST_STORED', fromStatus: 'Processed', toStatus: 'Stored',
    }, actor.role);
    return { request: mapRequest(updated) };
  }

  async declineRequest(actor: User, input: DeclineRequestInput): Promise<{ request: FuelRequest | null; error?: string }> {
    const record = await this.findRequestRecord(input.requestId);
    const request = record ? mapRequest(record) : null;
    if (!request) return { request: null, error: 'Request not found' };
    const permission = can(actor, 'decline_request', 'request', request);
    if (!permission.allowed) return { request: null, error: permission.reason };
    if (request.closedKind) return { request: null, error: 'Closed requests cannot be declined' };
    if (request.status !== 'Requested') return { request: null, error: 'Can only decline Requested requests' };
    if (request.status !== input.expectedStatus || request.version !== input.expectedVersion) {
      return { request: null, error: 'This request was changed by someone else. Refresh.' };
    }
    const closeNote = typeof input.closeNote === 'string' ? input.closeNote.trim() : '';
    if (closeNote.length > 300) {
      return { request: null, error: 'Close note must not exceed 300 characters' };
    }
    const update = await prisma.fuelRequest.updateMany({
      where: { id: request.id, status: 'Requested', version: request.version, closedKind: null },
      data: {
        version: { increment: 1 },
        closedKind: 'DECLINED',
        closedAt: new Date(),
        closedById: actor.id,
        closeNote: closeNote || null,
      },
    });
    if (update.count === 0) return { request: null, error: 'This request was changed by someone else. Refresh.' };
    const updated = await prisma.fuelRequest.findUnique({ where: { id: request.id }, include: requestInclude });
    if (!updated) throw new Error('Updated request could not be loaded');
    const updatedRequest = mapRequest(updated);
    await this.appendAudit({
      requestId: request.id, actorId: actor.id, actorName: actor.name,
      action: 'REQUEST_DECLINED', fromStatus: 'Requested', toStatus: 'Requested',
      meta: { closeNote: updatedRequest.closeNote },
    }, actor.role);
    return { request: updatedRequest };
  }

  async withdrawRequest(actor: User, input: WithdrawRequestInput): Promise<{ request: FuelRequest | null; error?: string }> {
    const record = await this.findRequestRecord(input.requestId);
    const request = record ? mapRequest(record) : null;
    if (!request) return { request: null, error: 'Request not found' };
    const permission = can(actor, 'withdraw_request', 'request', request);
    if (!permission.allowed) return { request: null, error: permission.reason };
    if (request.status !== 'Requested') return { request: null, error: 'Can only withdraw Requested requests' };
    if (request.status !== input.expectedStatus || request.version !== input.expectedVersion) {
      return { request: null, error: 'This request was changed by someone else. Refresh.' };
    }
    const update = await prisma.fuelRequest.updateMany({
      where: { id: request.id, status: 'Requested', version: request.version, closedKind: null },
      data: {
        version: { increment: 1 },
        closedKind: 'WITHDRAWN',
        closedAt: new Date(),
        closedById: actor.id,
        closeNote: input.closeNote?.trim() || null,
      },
    });
    if (update.count === 0) return { request: null, error: 'This request was changed by someone else. Refresh.' };
    const updated = await prisma.fuelRequest.findUnique({ where: { id: request.id }, include: requestInclude });
    if (!updated) throw new Error('Updated request could not be loaded');
    await this.appendAudit({
      requestId: request.id, actorId: actor.id, actorName: actor.name,
      action: 'REQUEST_WITHDRAWN', fromStatus: 'Requested', toStatus: 'Requested',
    }, actor.role);
    return { request: mapRequest(updated) };
  }

  async bulkProcess(actor: User, input: BulkProcessInput): Promise<{ processed: string[]; errors: Record<string, string> }> {
    const permission = can(actor, 'bulk_process');
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to bulk process');
    if (input.items.length > CONFIG.BULK_PROCESS_MAX) throw new Error(`Bulk process limit is ${CONFIG.BULK_PROCESS_MAX}`);

    const processed: string[] = [];
    const errors: Record<string, string> = {};
    for (const item of input.items) {
      const request = await this.getRequest(actor, item.requestId);
      if (request?.staffId === actor.id) {
        errors[item.requestId] = 'Cannot bulk-process a self-raised request';
        continue;
      }
      const result = await this.markProcessed(actor, {
        requestId: item.requestId,
        expectedStatus: 'Requested',
        expectedVersion: item.expectedVersion,
        processingRef: item.processingRef,
        litresReleased: item.litresReleased,
        releaseNote: item.releaseNote,
      });
      if (result.request) processed.push(result.request.id);
      else if (result.error) errors[item.requestId] = result.error;
    }
    return { processed, errors };
  }

  async cancelRequest(actor: User, input: CancelRequestInput): Promise<{ request: FuelRequest | null; error?: string }> {
    const record = await this.findRequestRecord(input.requestId);
    const request = record ? mapRequest(record) : null;
    if (!request) {
      return { request: null, error: 'Request not found' };
    }

    // Check permissions
    const permission = can(actor, 'cancel_own_request', 'request', request);
    if (!permission.allowed) {
      return { request: null, error: permission.reason ?? 'Not authorized' };
    }

    // Check current status matches expected
    if (request.status !== input.expectedStatus) {
      return { request: null, error: 'This request was changed by someone else. Refresh.' };
    }

    // Check version matches
    if (request.version !== input.expectedVersion) {
      return { request: null, error: 'This request was changed by someone else. Refresh.' };
    }

    // Can only cancel if Requested
    if (request.status !== 'Requested') {
      return { request: null, error: 'Can only cancel Requested requests' };
    }

    // Withdrawals are closed requests and must not remain in active queues.
    const fromStatus = request.status;
    const update = await prisma.fuelRequest.updateMany({
      where: { id: request.id, status: 'Requested', version: request.version, closedKind: null },
      data: {
        version: { increment: 1 },
        closedKind: 'WITHDRAWN',
        closedAt: new Date(),
        closedById: actor.id,
      },
    });
    if (update.count === 0) return { request: null, error: 'This request was changed by someone else. Refresh.' };
    const updated = await prisma.fuelRequest.findUnique({ where: { id: request.id }, include: requestInclude });
    if (!updated) throw new Error('Updated request could not be loaded');

    // Audit log
    await this.appendAudit({
      requestId: request.id,
      actorId: actor.id,
      actorName: actor.name,
      action: 'REQUEST_WITHDRAWN',
      fromStatus,
      toStatus: 'Requested',
    }, actor.role);

    return { request: mapRequest(updated) };
  }

  private async findRequests(
    where: Prisma.FuelRequestWhereInput,
    orderBy?: Prisma.FuelRequestOrderByWithRelationInput
  ): Promise<FuelRequest[]> {
    const records = await prisma.fuelRequest.findMany({ where, include: requestInclude, orderBy });
    return records.map(mapRequest);
  }

  private async findRequestRecord(id: string): Promise<RequestRecord | null> {
    if (!isUuid(id)) return null;
    return prisma.fuelRequest.findUnique({ where: { id }, include: requestInclude });
  }

  // ---- Finance Dashboard operations ----

  async getAdminWeeklyCounts(actor: User, weekStart: Date): Promise<AdminWeeklyCounts> {
    if (actor.role !== 'admin') {
      throw new Error('Only Admin can view the Admin weekly counts');
    }

    const bounds = getWeekBoundsEAT(weekStart);
    const [requested, processed] = await Promise.all([
      prisma.fuelRequest.count({
        where: {
          submittedAt: { gte: bounds.weekStart, lte: bounds.weekEnd },
          status: 'Requested',
          closedKind: null,
        },
      }),
      prisma.fuelRequest.count({
        where: {
          submittedAt: { gte: bounds.weekStart, lte: bounds.weekEnd },
          status: 'Processed',
          closedKind: null,
        },
      }),
    ]);

    await this.appendAudit({
      requestId: 'report',
      actorId: actor.id,
      actorName: actor.name,
      action: 'REPORT_VIEWED',
      meta: { kind: 'admin-weekly-counts', weekStart: bounds.weekStart.toISOString() },
    }, actor.role);

    return {
      weekStart: bounds.weekStart.toISOString(),
      weekEnd: bounds.weekEnd.toISOString(),
      requested,
      processed,
    };
  }

  async getWeeklyTotals(actor: User, weekStart: Date): Promise<WeeklyTotals> {
    const permission = actor.role === 'finance_manager' && can(actor, 'view_all_requests').allowed;
    if (!permission) {
      throw new Error('Only Finance Manager can view weekly totals');
    }

    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekStartEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);

    const weekStartDate = fromEAT(weekStartEAT);
    const weekEndDate = fromEAT(weekEndEAT);
    const weekRequests = await this.findRequests({
      submittedAt: { gte: weekStartDate, lte: weekEndDate },
    });

    const activeRequests = weekRequests.filter(request => !request.closedKind);
    const releasedRequests = activeRequests.filter(request => request.status === 'Processed' || request.status === 'Stored');
    const totalLitresRequested = activeRequests.reduce((sum, r) => sum + r.litresRequested, 0);
    const totalLitresReleased = releasedRequests.reduce((sum, r) => {
      return sum + (r.litresReleased ?? r.litresRequested);
    }, 0);
    const totalKm = activeRequests.reduce((sum, r) => sum + r.distanceKm, 0);
    const releasedKm = releasedRequests.reduce((sum, r) => sum + r.distanceKm, 0);
    const requestCount = activeRequests.length;
    const overallLkm = releasedKm > 0 ? totalLitresReleased / releasedKm : 0;

    return {
      weekStart: weekStartDate.toISOString(),
      weekEnd: weekEndDate.toISOString(),
      totalLitresRequested,
      totalLitresReleased,
      totalKm,
      requestCount,
      overallLkm,
    };
  }

  async getStaffTally(actor: User, weekStart: Date): Promise<StaffTally[]> {
    const permission = can(actor, 'view_staff_tally');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Only Finance Manager can view the per-staff tally');
    }

    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekStartEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);

    const weekRequests = await this.findRequests({
      submittedAt: { gte: fromEAT(weekStartEAT), lte: fromEAT(weekEndEAT) },
    });

    // Group by staff
    const staffMap = new Map<string, StaffTally>();
    const releasedRecommendationTotals = new Map<string, { released: Prisma.Decimal; recommended: Prisma.Decimal }>();

    for (const request of weekRequests) {
      let tally = staffMap.get(request.staffId);
      if (!tally) {
        tally = {
          staffId: request.staffId,
          staffName: request.staffName,
          requests: 0,
          totalKm: 0,
          releasedKm: 0,
          totalLitresRequested: 0,
          totalLitresReleased: 0,
          difference: 0,
          totalRecommendedLitres: 0,
          releasedAgainstRecommendedPercent: 0,
          highVarianceRequests: 0,
          lkm: 0,
          statusCounts: { Requested: 0, Processed: 0, Stored: 0 },
          closedCounts: { DECLINED: 0, WITHDRAWN: 0 },
          outlierFlag: false,
        };
        staffMap.set(request.staffId, tally);
        releasedRecommendationTotals.set(request.staffId, {
          released: new Prisma.Decimal(0),
          recommended: new Prisma.Decimal(0),
        });
      }

      if (request.closedKind) {
        tally.closedCounts[request.closedKind] += 1;
        continue;
      }

      tally.requests += 1;
      tally.totalKm += request.distanceKm;
      tally.totalLitresRequested += request.litresRequested;
      if (request.recommendedLitres !== undefined) {
        tally.totalRecommendedLitres = new Prisma.Decimal(String(tally.totalRecommendedLitres))
          .plus(String(request.recommendedLitres)).toNumber();
        if (request.varianceStatus === 'HIGH_VARIANCE') tally.highVarianceRequests += 1;
      }
      if (request.status === 'Processed' || request.status === 'Stored') {
        tally.totalLitresReleased += request.litresReleased ?? request.litresRequested;
        tally.releasedKm += request.distanceKm;
        if (request.recommendedLitres !== undefined) {
          const totals = releasedRecommendationTotals.get(request.staffId);
          if (totals) {
            totals.released = totals.released.plus(String(request.litresReleased ?? request.litresRequested));
            totals.recommended = totals.recommended.plus(String(request.recommendedLitres));
          }
        }
      }
      tally.statusCounts[request.status] += 1;
      if (request.outlierFlag) tally.outlierFlag = true;
    }

    // Calculate L/km for each staff
    for (const tally of staffMap.values()) {
      tally.difference = tally.totalLitresReleased - tally.totalLitresRequested;
      tally.lkm = tally.releasedKm > 0 ? tally.totalLitresReleased / tally.releasedKm : 0;
      const totals = releasedRecommendationTotals.get(tally.staffId);
      if (totals && totals.recommended.gt(0)) {
        tally.releasedAgainstRecommendedPercent = totals.released
          .div(totals.recommended)
          .mul(100)
          .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
          .toNumber();
      }
    }

    // Convert to array and sort by name
    return Array.from(staffMap.values()).sort((a, b) => a.staffName.localeCompare(b.staffName));
  }

  async getStatusBoard(actor: User, weekStart: Date): Promise<StatusBoardColumn[]> {
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized');
    }

    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekStartEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);

    const weekRequests = await this.findRequests({
      submittedAt: { gte: fromEAT(weekStartEAT), lte: fromEAT(weekEndEAT) },
    });

    const columns: StatusBoardColumn[] = [
      { status: 'Requested', requests: [] },
      { status: 'Processed', requests: [] },
      { status: 'Stored', requests: [] },
    ];

    for (const request of weekRequests) {
      if (request.closedKind) continue;
      if (actor.role === 'admin' && request.status === 'Stored') continue;
      if (actor.role === 'finance_manager' && request.status === 'Requested' && request.staffId !== actor.id) continue;
      const column = columns.find(c => c.status === request.status);
      if (column) {
        column.requests.push(request);
      }
    }

    // Sort each column by submittedAt descending
    for (const column of columns) {
      column.requests.sort((a, b) =>
        new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
      );
    }

    return columns;
  }

  async getCarryOver(actor: User): Promise<CarryOverRequest[]> {
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized');
    }

    const now = new Date();
    const currentWeekBounds = getWeekBoundsEAT(now);
    // Find requests from previous weeks that are not Stored
    const carryOver = (await this.findRequests({
      submittedAt: { lt: currentWeekBounds.weekStart },
      closedKind: null,
      ...(actor.role === 'finance_manager'
        ? { OR: [{ status: 'Processed' }, { status: 'Requested', staffId: actor.id }] }
        : { status: { in: ['Requested', 'Processed'] } }),
    }, { submittedAt: 'asc' }))
      .map(r => {
        const requestWeekStart = getWeekBoundsEAT(new Date(r.submittedAt)).weekStart;
        const weeksDiff = Math.floor(
          (currentWeekBounds.weekStart.getTime() - requestWeekStart.getTime()) / (7 * 24 * 60 * 60 * 1000)
        );
        return { ...r, weeksOverdue: weeksDiff };
      });

    return carryOver;
  }

  async getConsumptionReport(actor: User, input: ConsumptionReportInput): Promise<ConsumptionReport> {
    const permission = can(actor, 'view_consumption_report');
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to view consumption report');

    const reportStart = new Date(input.startDate);
    const reportEnd = new Date(input.endDate);
    const periodLength = reportEnd.getTime() - reportStart.getTime() + 1;
    if (!Number.isFinite(periodLength) || periodLength <= 0 || periodLength > 366 * 24 * 60 * 60 * 1000) {
      throw new Error('Consumption report period must be valid and no longer than 366 days.');
    }
    const previousEnd = new Date(reportStart.getTime() - 1);
    const previousStart = new Date(previousEnd.getTime() - periodLength + 1);
    const eligibleWhere = {
      status: { in: ['Processed', 'Stored'] },
      closedKind: null,
    } satisfies Prisma.FuelRequestWhereInput;
    const [periodRequests, previousRequests] = await Promise.all([
      this.findRequests({
        ...eligibleWhere,
        processedAt: { gte: reportStart, lte: reportEnd },
      }),
      this.findRequests({
        ...eligibleWhere,
        processedAt: { gte: previousStart, lte: previousEnd },
      }),
    ]);

    const previousReleasedByStaff = new Map<string, number>();
    for (const request of previousRequests) {
      previousReleasedByStaff.set(
        request.staffId,
        (previousReleasedByStaff.get(request.staffId) ?? 0) + (request.litresReleased ?? request.litresRequested)
      );
    }
    const previousTotalReleased = previousRequests.reduce(
      (sum, request) => sum + (request.litresReleased ?? request.litresRequested),
      0
    );
    const percentageChange = (current: number, previous: number) => previous > 0
      ? (current - previous) / previous * 100
      : current > 0 ? 100 : 0;

    const staffMap = new Map<string, ConsumptionRow>();
    for (const request of periodRequests) {
      let row = staffMap.get(request.staffId);
      if (!row) {
        row = {
          staffId: request.staffId,
          staffName: request.staffName,
          requests: 0,
          totalKm: 0,
          totalLitresRequested: 0,
          totalLitresReleased: 0,
          totalRecommendedLitres: 0,
          releasedAgainstRecommendedPercent: 0,
          difference: 0,
          avgLitresPerRequest: 0,
          largestSingleRelease: 0,
          lkm: 0,
          shareOfTotalLitres: 0,
          changeVsPreviousPeriod: 0,
          flags: { outsideLkmBand: false, varianceCount: 0, highVarianceCount: 0, selfProcessedCount: 0 },
        };
        staffMap.set(request.staffId, row);
      }
      const released = request.litresReleased ?? request.litresRequested;
      row.requests += 1;
      row.totalKm += request.distanceKm;
      row.totalLitresRequested += request.litresRequested;
      row.totalLitresReleased += released;
      if (request.recommendedLitres !== undefined) {
        row.totalRecommendedLitres = new Prisma.Decimal(String(row.totalRecommendedLitres))
          .plus(String(request.recommendedLitres)).toNumber();
      }
      row.largestSingleRelease = Math.max(row.largestSingleRelease, released);
      if (request.releaseVariance) row.flags.varianceCount += 1;
      if (request.varianceStatus === 'HIGH_VARIANCE') row.flags.highVarianceCount += 1;
      if (request.selfProcessed) row.flags.selfProcessedCount += 1;
      if (request.outlierFlag) row.flags.outsideLkmBand = true;
    }

    const rows = Array.from(staffMap.values()).map(row => {
      const lkm = row.totalKm > 0 ? row.totalLitresReleased / row.totalKm : 0;
      return {
        ...row,
        difference: row.totalLitresReleased - row.totalLitresRequested,
        avgLitresPerRequest: row.requests > 0 ? row.totalLitresReleased / row.requests : 0,
        changeVsPreviousPeriod: percentageChange(
          row.totalLitresReleased,
          previousReleasedByStaff.get(row.staffId) ?? 0
        ),
        releasedAgainstRecommendedPercent: row.totalRecommendedLitres > 0
          ? new Prisma.Decimal(String(row.totalLitresReleased))
            .div(String(row.totalRecommendedLitres))
            .mul(100)
            .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
            .toNumber()
          : 0,
        lkm: input.showKmPerLitre ? (lkm > 0 ? 1 / lkm : 0) : lkm,
      };
    });
    const totalReleased = rows.reduce((sum, row) => sum + row.totalLitresReleased, 0);
    const rowsWithShare = rows.map(row => ({
      ...row,
      shareOfTotalLitres: totalReleased > 0 ? row.totalLitresReleased / totalReleased * 100 : 0,
    })).sort((a, b) => a.staffName.localeCompare(b.staffName));

    const fleetKm = periodRequests.reduce((sum, request) => sum + request.distanceKm, 0);
    const fleetReleased = periodRequests.reduce((sum, request) => sum + (request.litresReleased ?? request.litresRequested), 0);
    const fleetRecommended = periodRequests.reduce(
      (sum, request) => sum.plus(request.recommendedLitres === undefined ? 0 : String(request.recommendedLitres)),
      new Prisma.Decimal(0)
    );
    const fleetLkm = fleetKm > 0 ? fleetReleased / fleetKm : 0;
    const lkmValues = rowsWithShare
      .map(row => row.totalKm > 0 ? row.totalLitresReleased / row.totalKm : 0)
      .filter(value => value > 0)
      .sort((a, b) => a - b);
    const medianLkm = lkmValues.length === 0 ? 0 : lkmValues.length % 2 === 1
      ? lkmValues[Math.floor(lkmValues.length / 2)]
      : (lkmValues[lkmValues.length / 2 - 1] + lkmValues[lkmValues.length / 2]) / 2;

    const fleetRow: ConsumptionReport['fleetRow'] = {
      staffId: 'FLEET',
      staffName: 'Fleet',
      requests: periodRequests.length,
      totalKm: fleetKm,
      totalLitresRequested: periodRequests.reduce((sum, request) => sum + request.litresRequested, 0),
      totalLitresReleased: fleetReleased,
      totalRecommendedLitres: fleetRecommended.toNumber(),
      releasedAgainstRecommendedPercent: fleetRecommended.gt(0)
        ? new Prisma.Decimal(String(fleetReleased))
          .div(fleetRecommended)
          .mul(100)
          .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
          .toNumber()
        : 0,
      difference: fleetReleased - periodRequests.reduce((sum, request) => sum + request.litresRequested, 0),
      avgLitresPerRequest: periodRequests.length > 0 ? fleetReleased / periodRequests.length : 0,
      largestSingleRelease: periodRequests.reduce((max, request) => Math.max(max, request.litresReleased ?? request.litresRequested), 0),
      lkm: input.showKmPerLitre ? (fleetLkm > 0 ? 1 / fleetLkm : 0) : fleetLkm,
      shareOfTotalLitres: 100,
      changeVsPreviousPeriod: percentageChange(fleetReleased, previousTotalReleased),
      flags: {
        outsideLkmBand: false,
        varianceCount: periodRequests.filter(request => request.releaseVariance).length,
        highVarianceCount: periodRequests.filter(request => request.varianceStatus === 'HIGH_VARIANCE').length,
        selfProcessedCount: periodRequests.filter(request => request.selfProcessed).length,
      },
      medianLkm,
    };

    const outliers = periodRequests
      .filter(request => isOutlier(request.distanceKm, request.litresReleased ?? request.litresRequested))
      .map(request => ({
        staffId: request.staffId,
        staffName: request.staffName,
        requestId: request.id,
        reference: request.reference,
        lkm: request.distanceKm > 0 ? (request.litresReleased ?? request.litresRequested) / request.distanceKm : 0,
      }));

    await this.appendAudit({
      requestId: 'report', actorId: actor.id, actorName: actor.name,
      action: 'REPORT_VIEWED', meta: { periodType: input.periodType, startDate: input.startDate, endDate: input.endDate },
    }, actor.role);

    return {
      periodType: input.periodType,
      startDate: input.startDate,
      endDate: input.endDate,
      basis: 'Fuel counted is litres released on Processed and Stored requests. The period is based on processedAt in East Africa Time. Kilometres are the expected route distance, not an odometer reading.',
      rows: rowsWithShare,
      fleetRow,
      requests: periodRequests,
      outliers,
    };
  }

  async getSelfConsumption(actor: User, input: ConsumptionReportInput): Promise<ConsumptionReport> {
    const permission = can(actor, 'view_self_consumption');
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to view own consumption');
    const ownRequests = await this.findRequests({
      staffId: actor.id,
      status: { in: ['Processed', 'Stored'] },
      closedKind: null,
      processedAt: { gte: new Date(input.startDate), lte: new Date(input.endDate) },
    });
    const ownReleased = ownRequests.reduce((sum, request) => sum + (request.litresReleased ?? request.litresRequested), 0);
    const ownRequested = ownRequests.reduce((sum, request) => sum + request.litresRequested, 0);
    const ownKm = ownRequests.reduce((sum, request) => sum + request.distanceKm, 0);
    const ownLkm = ownKm > 0 ? ownReleased / ownKm : 0;
    const row: ConsumptionRow = {
      staffId: actor.id,
      staffName: actor.name,
      requests: ownRequests.length,
      totalKm: ownKm,
      totalLitresRequested: ownRequested,
      totalLitresReleased: ownReleased,
      totalRecommendedLitres: ownRequests.reduce(
        (sum, request) => sum.plus(request.recommendedLitres === undefined ? 0 : String(request.recommendedLitres)),
        new Prisma.Decimal(0)
      ).toNumber(),
      releasedAgainstRecommendedPercent: 0,
      difference: ownReleased - ownRequested,
      avgLitresPerRequest: ownRequests.length > 0 ? ownReleased / ownRequests.length : 0,
      largestSingleRelease: ownRequests.reduce((max, request) => Math.max(max, request.litresReleased ?? request.litresRequested), 0),
      lkm: input.showKmPerLitre ? (ownLkm > 0 ? 1 / ownLkm : 0) : ownLkm,
      shareOfTotalLitres: 100,
      changeVsPreviousPeriod: 0,
      flags: {
        outsideLkmBand: ownRequests.some(request => request.outlierFlag),
        varianceCount: ownRequests.filter(request => request.releaseVariance).length,
        highVarianceCount: ownRequests.filter(request => request.varianceStatus === 'HIGH_VARIANCE').length,
        selfProcessedCount: ownRequests.filter(request => request.selfProcessed).length,
      },
    };
    if (row.totalRecommendedLitres > 0) {
      row.releasedAgainstRecommendedPercent = new Prisma.Decimal(String(ownReleased))
        .div(String(row.totalRecommendedLitres))
        .mul(100)
        .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
        .toNumber();
    }
    await this.appendAudit({
      requestId: 'report',
      actorId: actor.id,
      actorName: actor.name,
      action: 'REPORT_VIEWED',
      meta: { periodType: input.periodType, startDate: input.startDate, endDate: input.endDate, ownData: true },
    }, actor.role);
    return {
      periodType: input.periodType,
      startDate: input.startDate,
      endDate: input.endDate,
      basis: 'Fuel counted is litres released on Processed and Stored requests. The period is based on processedAt in East Africa Time. Kilometres are the expected route distance, not an odometer reading.',
      rows: ownRequests.length > 0 ? [row] : [],
      fleetRow: { ...row, staffId: 'FLEET', staffName: 'Fleet', medianLkm: ownLkm },
      requests: ownRequests,
      outliers: ownRequests
        .filter(request => isOutlier(request.distanceKm, request.litresReleased ?? request.litresRequested))
        .map(request => ({
          staffId: request.staffId,
          staffName: request.staffName,
          requestId: request.id,
          reference: request.reference,
          lkm: request.distanceKm > 0 ? (request.litresReleased ?? request.litresRequested) / request.distanceKm : 0,
        })),
    };
  }

  async exportCsv(actor: User, input: ExportCsvInput): Promise<{ csv: string; filename: string }> {
    const permission = can(actor, 'export_csv');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to export CSV');
    }

    const weekStart = new Date(input.weekStart);
    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekStartEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);

    const weekRequests = await this.findRequests(
      {
        submittedAt: { gte: fromEAT(weekStartEAT), lte: fromEAT(weekEndEAT) },
        OR: [
          { status: { in: ['Processed', 'Stored'] } },
          { status: 'Requested', staffId: actor.id },
        ],
      },
      { submittedAt: 'asc' }
    );

    // Build CSV with formula neutralization
    const headers = [
      'Ref', 'Date (EAT)', 'Staff', 'From', 'To', 'Trip Type', 'Distance km',
      'Distance Source', 'Recommended Litres', 'Requested Litres', 'Variance Percent',
      'Variance Status', 'Justification Note', 'Litres Released', 'Release Note',
      'Processing Reference', 'Status', 'Self-Raised', 'Self-Processed', 'Self-Stored', 'Decline Note',
    ];
    const rows = weekRequests.map(r => {
      const eatDate = toEAT(new Date(r.submittedAt));
      const dateStr = eatDate.toISOString().slice(0, 16).replace('T', ' ');

      return [
        this.neutralizeCsv(r.reference),
        this.neutralizeCsv(dateStr),
        this.neutralizeCsv(r.staffName),
        this.neutralizeCsv(r.from),
        this.neutralizeCsv(r.to),
        this.neutralizeCsv(r.tripType ?? ''),
        this.neutralizeCsv(r.distanceKm.toFixed(2)),
        this.neutralizeCsv(r.distanceSource ?? 'LEGACY_MANUAL'),
        this.neutralizeCsv(r.recommendedLitres?.toFixed(1) ?? ''),
        this.neutralizeCsv(r.litresRequested.toFixed(2)),
        this.neutralizeCsv(r.variancePercent?.toFixed(1) ?? ''),
        this.neutralizeCsv(r.varianceStatus ?? ''),
        this.neutralizeCsv(r.justificationNote ?? ''),
        this.neutralizeCsv(r.litresReleased?.toFixed(2) ?? ''),
        this.neutralizeCsv(r.releaseNote ?? ''),
        this.neutralizeCsv(r.processingRef ?? ''),
        this.neutralizeCsv(r.status),
        this.neutralizeCsv(String(r.raisedByFinance || r.selfProcessed)),
        this.neutralizeCsv(String(r.selfProcessed)),
        this.neutralizeCsv(String(r.selfStored)),
        this.neutralizeCsv(r.closedKind === 'DECLINED' ? r.closeNote ?? '' : ''),
      ];
    });

    const csvContent = [
      headers.map(h => `"${h}"`).join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(',')),
    ].join('\n');

    // Audit log export
    await this.appendAudit({
      requestId: 'export',
      actorId: actor.id,
      actorName: actor.name,
      action: 'CSV_EXPORTED',
      fromStatus: undefined,
      toStatus: 'Requested',
    }, actor.role);

    const weekStr = weekStartEAT.toISOString().slice(0, 10);
    return {
      csv: csvContent,
      filename: `fuel-requisition-${weekStr}.csv`,
    };
  }

  async exportConsumptionCsv(
    actor: User,
    input: ConsumptionReportInput
  ): Promise<{ csv: string; filename: string }> {
    const permission = can(actor, 'export_csv');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to export CSV');
    }

    const report = await this.getConsumptionReport(actor, input);
    const headers = [
      'Request Ref', 'Processed Date (EAT)', 'Staff', 'From', 'To', 'Distance km',
      'Distance Source', 'Route Result Source', 'Trip Type', 'Manual Override Reason',
      'Recommended Litres', 'Requested Litres', 'Variance Percent', 'Variance Status',
      'Justification Note', 'Litres Released', 'Release Note', 'Difference', 'Litres per km',
      'Status', 'Processing Reference', 'Release Variance', 'Self-Raised',
      'Self-Processed', 'Self-Stored',
    ];
    const rows = report.requests.map(request => {
      const released = request.litresReleased ?? request.litresRequested;
      const processedAt = request.processedAt
        ? toEAT(new Date(request.processedAt)).toISOString().slice(0, 16).replace('T', ' ')
        : '';
      return [
        request.reference,
        processedAt,
        request.staffName,
        request.from,
        request.to,
        request.distanceKm.toFixed(2),
        request.distanceSource ?? 'LEGACY_MANUAL',
        request.routeResultSource ?? '',
        request.tripType ?? '',
        request.distanceOverrideReason ?? '',
        request.recommendedLitres?.toFixed(1) ?? '',
        request.litresRequested.toFixed(2),
        request.variancePercent?.toFixed(1) ?? '',
        request.varianceStatus ?? '',
        request.justificationNote ?? '',
        released.toFixed(2),
        request.releaseNote ?? '',
        (released - request.litresRequested).toFixed(2),
        request.distanceKm > 0 ? (released / request.distanceKm).toFixed(3) : '',
        request.status,
        request.processingRef ?? '',
        String(request.releaseVariance),
        String(request.raisedByFinance || request.selfProcessed),
        String(request.selfProcessed),
        String(request.selfStored),
      ].map(value => this.neutralizeCsv(value));
    });

    await this.appendAudit({
      requestId: 'export',
      actorId: actor.id,
      actorName: actor.name,
      action: 'CSV_EXPORTED',
      meta: { kind: 'consumption', startDate: input.startDate, endDate: input.endDate },
    }, actor.role);

    const csv = [
      headers.map(header => `"${header}"`).join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(',')),
    ].join('\n');
    const start = toEAT(new Date(input.startDate)).toISOString().slice(0, 10);
    const end = toEAT(new Date(input.endDate)).toISOString().slice(0, 10);
    return { csv, filename: `fuel-consumption-${start}-to-${end}.csv` };
  }

  private neutralizeCsv(value: string): string {
    // Neutralize spreadsheet formulas: prefix with ' if starts with =, +, -, @
    let sanitized = String(value).replace(/["]/g, '""'); // Escape quotes
    if (/^[\=\+\-\@]/.test(sanitized)) {
      sanitized = `'` + sanitized;
    }
    return sanitized;
  }

  // ---- Staff Register operations ----

  async listStaff(actor: User): Promise<StaffMember[]> {
    const permission = actor.role === 'admin'
      ? can(actor, 'view_all_requests') // Admin can list staff if they can view all requests
      : { allowed: false, reason: 'Only Admin can manage staff' };
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to manage staff');
    }
    const records = await prisma.staff.findMany({ where: { role: 'STAFF' }, orderBy: { name: 'asc' } });
    return records.map(mapStaff);
  }

  async addStaff(actor: User, staff: Omit<StaffMember, 'id'>): Promise<StaffMember> {
    if (staff.role !== 'staff') {
      throw new Error('Admin can only create staff accounts');
    }
    const permission = can(actor, 'create_staff', 'staff', undefined, { ...staff, id: '' });
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to manage staff');
    }
    const normalizedCode = normalizePayrollNumber(staff.code);
    if (!normalizedCode.valid || !normalizedCode.canonical) {
      throw new Error('Payroll number must use the ASL-PF001 format');
    }

    const record = await prisma.staff.create({
      data: { code: normalizedCode.canonical, name: staff.name, role: 'STAFF', isActive: staff.isActive },
    });
    const newStaff = mapStaff(record);
    await this.appendAudit({
      requestId: 'staff',
      actorId: actor.id,
      actorName: actor.name,
      action: 'STAFF_CREATED',
      meta: { staffId: newStaff.id, code: newStaff.code },
    }, actor.role);
    return newStaff;
  }

  async updateStaff(actor: User, id: string, updates: Partial<StaffMember>): Promise<StaffMember | null> {
    if (!isUuid(id)) return null;
    const record = await prisma.staff.findUnique({ where: { id } });
    if (!record) return null;
    const current = mapStaff(record);
    if (updates.role !== undefined && updates.role !== current.role) {
      throw new Error('Role changes are not allowed');
    }
    if (updates.code !== undefined && updates.code !== current.code) {
      throw new Error('Staff code changes are not allowed');
    }

    if (updates.name !== undefined) {
      const permission = can(actor, 'rename_staff', 'staff', undefined, current);
      if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to rename staff');
    }
    if (updates.isActive !== undefined && updates.isActive !== current.isActive) {
      const permission = can(actor, 'deactivate_staff', 'staff', undefined, current);
      if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to deactivate staff');
    }
    const updated = await prisma.staff.update({
      where: { id },
      data: {
        ...(updates.name !== undefined ? { name: updates.name } : {}),
        ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
      },
    });
    await this.appendAudit({
      requestId: 'staff',
      actorId: actor.id,
      actorName: actor.name,
      action: updates.isActive === false ? 'STAFF_DEACTIVATED' : 'STAFF_UPDATED',
      meta: { staffId: id, updates: { name: updates.name, isActive: updates.isActive } },
    }, actor.role);
    return mapStaff(updated);
  }

  async removeStaff(actor: User, id: string): Promise<boolean> {
    if (!isUuid(id)) return false;
    const record = await prisma.staff.findUnique({ where: { id } });
    if (!record) return false;
    const target = mapStaff(record);

    const permission = can(actor, 'deactivate_staff', 'staff', undefined, target);
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to deactivate staff');
    }

    await prisma.staff.update({ where: { id }, data: { isActive: false } });
    await this.appendAudit({
      requestId: 'staff',
      actorId: actor.id,
      actorName: actor.name,
      action: 'STAFF_DEACTIVATED',
      meta: { staffId: id },
    }, actor.role);
    return true;
  }

  async resetStaffCredential(actor: User, staffId: string): Promise<{ activationCode: string; expiresAt: string } | null> {
    if (!isUuid(staffId)) return null;
    const record = await prisma.staff.findUnique({ where: { id: staffId } });
    if (!record) return null;
    const target = mapStaff(record);
    if (!target.isActive) throw new Error('Cannot issue an activation code to an inactive staff account');
    const permission = can(actor, 'reset_staff_credential', 'staff', undefined, target);
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to reset staff credential');

    const issued = await issueActivationCode(actor.id, staffId);
    if (!issued.success || !issued.code || !issued.expiresAt) {
      throw new Error(issued.error ?? 'Could not issue staff activation code');
    }
    await this.appendAudit({
      requestId: 'credential', actorId: actor.id, actorName: actor.name,
      action: 'CREDENTIAL_RESET', meta: { staffId, expiresAt: issued.expiresAt.toISOString() },
    }, actor.role);
    return { activationCode: issued.code, expiresAt: issued.expiresAt.toISOString() };
  }

  // ---- Audit Log operations ----

  async getAuditLog(actor: User, params: PaginationParams = { page: 1, pageSize: CONFIG.PAGE_SIZE }): Promise<PaginatedResult<AuditEntry>> {
    const permission = can(actor, 'view_audit_log');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to view audit log');
    }

    const where: Prisma.AuditEventWhereInput = actor.role === 'admin' ? { actorId: actor.id } : {};
    const [records, total] = await Promise.all([
      prisma.auditEvent.findMany({
        where,
        include: { actor: true },
        orderBy: { timestamp: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
      prisma.auditEvent.count({ where }),
    ]);
    const totalPages = Math.ceil(total / params.pageSize);

    await this.appendAudit({
      requestId: 'audit',
      actorId: actor.id,
      actorName: actor.name,
      action: 'AUDIT_VIEWED',
    }, actor.role);

    return { items: records.map(mapAudit), total, page: params.page, pageSize: params.pageSize, totalPages };
  }

  async verifyAuditChain(actor: User): Promise<{ valid: boolean; brokenAt?: number }> {
    const permission = can(actor, 'verify_audit_integrity');
    if (!permission.allowed) throw new Error(permission.reason ?? 'Not authorized to verify audit log');
    const records = await prisma.auditEvent.findMany({
      where: { hash: { not: null } },
      orderBy: [{ timestamp: 'asc' }, { id: 'asc' }],
    });
    let previousHash: string | null = null;
    for (let index = 0; index < records.length; index += 1) {
      const entry = records[index];
      const expectedHash: string = createHash('sha256')
        .update(`${previousHash ?? ''}${entry.timestamp.toISOString()}${entry.action}${entry.actorId}`)
        .digest('hex');
      if (entry.prevHash !== previousHash || entry.hash !== expectedHash) {
        return { valid: false, brokenAt: index };
      }
      previousHash = entry.hash;
    }
    return { valid: true };
  }

  private async appendAudit(
    entry: Omit<AuditEntry, 'id' | 'timestamp' | 'actorRole' | 'outcome' | 'correlationId' | 'selfAction'>,
    actorRole: UserRole,
    db: Prisma.TransactionClient | typeof prisma = prisma
  ): Promise<void> {
    const timestamp = new Date();
    const previous = await db.auditEvent.findFirst({
      where: { hash: { not: null } },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      select: { hash: true },
    });
    const prevHash = previous?.hash ?? null;
    const hashInput = `${prevHash ?? ''}${timestamp.toISOString()}${entry.action}${entry.actorId}`;
    const hash = createHash('sha256').update(hashInput).digest('hex');
    const requestId = entry.requestId ?? null;
    const isRequestId = requestId !== null && isUuid(requestId);
    const request = isRequestId
      ? await db.fuelRequest.findUnique({ where: { id: requestId }, select: { id: true, staffId: true } })
      : null;
    await db.auditEvent.create({
      data: {
        id: generateId('audit'),
        requestId,
        actorId: entry.actorId,
        actorRole: toDatabaseRole(actorRole),
        action: entry.action as PrismaAuditAction,
        outcome: 'ALLOWED',
        selfAction: request?.staffId === entry.actorId,
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        processingRef: entry.processingRef,
        litresReleased: entry.litresReleased,
        meta: entry.meta as Prisma.InputJsonValue | undefined,
        prevHash,
        hash,
        timestamp,
        fuelRequestId: request?.id,
      },
    });
  }

  // ---- Utility / Maintenance ----

  async resetDemoData(): Promise<void> {
    throw new Error('Demo data reset is disabled for the database-backed store');
  }

  async seedDemoData(): Promise<void> {
    throw new Error('Demo data seeding is disabled for the database-backed store');
  }

  getAllRequestsForTesting(): FuelRequest[] {
    throw new Error('In-memory request access has been removed; use a database test fixture');
  }

  setRequestsForTesting(_newRequests: FuelRequest[]): void {
    throw new Error('In-memory request access has been removed; use a database test fixture');
  }
}

// ============================================
// Singleton instance
// ============================================

export const store = new Store();

// ============================================
// Server-side helpers for API routes
// ============================================

export async function getStore(): Promise<Store> {
  return store;
}

export async function getActorAndStore(): Promise<{ actor: User | null; store: Store }> {
  const provider = getServerAuthProvider();
  const actor = await provider.currentActor();
  return { actor, store };
}