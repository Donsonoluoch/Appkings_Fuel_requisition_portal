/**
 * Core domain types for the Fuel Requisition Portal
 * Following the specification v4: three-actor workflow, least privilege, audit trail
 */

export type UserRole = 'staff' | 'admin' | 'finance_manager';

export type AccountState = 'not_activated' | 'active' | 'locked' | 'disabled';

// Authentication types
export interface LoginInput {
  payrollNumber: string;
  password: string;
}

export interface ActivateInput {
  payrollNumber: string;
  code: string;
  newPassword: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface LoginResult {
  name: string;
  role: UserRole;
  csrfToken: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
  staffId: string;
  id: string; // alias for staffId for compatibility
}

export interface MeResult {
  name: string;
  role: UserRole;
  csrfToken: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
  staffId: string;
  id: string; // alias for staffId for compatibility
}

export type AdvanceStatusInput = {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
};

export interface User {
  id: string;
  name: string;
  role: UserRole;
}

export type RequestStatus = 'Requested' | 'Processed' | 'Stored';

export type ClosedKind = 'DECLINED' | 'WITHDRAWN';

export type DistanceSource = 'GEOAPIFY_ROUTE' | 'MANUAL_OVERRIDE' | 'LEGACY_MANUAL';

export type TripType = 'ONE_WAY' | 'ROUND_TRIP';

export type RouteResultSource = 'ROUTING_API' | 'CACHE';

export type VarianceStatus = 'STANDARD' | 'WITHIN_ALLOWANCE' | 'HIGH_VARIANCE';

export interface GeoapifyPlace {
  label: string;
  placeId: string;
  lat?: number;
  lon?: number;
}

export interface FuelRequest {
  id: string;
  reference: string;
  staffId: string;
  staffName: string;
  from: string;
  to: string;
  fromLat?: number;
  fromLon?: number;
  fromPlaceId?: string;
  toLat?: number;
  toLon?: number;
  toPlaceId?: string;
  tripType?: TripType;
  baseDistanceKm?: number;
  distanceKm: number;
  distanceSource?: DistanceSource;
  routeResultSource?: RouteResultSource;
  distanceVerifiedAt?: string;
  routeProfile?: string;
  distanceOverrideReason?: string;
  litresRequested: number;
  appliedKmPerLitre?: number;
  appliedBufferPercent?: number;
  appliedMaxOverridePercent?: number;
  appliedMaxTankLitres?: number;
  recommendedLitres?: number;
  variancePercent?: number;
  varianceStatus?: VarianceStatus;
  justificationNote?: string;
  releaseNote?: string;
  releaseNeedsReview?: boolean;
  status: RequestStatus;
  version: number;
  submittedAt: string; // ISO 8601 UTC
  processedAt?: string; // ISO 8601 UTC
  storedAt?: string; // ISO 8601 UTC

  // Processing fields (Admin only, write-once)
  processedById?: string;
  processedByName?: string;
  processingRef?: string; // 3-40 chars, unique, voucher/receipt number
  litresReleased?: number; // >0, <= maxLitres, max 2 decimals
  releaseVariance: boolean; // true if |litresReleased - litresRequested| / litresRequested > 10% (DEFAULT-Q11)
  selfProcessed: boolean; // system-set, true when Admin processes their own or FM's request

  // Storing fields (Finance Manager only, write-once)
  storedById?: string;
  storedByName?: string;
  selfStored: boolean; // system-set, true when FM stores their own request
  selfReviewAck: boolean; // FM explicit acknowledgement for self-processed/self-stored

  // Closing fields (write-once)
  closedKind?: ClosedKind;
  closedAt?: string;
  closedById?: string;
  closedByName?: string;
  closeNote?: string; // 3-300 chars, required for DECLINED

  outlierFlag: boolean;
  raisedByFinance: boolean;
}

export interface AuditEntry {
  id: string;
  requestId?: string | null;
  actorId: string;
  actorName: string;
  actorRole: UserRole; // role at time of event
  action: AuditAction;
  outcome: 'ALLOWED' | 'DENIED' | 'FAILED';
  correlationId: string;
  selfAction: boolean;

  fromStatus?: RequestStatus;
  toStatus?: RequestStatus;

  processingRef?: string;
  litresReleased?: number;

  prevHash?: string;
  hash?: string;

