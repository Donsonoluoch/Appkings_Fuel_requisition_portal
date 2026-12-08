/**
 * Store/Repository module - all reads and writes go through this
 * Following spec Section 7: screens never touch storage directly
 * This allows swapping in a real database by changing only this module
 */

import type {
  FuelRequest,
  AuditEntry,
  User,
  WeeklyTotals,
  StaffTally,
  StatusBoardColumn,
  CarryOverRequest,
  SubmitRequestInput,
  AdvanceStatusInput,
  RevertStatusInput,
  CancelRequestInput,
  ExportCsvInput,
  PaginationParams,
  PaginatedResult,
  RequestStatus,
  StaffMember,
  CanResult,
} from '../types';
import { can, isValidTransition } from './policy';
import { getServerAuthProvider } from './auth-server';
import { CONFIG } from '../types';
import { toEAT, fromEAT, getWeekBoundsEAT } from './date-utils';

// ============================================
// In-memory storage (Phase 1 - prototype)
// In production, this would be replaced with a database
// ============================================

let requests: FuelRequest[] = [];
let auditLog: AuditEntry[] = [];
let staffRegister: StaffMember[] = [];
let requestCounter = 0;
let auditCounter = 0;

// ============================================
// Utility functions
// ============================================

function generateReference(): string {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
  requestCounter += 1;
  return `FR-${dateStr}-${requestCounter.toString().padStart(3, '0')}`;
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function isOutlier(distanceKm: number, litres: number): boolean {
  if (distanceKm <= 0) return false;
  const lkm = litres / distanceKm;
  return lkm < CONFIG.LKM_BAND_MIN || lkm > CONFIG.LKM_BAND_MAX;
}

function sanitizeText(text: string): string {
  return text.trim().slice(0, CONFIG.MAX_LOCATION_LENGTH);
}

function validateSubmitInput(input: SubmitRequestInput): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  if (!input.from || !input.from.trim()) {
    // From is optional per spec
  } else {
    input.from = sanitizeText(input.from);
  }

  if (!input.to || !input.to.trim()) {
    // To is optional per spec
  } else {
    input.to = sanitizeText(input.to);
  }

  if (typeof input.distanceKm !== 'number' || !Number.isFinite(input.distanceKm) || input.distanceKm <= 0) {
    errors.distanceKm = 'This is a required question';
  } else if (input.distanceKm > CONFIG.MAX_DISTANCE_KM) {
    errors.distanceKm = `Distance must not exceed ${CONFIG.MAX_DISTANCE_KM} km`;
  } else if (!/^\d+(\.\d{1,2})?$/.test(input.distanceKm.toString())) {
    errors.distanceKm = 'Distance must have at most 2 decimal places';
  }

  if (typeof input.litres !== 'number' || !Number.isFinite(input.litres) || input.litres <= 0) {
    errors.litres = 'This is a required question';
  } else if (input.litres > CONFIG.MAX_LITRES) {
    errors.litres = `Litres must not exceed ${CONFIG.MAX_LITRES} L`;
  } else if (!/^\d+(\.\d{1,2})?$/.test(input.litres.toString())) {
    errors.litres = 'Litres must have at most 2 decimal places';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

// ============================================
// Store class - single export for all operations
// ============================================

export class Store {
  // ---- Request operations ----

  async listRequests(
    actor: User,
    params: PaginationParams = { page: 1, pageSize: CONFIG.PAGE_SIZE }
  ): Promise<PaginatedResult<FuelRequest>> {
    const permission = can(actor, 'view_all_requests');
    let filtered = requests;

    if (!permission.allowed) {
      // Staff can only see their own
      const ownPermission = can(actor, 'view_own_requests');
      if (!ownPermission.allowed) {
        return { items: [], total: 0, page: 1, pageSize: params.pageSize, totalPages: 0 };
      }
      filtered = requests.filter(r => r.staffId === actor.id);
    }

    // Sort by submittedAt descending (newest first)
    filtered = [...filtered].sort((a, b) =>
      new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );

    const total = filtered.length;
    const totalPages = Math.ceil(total / params.pageSize);
    const start = (params.page - 1) * params.pageSize;
    const items = filtered.slice(start, start + params.pageSize);

    return { items, total, page: params.page, pageSize: params.pageSize, totalPages };
  }

  async getRequest(actor: User, requestId: string): Promise<FuelRequest | null> {
    const request = requests.find(r => r.id === requestId);
    if (!request) return null;

    // Staff can only access their own requests
    if (actor.role === 'staff' && request.staffId !== actor.id) {
      return null;
    }

    return request;
  }

  async createRequest(actor: User, input: SubmitRequestInput): Promise<{ request: FuelRequest; errors?: Record<string, string> }> {
    const permission = can(actor, 'submit_request');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to submit request');
    }

    const validation = validateSubmitInput(input);
    if (!validation.valid) {
      return { request: null as any, errors: validation.errors };
    }

    const now = new Date().toISOString();
    const reference = generateReference();
    const outlierFlag = isOutlier(input.distanceKm, input.litres);
    const raisedByFinance = actor.role === 'finance_manager';

    const request: FuelRequest = {
      id: generateId('req'),
      reference,
      staffId: actor.id,
      staffName: actor.name,
      from: input.from ? sanitizeText(input.from) : '',
      to: input.to ? sanitizeText(input.to) : '',
      distanceKm: input.distanceKm,
      litres: input.litres,
      status: 'Requested',
      version: 1,
      submittedAt: now,
      outlierFlag,
      raisedByFinance,
    };

    requests.push(request);

    // Audit log
    await this.appendAudit({
      requestId: request.id,
      actorId: actor.id,
      actorName: actor.name,
      action: 'created',
      fromStatus: undefined,
      toStatus: 'Requested',
    });

    return { request };
  }

  async advanceStatus(actor: User, input: AdvanceStatusInput): Promise<{ request: FuelRequest; error?: string }> {
    const request = requests.find(r => r.id === input.requestId);
    if (!request) {
      return { request: null as any, error: 'Request not found' };
    }

    // Check permissions
    const permission = can(actor, 'advance_status', 'request', request);
    if (!permission.allowed) {
      return { request: null as any, error: permission.reason ?? 'Not authorized' };
    }

    // Check current status matches expected (optimistic locking)
    if (request.status !== input.expectedStatus) {
      return { request: null as any, error: 'This request was changed by someone else. Refresh.' };
    }

    // Check version matches
    if (request.version !== input.expectedVersion) {
      return { request: null as any, error: 'This request was changed by someone else. Refresh.' };
    }

    // Validate transition
    const nextStatus = this.getNextStatus(request.status);
    if (!nextStatus || !isValidTransition(request.status, nextStatus)) {
      return { request: null as any, error: 'Invalid status transition' };
    }

    // Perform transition
    const now = new Date().toISOString();
    const fromStatus = request.status;
    request.status = nextStatus;
    request.version += 1;

    if (nextStatus === 'Processed') {
      request.processedAt = now;
    } else if (nextStatus === 'Stored') {
      request.storedAt = now;
    }

    // Audit log
    await this.appendAudit({
      requestId: request.id,
      actorId: actor.id,
      actorName: actor.name,
      action: 'advanced',
      fromStatus,
      toStatus: nextStatus,
    });

    return { request };
  }

  async revertStatus(actor: User, input: RevertStatusInput): Promise<{ request: FuelRequest; error?: string }> {
    const request = requests.find(r => r.id === input.requestId);
    if (!request) {
      return { request: null as any, error: 'Request not found' };
    }

    // Check permissions (only Finance Manager can revert, not own requests)
    const permission = can(actor, 'revert_status', 'request', request);
    if (!permission.allowed) {
      return { request: null as any, error: permission.reason ?? 'Not authorized' };
    }

    // Check current status matches expected
    if (request.status !== input.expectedStatus) {
      return { request: null as any, error: 'This request was changed by someone else. Refresh.' };
    }

    // Check version matches
    if (request.version !== input.expectedVersion) {
      return { request: null as any, error: 'This request was changed by someone else. Refresh.' };
    }

    // Validate revert (only one step back, and not from Requested)
    const validReverts: Record<RequestStatus, RequestStatus> = {
      Processed: 'Requested',
      Stored: 'Processed',
      Requested: 'Requested',
    };

    const previousStatus = validReverts[request.status];
    if (previousStatus === request.status) {
      return { request: null as any, error: 'Cannot revert Requested status' };
    }

    // Perform revert
    const fromStatus = request.status;
    request.status = previousStatus;
    request.version += 1;

    // Clear timestamps if reverting past them
    if (previousStatus === 'Requested') {
      request.processedAt = undefined;
      request.storedAt = undefined;
    } else if (previousStatus === 'Processed') {
      request.storedAt = undefined;
    }

    // Audit log
    await this.appendAudit({
      requestId: request.id,
      actorId: actor.id,
      actorName: actor.name,
      action: 'reverted',
      fromStatus,
      toStatus: previousStatus,
      reason: input.reason,
    });

    return { request };
  }

  async cancelRequest(actor: User, input: CancelRequestInput): Promise<{ request: FuelRequest; error?: string }> {
    const request = requests.find(r => r.id === input.requestId);
    if (!request) {
      return { request: null as any, error: 'Request not found' };
    }

    // Check permissions
    const permission = can(actor, 'cancel_own_request', 'request', request);
    if (!permission.allowed) {
      return { request: null as any, error: permission.reason ?? 'Not authorized' };
    }

    // Check current status matches expected
    if (request.status !== input.expectedStatus) {
      return { request: null as any, error: 'This request was changed by someone else. Refresh.' };
    }

    // Check version matches
    if (request.version !== input.expectedVersion) {
      return { request: null as any, error: 'This request was changed by someone else. Refresh.' };
    }

    // Can only cancel if Requested
    if (request.status !== 'Requested') {
      return { request: null as any, error: 'Can only cancel Requested requests' };
    }

    // Perform cancellation (mark as cancelled - we'll treat as a special case)
    const fromStatus = request.status;
    request.status = 'Requested'; // Stays Requested but marked cancelled in audit
    request.version += 1;

    // Audit log
    await this.appendAudit({
      requestId: request.id,
      actorId: actor.id,
      actorName: actor.name,
      action: 'cancelled',
      fromStatus,
      toStatus: 'Requested',
    });

    return { request };
  }

  private getNextStatus(currentStatus: RequestStatus): RequestStatus | null {
    const transitions: Record<RequestStatus, RequestStatus | null> = {
      Requested: 'Processed',
      Processed: 'Stored',
      Stored: null,
    };
    return transitions[currentStatus] ?? null;
  }

  // ---- Finance Dashboard operations ----

  async getWeeklyTotals(actor: User, weekStart: Date): Promise<WeeklyTotals> {
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized');
    }

    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekStartEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);

    const weekStartUTC = fromEAT(weekStartEAT).toISOString();
    const weekEndUTC = fromEAT(weekEndEAT).toISOString();

    const weekRequests = requests.filter(r =>
      r.submittedAt >= weekStartUTC && r.submittedAt <= weekEndUTC
    );

    const totalLitres = weekRequests.reduce((sum, r) => sum + r.litres, 0);
    const totalKm = weekRequests.reduce((sum, r) => sum + r.distanceKm, 0);
    const requestCount = weekRequests.length;
    const overallLkm = totalKm > 0 ? totalLitres / totalKm : 0;

    return {
      weekStart: weekStartUTC,
      weekEnd: weekEndUTC,
      totalLitres,
      totalKm,
      requestCount,
      overallLkm,
    };
  }

  async getStaffTally(actor: User, weekStart: Date): Promise<StaffTally[]> {
    const permission = can(actor, 'view_all_requests');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized');
    }

    const weekStartEAT = toEAT(weekStart);
    weekStartEAT.setUTCHours(0, 0, 0, 0);
    const weekEndEAT = new Date(weekStartEAT);
    weekEndEAT.setUTCDate(weekStartEAT.getUTCDate() + 6);
    weekEndEAT.setUTCHours(23, 59, 59, 999);

    const weekStartUTC = fromEAT(weekStartEAT).toISOString();
    const weekEndUTC = fromEAT(weekEndEAT).toISOString();

    const weekRequests = requests.filter(r =>
      r.submittedAt >= weekStartUTC && r.submittedAt <= weekEndUTC
    );

    // Group by staff
    const staffMap = new Map<string, StaffTally>();

    for (const request of weekRequests) {
      let tally = staffMap.get(request.staffId);
      if (!tally) {
        tally = {
          staffId: request.staffId,
          staffName: request.staffName,
          requests: 0,
          totalKm: 0,
          totalLitres: 0,
          lkm: 0,
          statusCounts: { Requested: 0, Processed: 0, Stored: 0 },
          outlierFlag: false,
        };
        staffMap.set(request.staffId, tally);
      }

      tally.requests += 1;
      tally.totalKm += request.distanceKm;
      tally.totalLitres += request.litres;
      tally.statusCounts[request.status] += 1;
      if (request.outlierFlag) tally.outlierFlag = true;
    }

    // Calculate L/km for each staff
    for (const tally of staffMap.values()) {
      tally.lkm = tally.totalKm > 0 ? tally.totalLitres / tally.totalKm : 0;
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

    const weekStartUTC = fromEAT(weekStartEAT).toISOString();
    const weekEndUTC = fromEAT(weekEndEAT).toISOString();

    const weekRequests = requests.filter(r =>
      r.submittedAt >= weekStartUTC && r.submittedAt <= weekEndUTC
    );

    const columns: StatusBoardColumn[] = [
      { status: 'Requested', requests: [] },
      { status: 'Processed', requests: [] },
      { status: 'Stored', requests: [] },
    ];

    for (const request of weekRequests) {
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
    const currentWeekStartUTC = currentWeekBounds.weekStart.toISOString();

    // Find requests from previous weeks that are not Stored
    const carryOver = requests
      .filter(r =>
        r.submittedAt < currentWeekStartUTC &&
        (r.status === 'Requested' || r.status === 'Processed')
      )
      .map(r => {
        const requestWeekStart = getWeekBoundsEAT(new Date(r.submittedAt)).weekStart;
        const weeksDiff = Math.floor(
          (currentWeekBounds.weekStart.getTime() - requestWeekStart.getTime()) / (7 * 24 * 60 * 60 * 1000)
        );
        return { ...r, weeksOverdue: weeksDiff };
      })
      .sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());

    return carryOver;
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

    const weekStartUTC = fromEAT(weekStartEAT).toISOString();
    const weekEndUTC = fromEAT(weekEndEAT).toISOString();

    const weekRequests = requests
      .filter(r => r.submittedAt >= weekStartUTC && r.submittedAt <= weekEndUTC)
      .sort((a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime());

    // Build CSV with formula neutralization
    const headers = ['Ref', 'Date (EAT)', 'Staff', 'From', 'To', 'Distance km', 'Litres', 'Status'];
    const rows = weekRequests.map(r => {
      const eatDate = toEAT(new Date(r.submittedAt));
      const dateStr = eatDate.toISOString().slice(0, 16).replace('T', ' ');

      return [
        this.neutralizeCsv(r.reference),
        this.neutralizeCsv(dateStr),
        this.neutralizeCsv(r.staffName),
        this.neutralizeCsv(r.from),
        this.neutralizeCsv(r.to),
        this.neutralizeCsv(r.distanceKm.toFixed(2)),
        this.neutralizeCsv(r.litres.toFixed(2)),
        this.neutralizeCsv(r.status),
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
      action: 'exported',
      fromStatus: undefined,
      toStatus: 'Requested',
    });

    const weekStr = weekStartEAT.toISOString().slice(0, 10);
    return {
      csv: csvContent,
      filename: `fuel-requisition-${weekStr}.csv`,
    };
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
    const permission = can(actor, 'manage_staff');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to manage staff');
    }
    return [...staffRegister].sort((a, b) => a.name.localeCompare(b.name));
  }

  async addStaff(actor: User, staff: Omit<StaffMember, 'id'>): Promise<StaffMember> {
    const permission = can(actor, 'manage_staff');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to manage staff');
    }

    const newStaff: StaffMember = {
      id: generateId('staff'),
      ...staff,
    };
    staffRegister.push(newStaff);
    return newStaff;
  }

  async updateStaff(actor: User, id: string, updates: Partial<StaffMember>): Promise<StaffMember | null> {
    const permission = can(actor, 'manage_staff');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to manage staff');
    }

    const index = staffRegister.findIndex(s => s.id === id);
    if (index === -1) return null;

    staffRegister[index] = { ...staffRegister[index], ...updates };
    return staffRegister[index];
  }

  async removeStaff(actor: User, id: string): Promise<boolean> {
    const permission = can(actor, 'manage_staff');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to manage staff');
    }

    const index = staffRegister.findIndex(s => s.id === id);
    if (index === -1) return false;

    staffRegister.splice(index, 1);
    return true;
  }

  // ---- Audit Log operations ----

  async getAuditLog(actor: User, params: PaginationParams = { page: 1, pageSize: CONFIG.PAGE_SIZE }): Promise<PaginatedResult<AuditEntry>> {
    const permission = can(actor, 'view_audit_log');
    if (!permission.allowed) {
      throw new Error(permission.reason ?? 'Not authorized to view audit log');
    }

    const sorted = [...auditLog].sort((a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const total = sorted.length;
    const totalPages = Math.ceil(total / params.pageSize);
    const start = (params.page - 1) * params.pageSize;
    const items = sorted.slice(start, start + params.pageSize);

    return { items, total, page: params.page, pageSize: params.pageSize, totalPages };
  }

  private async appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>): Promise<void> {
    auditLog.push({
      id: generateId('audit'),
      ...entry,
      timestamp: new Date().toISOString(),
    } as AuditEntry);
  }

  // ---- Utility / Maintenance ----

  async resetDemoData(): Promise<void> {
    requests = [];
    auditLog = [];
    staffRegister = [];
    requestCounter = 0;
    auditCounter = 0;
    await this.seedDemoData();
  }

  async seedDemoData(): Promise<void> {
    // This will be populated with realistic demo data per spec Section 11
    // For now, empty - seed function will be called separately
  }

  getAllRequestsForTesting(): FuelRequest[] {
    return [...requests];
  }

  setRequestsForTesting(newRequests: FuelRequest[]): void {
    requests = newRequests;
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