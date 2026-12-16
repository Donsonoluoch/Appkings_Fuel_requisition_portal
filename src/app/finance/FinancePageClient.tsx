'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Table, Column } from '@/components/ui/Table';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { MainLayout } from '@/components/layout/MainLayout';
import { DistanceDisplay } from '@/components/requests/DistanceDisplay';
import { FuelSettingsPanel } from '@/components/settings/FuelSettingsPanel';
import type {
  ConsumptionReport,
  ConsumptionRow,
  AuditEntry,
  FuelRequest,
  User,
  WeeklyTotals,
  StaffTally,
  StatusBoardColumn,
  CarryOverRequest,
} from '@/types';
import { toEAT } from '@/lib/date-utils';

interface FinancePageClientProps {
  initialUser: User | null;
  initialData: {
    weekStart: string;
    weekEnd: string;
    totals: WeeklyTotals;
    tally: StaffTally[];
    statusBoard: StatusBoardColumn[];
    carryOver: CarryOverRequest[];
  };
  isPrototype: boolean;
  availableUsers: User[];
  csrfToken?: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
}

interface AccountActivityEvent {
  id: string;
  actorName: string;
  actorCode: string;
  actorRole: string;
  action: string;
  outcome: string;
  timestamp: string;
}

type FinanceTab = 'overview' | 'submit' | 'tally' | 'status' | 'carryover' | 'consumption' | 'audit' | 'settings';

const FINANCE_TABS: { id: FinanceTab; label: string }[] = [
  { id: 'overview', label: 'Weekly Totals' },
  { id: 'submit', label: 'New Requisition' },
  { id: 'tally', label: 'Per-Staff Tally' },
  { id: 'status', label: 'Status Board' },
  { id: 'carryover', label: 'Carry-Over' },
  { id: 'consumption', label: 'Consumption Report' },
  { id: 'audit', label: 'Audit & Account Activity' },
  { id: 'settings', label: 'Fuel Settings' },
];

