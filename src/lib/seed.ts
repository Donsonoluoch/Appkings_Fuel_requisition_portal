/**
 * Demo data seeding script - run via API or CLI
 * Following spec Section 11
 */

import { store } from './store';
import type { FuelRequest, RequestStatus } from '../types';
import { toEAT, fromEAT, getWeekBoundsEAT } from './date-utils';

// Staff data matching the old form
const STAFF_NAMES = [
  'Bernard Onyango',
  'Collins Kiprop',
  'David Ochieng',
  'Dennis Mutua',
  'Eliud Kosgei',
  'Eric Wanyama',
  'Geoffrey Otieno',
  'Hillary Kibet',
  'James Mwangi',
  'Kevin Cheruiyot',
  'Shadrack Ngetich',
];

const STAFF_IDS = STAFF_NAMES.map((_, i) => `DEMO-${String(i + 1).padStart(3, '0')}`);

// Realistic routes (Kenyan locations)
const ROUTES = [
  { from: 'Nairobi', to: 'Mombasa', km: 480 },
  { from: 'Nairobi', to: 'Kisumu', km: 350 },
  { from: 'Nairobi', to: 'Nakuru', km: 160 },
  { from: 'Nairobi', to: 'Eldoret', km: 310 },
  { from: 'Nairobi', to: 'Thika', km: 45 },
  { from: 'Nairobi', to: 'Machakos', km: 65 },
  { from: 'Nairobi', to: 'Kajiado', km: 80 },
  { from: 'Nairobi', to: 'Naivasha', km: 90 },
  { from: 'Nairobi', to: 'Nyeri', km: 150 },
  { from: 'Nairobi', to: 'Meru', km: 220 },
  { from: 'Nairobi', to: 'Kericho', km: 260 },
  { from: 'Nairobi', to: 'Kakamega', km: 380 },
  { from: 'Mombasa', to: 'Nairobi', km: 480 },
  { from: 'Kisumu', to: 'Nairobi', km: 350 },
  { from: 'Nakuru', to: 'Nairobi', km: 160 },
  { from: 'Eldoret', to: 'Nairobi', km: 310 },
  { from: 'Thika', to: 'Nairobi', km: 45 },
  { from: 'Machakos', to: 'Nairobi', km: 65 },
];

// Generate a realistic litres value for a given km (8-11 km/L = ~0.09-0.125 L/km)
function generateLitres(km: number, outlier: boolean = false): number {
  if (outlier) {
    if (Math.random() < 0.5) {
      // High consumption (low efficiency) > 0.20 L/km
      return Math.round(km * (0.22 + Math.random() * 0.1) * 100) / 100;
    } else {
      // Low consumption (high efficiency) < 0.06 L/km
      return Math.round(km * (0.03 + Math.random() * 0.02) * 100) / 100;
    }
  }
  // Normal: 8-11 km/L = 0.091-0.125 L/km
  const lkm = 0.09 + Math.random() * 0.035;
  return Math.round(km * lkm * 100) / 100;
}

// Generate a date within a specific week (Monday-Sunday in EAT)
function randomDateInWeek(weekStartEAT: Date): Date {
  const dayOffset = Math.floor(Math.random() * 7); // 0-6
  const hourOffset = Math.floor(Math.random() * 24);
  const minuteOffset = Math.floor(Math.random() * 60);

  const date = new Date(weekStartEAT);
  date.setUTCDate(weekStartEAT.getUTCDate() + dayOffset);
  date.setUTCHours(hourOffset, minuteOffset, 0, 0);

  return fromEAT(date);
}

// Status distribution weights
const STATUS_WEIGHTS: Record<RequestStatus, number> = {
  Requested: 0.4,
  Processed: 0.35,
  Stored: 0.25,
};

function pickStatus(): RequestStatus {
  const rand = Math.random();
  let cumulative = 0;
  for (const [status, weight] of Object.entries(STATUS_WEIGHTS)) {
    cumulative += weight;
    if (rand < cumulative) return status as RequestStatus;
  }
  return 'Requested';
}

