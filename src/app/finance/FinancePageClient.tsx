'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Table, Column } from '@/components/ui/Table';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { MainLayout } from '@/components/layout/MainLayout';
import type { FuelRequest, User, WeeklyTotals, StaffTally, StatusBoardColumn, CarryOverRequest } from '@/types';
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
  onSwitchUser: (userId: string) => void;
}

export default function FinancePageClient({
  initialUser,
  initialData,
  isPrototype,
  availableUsers,
  onSwitchUser,
}: FinancePageClientProps) {
  const router = useRouter();
  const [user] = useState<User | null>(initialUser);
  const [weekStart, setWeekStart] = useState(initialData.weekStart);
  const [totals, setTotals] = useState<WeeklyTotals>(initialData.totals);
  const [tally, setTally] = useState<StaffTally[]>(initialData.tally);
  const [statusBoard, setStatusBoard] = useState<StatusBoardColumn[]>(initialData.statusBoard);
  const [carryOver, setCarryOver] = useState<CarryOverRequest[]>(initialData.carryOver);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'tally' | 'status' | 'carryover'>('overview');

  // Load data when week changes
  const loadData = async () => {
    setLoading(true);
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

      setTotals(totalsData.totals);
      setTally(tallyData.tally);
      setStatusBoard(statusData.statusBoard);
      setCarryOver(carryOverData.carryOver);
    } catch (error) {
      console.error('Failed to load finance data:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [weekStart]);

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

  const handleAdvance = async (requestId: string, currentStatus: FuelRequest['status'], version: number) => {
    try {
      const response = await fetch(`/api/requests/${requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'advance',
          expectedStatus: currentStatus,
          expectedVersion: version,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        alert(error.error || 'Failed to advance status');
        return;
      }

      // Refresh data
      loadData();
    } catch (error) {
      console.error('Advance failed:', error);
      alert('Failed to advance status');
    }
  };

  const weekStartDate = new Date(weekStart);
  const weekEndDate = new Date(weekStartDate);
  weekEndDate.setDate(weekEndDate.getDate() + 6);

  const weekRange = `${weekStartDate.toLocaleDateString('en-KE', { month: 'short', day: 'numeric' })} – ${weekEndDate.toLocaleDateString('en-KE', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  // Overview tab - summary cards
  // Tally tab columns
  const tallyColumns: Column<StaffTally>[] = [
    { key: 'staffName', header: 'Staff' },
    { key: 'requests', header: 'Requests', className: 'tabular-nums text-center' },
    { key: 'totalKm', header: 'Total km', render: (row) => row.totalKm.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'totalLitres', header: 'Total L', render: (row) => row.totalLitres.toFixed(2), className: 'tabular-nums text-right' },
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
    { key: 'distanceKm', header: 'km', render: (r) => r.distanceKm.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'litres', header: 'L', render: (r) => r.litres.toFixed(2), className: 'tabular-nums text-right' },
    {
      key: 'actions',
      header: 'Action',
      render: (row) => {
        const nextStatus = row.status === 'Requested' ? 'Processed' : row.status === 'Processed' ? 'Stored' : null;
        if (!nextStatus) return null;
        return (
          <Button
            size="sm"
            variant="primary"
            onClick={() => handleAdvance(row.id, row.status, row.version)}
            className="w-full"
          >
            Mark {nextStatus}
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
    { key: 'distanceKm', header: 'km', render: (r) => r.distanceKm.toFixed(2), className: 'tabular-nums text-right' },
    { key: 'litres', header: 'L', render: (r) => r.litres.toFixed(2), className: 'tabular-nums text-right' },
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
        const nextStatus = row.status === 'Requested' ? 'Processed' : row.status === 'Processed' ? 'Stored' : null;
        if (!nextStatus) return null;
        return (
          <Button
            size="sm"
            variant="primary"
            onClick={() => handleAdvance(row.id, row.status, row.version)}
            className="w-full"
          >
            Mark {nextStatus}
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
      onSwitchUser={onSwitchUser}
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
          {[
            { id: 'overview', label: 'Weekly Totals' },
            { id: 'tally', label: 'Per-Staff Tally' },
            { id: 'status', label: 'Status Board' },
            { id: 'carryover', label: 'Carry-Over' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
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
            {/* Overview Tab */}
            {activeTab === 'overview' && (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 mb-6">
                <Card>
                  <CardContent className="p-6">
                    <p className="text-sm text-[#888] dark:text-[#666]">Total Litres</p>
                    <p className="text-3xl font-bold text-[#1E2023] dark:text-white mt-1">{totals.totalLitres.toFixed(2)} L</p>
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

            {/* Per-Staff Tally Tab */}
            {activeTab === 'tally' && (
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
          </>
        )}
      </div>
    </MainLayout>
  );
}