  meta?: Record<string, unknown>;
  timestamp: string; // ISO 8601 UTC
}

export type AuditAction =
  | 'REQUEST_CREATED'
  | 'REQUEST_PROCESSED'
  | 'REQUEST_STORED'
  | 'REQUEST_DECLINED'
  | 'REQUEST_WITHDRAWN'
  | 'REQUEST_REVERTED'
  | 'REQUEST_CANCELLED'
  | 'CSV_EXPORTED'
  | 'AUDIT_VIEWED'
  | 'REPORT_VIEWED'
  | 'STAFF_CREATED'
  | 'STAFF_DEACTIVATED'
  | 'STAFF_UPDATED'
  | 'CREDENTIAL_RESET'
  | 'AUTHZ_DENIED'
  | 'ROLE_CHANGED'
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'ACCOUNT_ACTIVATED'
  | 'ACTIVATION_FAILED'
  | 'ACCOUNT_LOCKED'
  | 'PASSWORD_CHANGED'
  | 'CREDENTIAL_ISSUED'
  | 'SESSION_EXPIRED'
  | 'SETTING_CHANGED';

export interface FuelSettings {
  standardKmPerLitre: string;
  bufferPercent: string;
  maxOverridePercent: string;
  maxTankLitres: string;
  minTripKm: string;
  maxKm: string;
  samePlaceRadiusMeters: number;
  allowSuburbs: boolean;
  updatedAt: string;
}

export type FuelSettingsUpdateInput = Pick<
  FuelSettings,
  'standardKmPerLitre' | 'bufferPercent' | 'maxOverridePercent' | 'maxTankLitres'
  | 'minTripKm' | 'maxKm' | 'samePlaceRadiusMeters' | 'allowSuburbs'
>;

export interface StaffMember {
  id: string;
  code: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyTotals {
  weekStart: string; // ISO 8601 UTC Monday 00:00 EAT
  weekEnd: string; // ISO 8601 UTC Sunday 23:59:59 EAT
  totalLitresRequested: number;
  totalLitresReleased: number;
  totalKm: number;
  requestCount: number;
  overallLkm: number; // released litres / km for Processed+Stored only (DEFAULT-Q12)
}

export interface AdminWeeklyCounts {
  weekStart: string;
  weekEnd: string;
  requested: number;
  processed: number;
}

export interface StaffTally {
  staffId: string;
  staffName: string;
  requests: number;
  totalKm: number;
  releasedKm: number;
  totalLitresRequested: number;
  totalLitresReleased: number;
  difference: number;
  totalRecommendedLitres: number;
  releasedAgainstRecommendedPercent: number;
  highVarianceRequests: number;
  lkm: number; // released litres / km for Processed+Stored only
  statusCounts: Record<RequestStatus, number>;
  closedCounts: Record<ClosedKind, number>;
  outlierFlag: boolean;
}

export interface StatusBoardColumn {
  status: RequestStatus;
  requests: FuelRequest[];
}

export interface CarryOverRequest extends FuelRequest {
  weeksOverdue: number;
}

export interface CanResult {
  allowed: boolean;
  reason?: string;
}

export type Action =
  // Request actions
  | 'submit_request'
  | 'view_own_requests'
  | 'view_all_requests'
  | 'mark_processed' // Admin only
  | 'mark_stored' // Finance Manager only
  | 'decline_request' // Admin only, not own
  | 'withdraw_request' // Owner only, while Requested
  | 'cancel_own_request' // Owner only, while Requested
  | 'revert_status' // Finance Manager only, not own
  // Staff management (Admin only, STAFF role only)
  | 'create_staff'
  | 'deactivate_staff'
  | 'rename_staff'
  | 'reset_staff_credential'
  // Reports
  | 'view_consumption_report' // Finance Manager only (DEFAULT-Q15)
  | 'view_staff_tally' // Finance Manager only
  | 'view_self_consumption' // All roles
  | 'export_csv' // Finance Manager only
  | 'view_fuel_settings'
  | 'manage_fuel_settings'
  | 'view_audit_log' // FM: all, Admin: own, Staff: none (DEFAULT-Q8)
  | 'verify_audit_integrity' // Finance Manager only
  // Bulk
  | 'bulk_process'; // Admin only, up to 50, no self-processed (DEFAULT-Q5)

export type Resource = 'request' | 'staff' | 'audit' | 'export' | 'report' | 'settings';

export interface ValidationError {
  field: string;
  message: string;
}

export interface MarkProcessedInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
  processingRef: string; // 3-40 chars, required, unique
  litresReleased: number; // >0, <= maxLitres, max 2 decimals
  releaseNote?: string;
}

export interface MarkStoredInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
  selfReviewAck?: boolean; // Required for self-processed/self-stored
}

export interface DeclineRequestInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
  closeNote?: string; // Optional, max 300 characters
}

export interface WithdrawRequestInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
  closeNote?: string; // Optional for withdrawal
}

export interface RevertStatusInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
  reason: string;
}

export interface CancelRequestInput {
  requestId: string;
  expectedStatus: RequestStatus;
  expectedVersion: number;
}

export interface BulkProcessInput {
  items: Array<{
    requestId: string;
    expectedVersion: number;
    processingRef: string;
    litresReleased: number;
    releaseNote?: string;
  }>;
}

export interface ExportCsvInput {
  weekStart: string; // ISO 8601 UTC
}

export interface ConsumptionReportInput {
  periodType: 'week' | 'month' | 'custom';
  startDate: string; // ISO 8601 UTC (Monday 00:00 EAT for week, 1st for month)
  endDate: string; // ISO 8601 UTC (Sunday 23:59 EAT for week, last day for month)
  showKmPerLitre?: boolean; // DEFAULT-Q17
}