function generateReference(date: Date, counter: number): string {
  const eatDate = toEAT(date);
  const dateStr = eatDate.toISOString().slice(0, 10).replace(/-/g, '');
  return `FR-${dateStr}-${String(counter).padStart(3, '0')}`;
}

export async function seedDemoData(): Promise<void> {
  // Clear existing data first
  const testStore = store as any;
  testStore.setRequestsForTesting([]);

  // Get week boundaries
  const now = new Date();
  const thisWeekBounds = getWeekBoundsEAT(now);
  const lastWeekStart = new Date(thisWeekBounds.weekStart);
  lastWeekStart.setUTCDate(lastWeekStart.getUTCDate() - 7);
  const nextWeekStart = new Date(thisWeekBounds.weekStart);
  nextWeekStart.setUTCDate(nextWeekStart.getUTCDate() + 7);

  const weeks = [
    { label: 'lastWeek', start: lastWeekStart, maxDate: thisWeekBounds.weekStart },
    { label: 'thisWeek', start: thisWeekBounds.weekStart, maxDate: now },
    { label: 'nextWeek', start: nextWeekStart, maxDate: null },
  ];

  let requestCounter = 0;

  for (const week of weeks) {
    const requestsThisWeek = week.label === 'nextWeek' ? 3 : 10 + Math.floor(Math.random() * 5);

    for (let i = 0; i < requestsThisWeek; i++) {
      const staffIndex = Math.floor(Math.random() * STAFF_NAMES.length);
      const route = ROUTES[Math.floor(Math.random() * ROUTES.length)];
      const isOutlier = Math.random() < 0.1; // ~10% chance of outlier

      // For next week, only create Requested status
      let status = week.label === 'nextWeek' ? 'Requested' : pickStatus();

      // Ensure at least one carry-over (Requested/Processed from last week)
      if (week.label === 'lastWeek' && i === 0) {
        status = Math.random() < 0.5 ? 'Requested' : 'Processed';
      }
      const closedKind = week.label === 'lastWeek' && i === 1
        ? 'DECLINED'
        : week.label === 'lastWeek' && i === 2
          ? 'WITHDRAWN'
          : undefined;

      const submittedAt = randomDateInWeek(week.start);
      const km = route.km + (Math.random() - 0.5) * 20; // Slight variation
      const litres = generateLitres(km, isOutlier);

      const request: FuelRequest = {
        id: `req-demo-${++requestCounter}`,
        reference: generateReference(submittedAt, requestCounter),
        staffId: STAFF_IDS[staffIndex],
        staffName: STAFF_NAMES[staffIndex],
        from: route.from,
        to: route.to,
        distanceKm: Math.round(km * 100) / 100,
        litresRequested: litres,
        releaseVariance: false,
        selfProcessed: week.label === 'lastWeek' && i === 3,
        selfStored: false,
        selfReviewAck: false,
        closedKind,
        closedAt: closedKind ? new Date(submittedAt.getTime() + 60 * 60 * 1000).toISOString() : undefined,
        status,
        version: 1,
        submittedAt: submittedAt.toISOString(),
        processedAt: status !== 'Requested' ? new Date(submittedAt.getTime() + Math.random() * 2 * 24 * 60 * 60 * 1000).toISOString() : undefined,
        storedAt: status === 'Stored' ? new Date(submittedAt.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString() : undefined,
        outlierFlag: isOutlier,
        raisedByFinance: false,
      };

      // Use the internal requests array directly via test methods
      const currentRequests = testStore.getAllRequestsForTesting();
      currentRequests.push(request);
      testStore.setRequestsForTesting(currentRequests);
    }
  }

  // Sort by submittedAt descending
  const currentRequests = testStore.getAllRequestsForTesting();
  currentRequests.sort((a: FuelRequest, b: FuelRequest) =>
    new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
  );
  testStore.setRequestsForTesting(currentRequests);

  console.log(`Seeded ${currentRequests.length} demo requests`);
  return currentRequests.length;
}

// Export for API route
export { seedDemoData as default };