export default function FinancePageClient({
  initialUser,
  initialData,
  isPrototype,
  availableUsers,
  csrfToken,
  previousLoginAt,
  passwordResetNotice,
}: FinancePageClientProps) {
  const router = useRouter();
  const [user] = useState<User | null>(initialUser);
  const [weekStart, setWeekStart] = useState(initialData.weekStart);
  const [totals, setTotals] = useState<WeeklyTotals>(initialData.totals);
  const [tally, setTally] = useState<StaffTally[]>(initialData.tally);
  const [statusBoard, setStatusBoard] = useState<StatusBoardColumn[]>(initialData.statusBoard);
  const [carryOver, setCarryOver] = useState<CarryOverRequest[]>(initialData.carryOver);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');
  const [reportStartDate, setReportStartDate] = useState(() => toEAT(new Date(initialData.weekStart)).toISOString().slice(0, 10));
  const [reportEndDate, setReportEndDate] = useState(() => toEAT(new Date(initialData.weekEnd)).toISOString().slice(0, 10));
  const [consumptionReport, setConsumptionReport] = useState<ConsumptionReport | null>(null);
  const [consumptionLoading, setConsumptionLoading] = useState(false);
  const [consumptionExporting, setConsumptionExporting] = useState(false);
  const [consumptionError, setConsumptionError] = useState<string | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [accountActivity, setAccountActivity] = useState<AccountActivityEvent[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotalPages, setActivityTotalPages] = useState(1);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditVerification, setAuditVerification] = useState<{ valid: boolean; brokenAt?: number } | null>(null);

  // Load data when week changes
  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      try {
        const [totalsRes, tallyRes, statusRes, carryOverRes] = await Promise.all([
          fetch(`/api/finance?week=${weekStart}&action=totals`),
          fetch(`/api/finance?week=${weekStart}&action=tally`),
          fetch(`/api/finance?week=${weekStart}&action=status-board`),
          fetch(`/api/finance?week=${weekStart}&action=carry-over`),
        ]);

        const [totalsData, tallyData, statusData, carryOverData] = await Promise.all([
          totalsRes.json(),
          tallyRes.json(),
          statusRes.json(),
          carryOverRes.json(),
        ]);

        if (!cancelled) {
          setTotals(totalsData.totals);
          setTally(tallyData.tally);
          setStatusBoard(statusData.statusBoard);
          setCarryOver(carryOverData.carryOver);
        }
      } catch (error) {
        if (!cancelled) console.error('Failed to load finance data:', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [weekStart, refreshKey]);

  const handleWeekChange = (direction: 'prev' | 'next' | 'current') => {
    const current = new Date(weekStart);
    if (direction === 'prev') {
      current.setDate(current.getDate() - 7);
    } else if (direction === 'next') {
      current.setDate(current.getDate() + 7);
    } else {
      const now = new Date();
      const eatNow = toEAT(now);
      const day = eatNow.getUTCDay();
      const daysSinceMonday = (day + 6) % 7;
      current.setTime(eatNow.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);
      current.setUTCHours(0, 0, 0, 0);
    }
    const newWeekStart = new Date(current.getTime() - 3 * 60 * 60 * 1000).toISOString();
    setLoading(true);
    setWeekStart(newWeekStart);
  };

  const handleExport = async () => {
    try {
      const response = await fetch(`/api/finance?week=${weekStart}&action=export`);
      const data = await response.json();

      if (data.csv) {
        const blob = new Blob([data.csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = data.filename;
        link.click();
        URL.revokeObjectURL(link.href);
      }
    } catch (error) {
      console.error('Export failed:', error);
    }
  };

  const getConsumptionQuery = (action: 'consumption' | 'consumption-export') => {
    const startDate = new Date(`${reportStartDate}T00:00:00+03:00`);
    const endDate = new Date(`${reportEndDate}T23:59:59.999+03:00`);
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime()) || endDate < startDate) {
      throw new Error('Choose a valid date range');
    }

    const params = new URLSearchParams({
      action,
      periodType: 'custom',
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
    });
    return `/api/finance?${params}`;
  };

  const loadConsumptionReport = async () => {
    setConsumptionLoading(true);
    setConsumptionError(null);
    try {
      const response = await fetch(getConsumptionQuery('consumption'));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load consumption report');
      setConsumptionReport(data.report);
    } catch (error) {
      setConsumptionError(error instanceof Error ? error.message : 'Failed to load consumption report');
    } finally {
      setConsumptionLoading(false);
    }
  };

  const handleConsumptionExport = async () => {
    setConsumptionExporting(true);
    setConsumptionError(null);
    try {
      const response = await fetch(getConsumptionQuery('consumption-export'));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to export consumption report');
      if (!data.csv || !data.filename) throw new Error('The server did not return the consumption CSV');

      const blob = new Blob([data.csv], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = data.filename;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      setConsumptionError(error instanceof Error ? error.message : 'Failed to export consumption report');
    } finally {
      setConsumptionExporting(false);
    }
  };

  const loadAuditData = async (auditPageNumber = 1, activityPageNumber = 1) => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const [auditResponse, activityResponse] = await Promise.all([
        fetch(`/api/finance?action=audit&page=${auditPageNumber}&pageSize=50`),
        fetch(`/api/auth/account-activity?page=${activityPageNumber}&pageSize=50`),
      ]);
      const [auditData, activityData] = await Promise.all([auditResponse.json(), activityResponse.json()]);
      if (!auditResponse.ok) throw new Error(auditData.error || 'Failed to load audit trail');
      if (!activityResponse.ok) throw new Error(activityData.error || 'Failed to load account activity');
      setAuditEntries(auditData.audit.items);
      setAccountActivity(activityData.events);
      setAuditPage(auditData.audit.page);
      setAuditTotalPages(Math.max(1, auditData.audit.totalPages));
      setActivityPage(activityData.page);
      setActivityTotalPages(Math.max(1, activityData.totalPages));
    } catch (error) {
      setAuditError(error instanceof Error ? error.message : 'Failed to load audit data');
    } finally {
      setAuditLoading(false);
    }
  };

  const verifyAuditTrail = async () => {
    setAuditError(null);
    try {
      const response = await fetch('/api/finance?action=verify-audit');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Audit verification failed');
      setAuditVerification(data);
    } catch (error) {
      setAuditError(error instanceof Error ? error.message : 'Audit verification failed');
    }
  };

  const handleStore = async (request: FuelRequest) => {
    let selfReviewAck = false;
    if (request.selfProcessed || request.staffId === user?.id) {
      selfReviewAck = window.confirm('This is a self-raised request. Confirm that you reviewed it before storing.');
      if (!selfReviewAck) return;
    }

    try {
      const response = await fetch(`/api/requests/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_stored',
          expectedStatus: 'Processed',
          expectedVersion: request.version,
          selfReviewAck,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        alert(error.error || 'Failed to advance status');
        return;
      }

      // Refresh data
      setLoading(true);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      console.error('Advance failed:', error);
      alert('Failed to advance status');
    }
  };

  const weekStartDate = new Date(weekStart);
  const weekEndDate = new Date(weekStartDate);
  weekEndDate.setDate(weekEndDate.getDate() + 6);

  const weekRange = `${weekStartDate.toLocaleDateString('en-KE', { month: 'short', day: 'numeric' })} – ${weekEndDate.toLocaleDateString('en-KE', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  const consumptionColumns: Column<ConsumptionRow>[] = [
    { key: 'staffName', header: 'Staff' },
    { key: 'requests', header: 'Requests', className: 'tabular-nums text-right' },
    { key: 'totalLitresRequested', header: 'Requested (L)', render: row => row.totalLitresRequested.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'totalLitresReleased', header: 'Released (L)', render: row => row.totalLitresReleased.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'difference', header: 'Difference (L)', render: row => row.difference.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'totalKm', header: 'Distance (km)', render: row => row.totalKm.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'lkm', header: 'L/km', render: row => row.lkm.toFixed(3), className: 'tabular-nums text-right' },
    { key: 'outliers', header: 'Variance / outliers', render: row => `${row.flags.varianceCount} / ${row.flags.outsideLkmBand ? 'Yes' : 'No'}` },
  ];

  const consumptionRequestColumns: Column<FuelRequest>[] = [
    { key: 'reference', header: 'Request' },
    { key: 'staffName', header: 'Staff' },
    { key: 'from', header: 'From' },
    { key: 'to', header: 'To' },
    { key: 'litresRequested', header: 'Requested (L)', render: row => row.litresRequested.toFixed(2) },
    { key: 'litresReleased', header: 'Released (L)', render: row => (row.litresReleased ?? row.litresRequested).toFixed(2) },
    { key: 'distanceKm', header: 'Distance (km)', render: row => <DistanceDisplay request={row} /> },
    {
      key: 'lkm',
      header: 'L/km',
      render: row => row.distanceKm > 0 ? ((row.litresReleased ?? row.litresRequested) / row.distanceKm).toFixed(3) : 'N/A',
    },
    { key: 'processingRef', header: 'Processing Ref', render: row => row.processingRef ?? '—' },
  ];

  const auditColumns: Column<AuditEntry>[] = [
    { key: 'timestamp', header: 'Time (EAT)', render: row => new Date(row.timestamp).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) },
    { key: 'actorName', header: 'Actor' },
    { key: 'actorRole', header: 'Role' },
    { key: 'action', header: 'Action' },
    { key: 'outcome', header: 'Outcome' },
    { key: 'requestId', header: 'Request / Resource' },
    {
      key: 'context',
      header: 'Context',
      render: row => row.meta?.raisedByFinance
        ? row.meta.selfProcessed ? 'Finance-raised · self-processed' : 'Finance-raised'
        : row.selfAction ? 'Self-action' : '—',
    },
  ];

  const accountActivityColumns: Column<AccountActivityEvent>[] = [
    { key: 'timestamp', header: 'Time (EAT)', render: row => new Date(row.timestamp).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) },
    { key: 'actorName', header: 'Account' },
    { key: 'actorCode', header: 'Payroll' },
    { key: 'actorRole', header: 'Role' },
    { key: 'action', header: 'Activity' },
    { key: 'outcome', header: 'Outcome' },
  ];

  // Overview tab - summary cards
  // Tally tab columns
  const tallyColumns: Column<StaffTally>[] = [
    { key: 'staffName', header: 'Staff' },
    { key: 'requests', header: 'Requests', className: 'tabular-nums text-center' },
    { key: 'totalKm', header: 'Total km', render: (row) => row.totalKm.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'totalLitresRequested', header: 'Requested L', render: row => row.totalLitresRequested.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'totalLitresReleased', header: 'Released L', render: row => row.totalLitresReleased.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'difference', header: 'Difference L', render: row => (row.totalLitresReleased - row.totalLitresRequested).toFixed(2), className: 'tabular-nums text-right' },
    { key: 'highVarianceRequests', header: 'High variance', render: row => row.highVarianceRequests, className: 'tabular-nums text-center' },
    { key: 'lkm', header: 'L/km', render: (row) => row.totalKm > 0 ? row.lkm.toFixed(3) : 'N/A', className: 'tabular-nums text-right' },
    {
      key: 'statusCounts',
      header: 'Status',
      render: (row) => (
        <div className="flex gap-1">
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full" style={{ backgroundColor: '#E6B81E', color: '#1E2023' }}>
            ⏳ {row.statusCounts.Requested}
          </span>
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full" style={{ backgroundColor: '#2B90D9', color: '#1E2023' }}>
            ✅ {row.statusCounts.Processed}
          </span>
          <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full" style={{ backgroundColor: '#8BB82D', color: '#1E2023' }}>
            📦 {row.statusCounts.Stored}
          </span>
        </div>
      ),
    },
    {
      key: 'outlierFlag',
      header: '',
      render: (row) => row.outlierFlag ? (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full" style={{ backgroundColor: '#E6B81E', color: '#1E2023' }}>
          ⚠ Outlier
        </span>
      ) : null,
    },
  ];

  // Status board columns
  const statusColumns: Column<FuelRequest>[] = [
    { key: 'reference', header: 'Ref' },
    { key: 'staffName', header: 'Staff' },
    { key: 'from', header: 'From' },
    { key: 'to', header: 'To' },
    { key: 'distanceKm', header: 'km', render: (r) => <DistanceDisplay request={r} />, className: 'tabular-nums text-right' },
    { key: 'litresRequested', header: 'L', render: (r) => r.litresRequested.toFixed(2), className: 'tabular-nums text-right' },
    {
      key: 'actions',
      header: 'Action',
      render: (row) => {
        if (row.status === 'Requested') {
          return <span className="text-sm text-[#888]">Awaiting Admin</span>;
        }
        if (row.status !== 'Processed') return null;
        return (
          <Button
            size="sm"
            variant="primary"
            onClick={() => handleStore(row)}
            className="w-full"
          >
            Mark Stored
          </Button>
        );
      },
    },
  ];

  // Carry-over columns
  const carryOverColumns: Column<CarryOverRequest>[] = [
    { key: 'reference', header: 'Ref' },
    { key: 'staffName', header: 'Staff' },
    { key: 'from', header: 'From' },
    { key: 'to', header: 'To' },
    { key: 'distanceKm', header: 'km', render: (r) => <DistanceDisplay request={r} />, className: 'tabular-nums text-right' },
    { key: 'litresRequested', header: 'L', render: (r) => r.litresRequested.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'status', header: 'Status', render: (r) => (
      <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full" style={{
        backgroundColor: r.status === 'Requested' ? '#E6B81E' : r.status === 'Processed' ? '#2B90D9' : '#8BB82D',
        color: '#1E2023'
      }}>
        {r.status === 'Requested' ? '⏳' : r.status === 'Processed' ? '✅' : '📦'} {r.status}
      </span>
    )},
    { key: 'weeksOverdue', header: 'Weeks Overdue', className: 'tabular-nums text-center' },
    {
      key: 'actions',
      header: 'Action',
      render: (row) => {
        if (row.status === 'Requested') {
          return <span className="text-sm text-[#888]">Awaiting Admin</span>;
        }
        if (row.status !== 'Processed') return null;
        return (
          <Button
            size="sm"
            variant="primary"
            onClick={() => handleStore(row)}
            className="w-full"
          >
            Mark Stored
          </Button>
        );
      },
    },
  ];

  return (
    <MainLayout
      user={user}
      isPrototype={isPrototype}
      availableUsers={availableUsers}
      csrfToken={csrfToken}
      previousLoginAt={previousLoginAt}
      passwordResetNotice={passwordResetNotice}
    >
      <div className="w-full">
        {/* Header with week picker */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-semibold text-[#1E2023] dark:text-white">Finance Dashboard</h1>
            <p className="text-sm text-[#888] dark:text-[#666]">Weekly fuel requisition tally and processing</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="sm" onClick={() => handleWeekChange('prev')}>
              ← Previous Week
            </Button>
            <div className="px-4 py-2 text-center min-w-[200px] bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] rounded-lg">
              <p className="font-medium text-[#1E2023] dark:text-white">{weekRange}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => handleWeekChange('next')}>
              Next Week →
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleWeekChange('current')}>
              This Week
            </Button>
            <Button size="sm" onClick={handleExport}>
              Export CSV
            </Button>
          </div>
        </div>

        {/* Tab navigation */}
        <div className="flex gap-1 mb-6 border-b border-[#E5E5E5] dark:border-[#26292D] overflow-x-auto">
          {FINANCE_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'audit') void loadAuditData();
              }}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-[#B5441F] text-[#B5441F]'
                  : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading && (
          <div className="flex justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#B5441F] border-t-transparent" />
          </div>
        )}

        {!loading && (
          <>
            {activeTab === 'settings' && (
              <FuelSettingsPanel canEdit={true} csrfToken={csrfToken} />
            )}

            {/* Overview Tab */}
            {activeTab === 'overview' && (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 mb-6">
                <Card>
                  <CardContent className="p-6">
                    <p className="text-sm text-[#888] dark:text-[#666]">Total Litres</p>
                    <p className="text-3xl font-bold text-[#1E2023] dark:text-white mt-1">{totals.totalLitresReleased.toFixed(2)} L</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-6">
                    <p className="text-sm text-[#888] dark:text-[#666]">Total Distance</p>
                    <p className="text-3xl font-bold text-[#1E2023] dark:text-white mt-1">{totals.totalKm.toFixed(2)} km</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-6">
                    <p className="text-sm text-[#888] dark:text-[#666]">Requests</p>
                    <p className="text-3xl font-bold text-[#1E2023] dark:text-white mt-1">{totals.requestCount}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-6">
                    <p className="text-sm text-[#888] dark:text-[#666]">Overall L/km</p>
                    <p className="text-3xl font-bold text-[#1E2023] dark:text-white mt-1">{totals.totalKm > 0 ? totals.overallLkm.toFixed(3) : 'N/A'}</p>
                  </CardContent>
                </Card>
              </div>
            )}

            {activeTab === 'submit' && (
              <div className="max-w-2xl rounded-xl border border-[#E5E5E5] bg-white p-6 dark:border-[#26292D] dark:bg-[#1E2023]">
                <h2 className="text-xl font-semibold text-[#1E2023] dark:text-white">Create a verified fuel request</h2>
                <p className="mt-2 text-sm text-[#888] dark:text-[#AAA]">
                  Select verified locations and review the route-based fuel estimate before submission.
                </p>
                <a href="/staff/new-request" className="mt-5 inline-flex rounded-lg bg-[#B5441F] px-5 py-2.5 font-medium text-white">
                  Start a new request
                </a>
              </div>
            )}

            {/* Per-Staff Tally Tab */}
            {activeTab === 'tally' && (
              <div className="space-y-3">
                <Card>
                  <CardContent className="p-0">
                    <Table
                      columns={tallyColumns}
                      data={tally}
                      keyExtractor={(row) => row.staffId}
                      emptyMessage="No requests this week"
                    />
                  </CardContent>
                </Card>
                <p className="text-xs text-[#888] dark:text-[#AAA]">
                  Released litres and L/km use Processed and Stored requests only. Requested litres include open requests; high-variance counts reflect the submitted estimate comparison.
                </p>
              </div>
            )}

            {/* Status Board Tab */}
            {activeTab === 'status' && (
              <div className="grid gap-4 md:grid-cols-3">
                {statusBoard.map((column) => (
                  <Card key={column.status}>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full" style={{
                          backgroundColor: column.status === 'Requested' ? '#E6B81E' : column.status === 'Processed' ? '#2B90D9' : '#8BB82D',
                          color: '#1E2023'
                        }}>
                          {column.status === 'Requested' ? '⏳' : column.status === 'Processed' ? '✅' : '📦'} {column.status}
                        </span>
                        <span className="text-sm font-normal text-[#888] dark:text-[#666] ml-auto">
                          {column.requests.length}
                        </span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      {column.requests.length > 0 ? (
                        <Table
                          columns={statusColumns}
                          data={column.requests}
                          keyExtractor={(row) => row.id}
                          emptyMessage="No requests"
                        />
                      ) : (
                        <div className="p-6 text-center text-[#888] dark:text-[#666]">
                          No {column.status.toLowerCase()} requests
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* Carry-Over Tab */}
            {activeTab === 'carryover' && (
              <Card>
                <CardHeader>
                  <CardTitle>Carry-Over Requests</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {carryOver.length > 0 ? (
                    <Table
                      columns={carryOverColumns}
                      data={carryOver}
                      keyExtractor={(row) => row.id}
                      emptyMessage="No carry-over requests"
                    />
                  ) : (
                    <div className="p-6 text-center text-[#888] dark:text-[#666]">
                      No carry-over requests from previous weeks
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {activeTab === 'consumption' && (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Fuel Consumption Report</CardTitle>
                  </CardHeader>
                  <CardContent className="p-6">
                    <div className="flex flex-wrap items-end gap-4">
                      <label className="grid gap-1 text-sm">
                        Start date
                        <input
                          type="date"
                          value={reportStartDate}
                          onChange={event => setReportStartDate(event.target.value)}
                          className="rounded-lg border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] px-3 py-2"
                        />
                      </label>
                      <label className="grid gap-1 text-sm">
                        End date
                        <input
                          type="date"
                          value={reportEndDate}
                          onChange={event => setReportEndDate(event.target.value)}
                          className="rounded-lg border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] px-3 py-2"
                        />
                      </label>
                      <Button onClick={() => void loadConsumptionReport()} loading={consumptionLoading}>
                        Run Report
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void handleConsumptionExport()}
                        loading={consumptionExporting}
                      >
                        Export Report CSV
                      </Button>
                    </div>
                    <p className="mt-3 text-sm text-[#888] dark:text-[#666]">
                      Compares requested and released litres for processed requests. Each report view and export is recorded in the audit trail.
                    </p>
                    {consumptionError && (
                      <div className="mt-4 text-sm text-red-600 dark:text-red-400" role="alert">
                        {consumptionError}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {consumptionReport && (
                  <>
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                      <Card><CardContent className="p-5">
                        <p className="text-sm text-[#888]">Fuel requested</p>
                        <p className="mt-1 text-2xl font-semibold">{consumptionReport.fleetRow.totalLitresRequested.toFixed(2)} L</p>
                      </CardContent></Card>
                      <Card><CardContent className="p-5">
                        <p className="text-sm text-[#888]">Fuel released</p>
                        <p className="mt-1 text-2xl font-semibold">{consumptionReport.fleetRow.totalLitresReleased.toFixed(2)} L</p>
                      </CardContent></Card>
                      <Card><CardContent className="p-5">
                        <p className="text-sm text-[#888]">Distance</p>
                        <p className="mt-1 text-2xl font-semibold">{consumptionReport.fleetRow.totalKm.toFixed(2)} km</p>
                      </CardContent></Card>
                      <Card><CardContent className="p-5">
                        <p className="text-sm text-[#888]">Fleet L/km</p>
                        <p className="mt-1 text-2xl font-semibold">{consumptionReport.fleetRow.lkm.toFixed(3)}</p>
                      </CardContent></Card>
                    </div>

                    <Card>
                      <CardHeader><CardTitle>Per-person summary</CardTitle></CardHeader>
                      <CardContent className="p-0">
                        <Table
                          columns={consumptionColumns}
                          data={consumptionReport.rows}
                          keyExtractor={row => row.staffId}
                          emptyMessage="No processed requests in this period."
                        />
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader><CardTitle>Request-level details</CardTitle></CardHeader>
                      <CardContent className="p-0">
                        <Table
                          columns={consumptionRequestColumns}
                          data={consumptionReport.requests}
                          keyExtractor={row => row.id}
                          emptyMessage="No requests in this period."
                        />
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader><CardTitle>Outliers</CardTitle></CardHeader>
                      <CardContent>
                        {consumptionReport.outliers.length ? (
                          <ul className="space-y-2">
                            {consumptionReport.outliers.map(outlier => (
                              <li key={outlier.requestId} className="text-sm">
                                {outlier.staffName} · {outlier.reference} · {outlier.lkm.toFixed(3)} L/km
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-[#888]">No outliers in this period.</p>
                        )}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader><CardTitle>Self-raised requests</CardTitle></CardHeader>
                      <CardContent className="p-0">
                        <Table
                          columns={consumptionRequestColumns}
                          data={consumptionReport.requests.filter(request => request.raisedByFinance || request.selfProcessed || request.selfStored)}
                          keyExtractor={row => row.id}
                          emptyMessage="No self-raised requests in this period."
                        />
                      </CardContent>
                    </Card>
                  </>
                )}
              </div>
            )}

            {activeTab === 'audit' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-semibold text-[#1E2023] dark:text-white">Audit Trail</h2>
                    <p className="text-sm text-[#888] dark:text-[#666]">Recent actions across the requisition portal.</p>
                  </div>
                  <div className="flex gap-3">
                    <Button variant="secondary" onClick={() => void loadAuditData(auditPage, activityPage)} loading={auditLoading}>
                      Refresh
                    </Button>
                    <Button onClick={() => void verifyAuditTrail()}>
                      Verify Audit Chain
                    </Button>
                  </div>
                </div>
                {auditError && <div className="text-sm text-red-600 dark:text-red-400" role="alert">{auditError}</div>}
                {auditVerification && (
                  <div className={auditVerification.valid ? 'text-sm text-green-700' : 'text-sm text-red-600'} role="status">
                    {auditVerification.valid
                      ? 'Audit chain is valid.'
                      : `Audit chain verification failed at entry ${auditVerification.brokenAt ?? 'unknown'}.`}
                  </div>
                )}
                {auditLoading ? (
                  <div className="py-8 text-center" role="status">Loading audit data…</div>
                ) : (
                  <>
                    <Card>
                      <CardHeader><CardTitle>Audit Trail</CardTitle></CardHeader>
                      <CardContent className="p-0">
                        <Table
                          columns={auditColumns}
                          data={auditEntries}
                          keyExtractor={row => row.id}
                          emptyMessage="No audit events."
                        />
                      </CardContent>
                      <div className="flex items-center justify-between p-4 text-sm">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={auditPage <= 1 || auditLoading}
                          onClick={() => void loadAuditData(auditPage - 1, activityPage)}
                        >
                          Previous
                        </Button>
                        <span>Page {auditPage} of {auditTotalPages}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={auditPage >= auditTotalPages || auditLoading}
                          onClick={() => void loadAuditData(auditPage + 1, activityPage)}
                        >
                          Next
                        </Button>
                      </div>
                    </Card>
                    <Card>
                      <CardHeader><CardTitle>Account Activity</CardTitle></CardHeader>
                      <CardContent className="p-0">
                        <Table
                          columns={accountActivityColumns}
                          data={accountActivity}
                          keyExtractor={row => row.id}
                          emptyMessage="No account activity."
                        />
                      </CardContent>
                      <div className="flex items-center justify-between p-4 text-sm">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={activityPage <= 1 || auditLoading}
                          onClick={() => void loadAuditData(auditPage, activityPage - 1)}
                        >
                          Previous
                        </Button>
                        <span>Page {activityPage} of {activityTotalPages}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={activityPage >= activityTotalPages || auditLoading}
                          onClick={() => void loadAuditData(auditPage, activityPage + 1)}
                        >
                          Next
                        </Button>
                      </div>
                    </Card>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </MainLayout>
  );
}