export interface ConsumptionRow {
  staffId: string;
  staffName: string;
  requests: number;
  totalKm: number;
  totalLitresRequested: number;
  totalLitresReleased: number;
  totalRecommendedLitres: number;
  releasedAgainstRecommendedPercent: number;
  difference: number; // released - requested
  avgLitresPerRequest: number;
  largestSingleRelease: number;
  lkm: number; // or km/L if toggled
  shareOfTotalLitres: number; // percentage
  changeVsPreviousPeriod: number; // percentage
  flags: {
    outsideLkmBand: boolean;
    varianceCount: number;
    highVarianceCount: number;
    selfProcessedCount: number;
  };
}

export interface ConsumptionReport {
  periodType: 'week' | 'month' | 'custom';
  startDate: string;
  endDate: string;
  basis: string; // "Fuel counted is litresReleased on Processed and Stored requests. Period by processedAt in EAT."
  rows: ConsumptionRow[];
  fleetRow: ConsumptionRow & { medianLkm: number };
  requests: FuelRequest[];
  outliers: Array<{ staffId: string; staffName: string; requestId: string; reference: string; lkm: number }>;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateStaffInput {
  code: string; // ASL-PF001 format
  name: string;
  role: 'staff'; // Admin can only create STAFF
}

export interface UpdateStaffInput {
  name?: string;
  isActive?: boolean;
  // role changes NOT allowed for Admin (break-glass only)
}

export interface ResetCredentialInput {
  staffId: string;
  // Returns one-time temporary credential shown once
}

export interface TempCredential {
  staffId: string;
  staffName: string;
  activationCode: string; // Shown once and exchanged for a password during activation
  expiresAt: string; // ISO 8601 UTC
}

// Configuration constants
export const CONFIG = {
  MAX_DISTANCE_KM: 2000,
  MAX_LITRES: 500,
  MAX_LOCATION_LENGTH: 80,
  LKM_BAND_MIN: 0.06,
  LKM_BAND_MAX: 0.20,
  VARIANCE_THRESHOLD_PERCENT: 10, // DEFAULT-Q11
  PAGE_SIZE: 50,
  BULK_PROCESS_MAX: 50, // DEFAULT-Q5
  WEEK_START_DAY: 1, // Monday
  TIMEZONE: 'Africa/Nairobi',
  CLOSE_NOTE_MIN_LENGTH: 3,
  CLOSE_NOTE_MAX_LENGTH: 300,
  PROCESSING_REF_MIN_LENGTH: 3,
  PROCESSING_REF_MAX_LENGTH: 40,
  CONSUMPTION_MAX_DAYS: 366,
} as const;

// Authentication configuration
export const AUTH_CONFIG = {
  // Session timeouts
  SESSION_IDLE_MINUTES: 20,
  SESSION_ABSOLUTE_HOURS: 12,
  SESSION_MAX_PER_USER: 3,
  // Lockout
  MAX_FAILED_ATTEMPTS: 5,
  LOCKOUT_MINUTES: 15,
  // Activation code
  ACTIVATION_CODE_LENGTH: 12,
  ACTIVATION_BULK_VALID_DAYS: 7,
  ACTIVATION_REISSUE_VALID_HOURS: 48,
  MAX_ACTIVATION_ATTEMPTS: 5,
  // Throttling
  IP_THROTTLE_MAX_ATTEMPTS: 30,
  IP_THROTTLE_WINDOW_MINUTES: 15,
  // Password
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_MAX_LENGTH: 128,
  // CSRF
  CSRF_HEADER: 'X-CSRF-Token',
  // Cookie
  SESSION_COOKIE_NAME: 'session',
} as const;

// Status transition rules (forward only, no skipping)
export const STATUS_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  Requested: ['Processed'],
  Processed: ['Stored'],
  Stored: [],
};

// Closing rules: can only close while Requested
export const CLOSABLE_STATUSES: RequestStatus[] = ['Requested'];

// Badge configuration
export const STATUS_BADGE_CONFIG: Record<RequestStatus, {
  fill: string;
  text: string;
  icon: string;
  label: string;
}> = {
  Requested: {
    fill: '#E6B81E', // mustard
    text: '#1E2023', // charcoal-900
    icon: '⏳',
    label: 'Requested',
  },
  Processed: {
    fill: '#2B90D9', // cerulean
    text: '#1E2023', // charcoal-900
    icon: '✅',
    label: 'Processed',
  },
  Stored: {
    fill: '#8BB82D', // olive
    text: '#1E2023', // charcoal-900
    icon: '📦',
    label: 'Stored',
  },
};

export const CLOSED_KIND_BADGE_CONFIG: Record<ClosedKind, {
  fill: string;
  text: string;
  icon: string;
  label: string;
}> = {
  DECLINED: {
    fill: '#B5441F', // rust
    text: '#FFFFFF',
    icon: '⛔',
    label: 'Declined',
  },
  WITHDRAWN: {
    fill: '#888888',
    text: '#FFFFFF',
    icon: '↩️',
    label: 'Withdrawn',
  },
};