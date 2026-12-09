'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge, GenericBadge } from '@/components/ui/Badge';
import { MainLayout } from '@/components/layout/MainLayout';
import { Table, Column } from '@/components/ui/Table';
import type { ConsumptionReport, FuelRequest, User, PaginatedResult } from '@/types';
import { CONFIG } from '@/types';

function formatRequestTime(value: string): string {
  return new Date(value).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

interface StaffPageClientProps {
  initialUser: User | null;
  initialRequests: PaginatedResult<FuelRequest>;
  isPrototype: boolean;
  availableUsers: User[];
  csrfToken?: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
}

export default function StaffPageClient({
  initialUser,
  initialRequests,
  isPrototype,
  availableUsers,
  csrfToken,
  previousLoginAt,
  passwordResetNotice,
}: StaffPageClientProps) {
  const router = useRouter();
  const [user] = useState<User | null>(initialUser);
  const [requests, setRequests] = useState<PaginatedResult<FuelRequest>>(initialRequests);
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<'submit' | 'my-requests' | 'my-consumption'>('submit');
  const [selfConsumption, setSelfConsumption] = useState<ConsumptionReport | null>(null);
  const [selfConsumptionLoading, setSelfConsumptionLoading] = useState(false);
  const [selfConsumptionError, setSelfConsumptionError] = useState<string | null>(null);

  // Form state
  const [formData, setFormData] = useState({
    from: '',
    to: '',
    distanceKm: '',
    litres: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.distanceKm || parseFloat(formData.distanceKm) <= 0) {
      newErrors.distanceKm = 'This is a required question';
    } else if (parseFloat(formData.distanceKm) > CONFIG.MAX_DISTANCE_KM) {
      newErrors.distanceKm = `Distance must not exceed ${CONFIG.MAX_DISTANCE_KM} km`;
    } else if (!/^\d+(\.\d{1,2})?$/.test(formData.distanceKm)) {
      newErrors.distanceKm = 'Distance must have at most 2 decimal places';
    }

    if (!formData.litres || parseFloat(formData.litres) <= 0) {
      newErrors.litres = 'This is a required question';
    } else if (parseFloat(formData.litres) > CONFIG.MAX_LITRES) {
      newErrors.litres = `Litres must not exceed ${CONFIG.MAX_LITRES} L`;
    } else if (!/^\d+(\.\d{1,2})?$/.test(formData.litres)) {
      newErrors.litres = 'Litres must have at most 2 decimal places';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setSubmitting(true);
    setSubmitSuccess(null);

    try {
      const response = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: formData.from.trim(),
          to: formData.to.trim(),
          distanceKm: parseFloat(formData.distanceKm),
          litresRequested: parseFloat(formData.litres),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (data.errors) {
          setErrors(data.errors);
        } else {
          throw new Error(data.error || 'Failed to submit request');
        }
        return;
      }

      setSubmitSuccess(data.request.reference);
      setFormData({ from: '', to: '', distanceKm: '', litres: '' });
      setErrors({});

      // Refresh requests list
      const listResponse = await fetch('/api/requests?scope=own');
      const listData = await listResponse.json();
      if (listData.items) {
        setRequests(listData);
      }
    } catch (error) {
      console.error('Submit error:', error);
      setErrors({ submit: 'Failed to submit request. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (request: FuelRequest) => {
    if (!window.confirm(`Withdraw request ${request.reference}?`)) return;

    try {
      const response = await fetch(`/api/requests/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'withdraw',
          expectedStatus: request.status,
          expectedVersion: request.version,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to withdraw request');
      setRequests(prev => ({
        ...prev,
        items: prev.items.map(item => item.id === data.request.id ? data.request : item),
      }));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Failed to withdraw request');
    }
  };

  const loadSelfConsumption = async () => {
    setSelfConsumptionLoading(true);
    setSelfConsumptionError(null);
    try {
      const response = await fetch('/api/finance?action=self-consumption');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load your consumption');
      setSelfConsumption(data.report);
    } catch (error) {
      setSelfConsumptionError(error instanceof Error ? error.message : 'Failed to load your consumption');
    } finally {
      setSelfConsumptionLoading(false);
    }
  };

  // Table columns for My Requests
  const columns: Column<FuelRequest>[] = [
    { key: 'reference', header: 'Reference' },
    {
      key: 'date',
      header: 'Date',
      render: (row) => new Date(row.submittedAt).toLocaleDateString('en-KE', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    },
    { key: 'from', header: 'From' },
    { key: 'to', header: 'To' },
    {
      key: 'distanceKm',
      header: 'Distance (km)',
      render: (row) => row.distanceKm.toFixed(2),
      className: 'tabular-nums',
    },
    {
      key: 'litresRequested',
      header: 'Litres',
      render: (row) => row.litresRequested.toFixed(2),
      className: 'tabular-nums',
    },
    {
      key: 'lkm',
      header: 'L/km',
      render: (row) => (row.distanceKm > 0 ? (row.litresRequested / row.distanceKm).toFixed(3) : 'N/A'),
      className: 'tabular-nums',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => row.closedKind
        ? <GenericBadge size="sm" variant={row.closedKind === 'DECLINED' ? 'danger' : 'warning'}>{row.closedKind}</GenericBadge>
        : <Badge status={row.status} size="sm" />,
    },
    {
      key: 'closeNote',
      header: 'Decline note',
      render: row => row.closedKind === 'DECLINED' ? row.closeNote ?? 'No note provided' : null,
    },
    {
      key: 'history',
      header: 'History',
      render: row => (
        <div className="space-y-1 text-xs">
          <div>Submitted · Staff · {formatRequestTime(row.submittedAt)}</div>
          {row.processedAt && (
            <div>Processed · Admin · {row.processedByName ?? 'Admin'} · {formatRequestTime(row.processedAt)}</div>
          )}
          {row.storedAt && (
            <div>Stored · Finance Manager · {row.storedByName ?? 'Finance Manager'} · {formatRequestTime(row.storedAt)}</div>
          )}
          {row.closedAt && (
            <div>
              {row.closedKind === 'DECLINED' ? 'Declined · Admin' : 'Withdrawn · Requester'} · {row.closedByName ?? row.staffName} · {formatRequestTime(row.closedAt)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      render: row => row.status === 'Requested' && !row.closedKind ? (
        <Button size="sm" variant="danger" onClick={() => handleWithdraw(row)}>
          Withdraw
        </Button>
      ) : null,
    },
    {
      key: 'outlier',
      header: '',
      render: (row) => row.outlierFlag ? (
        <GenericBadge size="sm" variant="warning">⚠ Outlier</GenericBadge>
      ) : null,
    },
  ];

  const consumptionColumns: Column<FuelRequest>[] = [
    { key: 'reference', header: 'Request' },
    {
      key: 'processedAt',
      header: 'Processed',
      render: row => row.processedAt ? formatRequestTime(row.processedAt) : '—',
    },
    { key: 'litresRequested', header: 'Requested (L)', render: row => row.litresRequested.toFixed(2) },
    { key: 'litresReleased', header: 'Released (L)', render: row => (row.litresReleased ?? 0).toFixed(2) },
    { key: 'distanceKm', header: 'Distance (km)', render: row => row.distanceKm.toFixed(2) },
    {
      key: 'lkm',
      header: 'L/km',
      render: row => row.distanceKm > 0 ? ((row.litresReleased ?? 0) / row.distanceKm).toFixed(3) : 'N/A',
    },
    { key: 'processingRef', header: 'Processing Ref', render: row => row.processingRef ?? '—' },
  ];

  const handlePageChange = async (newPage: number) => {
    const response = await fetch(`/api/requests?scope=own&page=${newPage}&pageSize=${requests.pageSize}`);
    const data = await response.json();
    if (data.items) {
      setRequests(data);
      setPage(newPage);
    }
  };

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
        {/* Tab navigation */}
        <div className="flex gap-1 mb-6 border-b border-[#E5E5E5] dark:border-[#26292D]">
          <button
            onClick={() => setActiveTab('submit')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'submit'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            Submit Request
          </button>
          <button
            onClick={() => setActiveTab('my-requests')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'my-requests'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            My Requests
          </button>
          <button
            onClick={() => {
              setActiveTab('my-consumption');
              void loadSelfConsumption();
            }}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'my-consumption'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            My Consumption
          </button>
        </div>

        {activeTab === 'submit' && (
          <div className="max-w-2xl">
            <div className="bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] rounded-xl p-6">
              <h1 className="text-2xl font-semibold text-[#1E2023] dark:text-white mb-6">New Fuel Request</h1>

              {submitSuccess && (
                <div className="mb-6 p-4 bg-[#8BB82D]/10 border border-[#8BB82D] rounded-lg text-[#8BB82D] dark:text-[#8BB82D]" role="status">
                  <p className="font-medium">Request submitted successfully!</p>
                  <p className="text-sm mt-1">Reference: <strong>{submitSuccess}</strong></p>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div className="grid gap-5 md:grid-cols-2">
                  <Input
                    label="From (optional)"
                    value={formData.from}
                    onChange={(e) => handleInputChange('from', e.target.value)}
                    placeholder="e.g., Nairobi"
                    maxLength={CONFIG.MAX_LOCATION_LENGTH}
                  />
                  <Input
                    label="To (optional)"
                    value={formData.to}
                    onChange={(e) => handleInputChange('to', e.target.value)}
                    placeholder="e.g., Mombasa"
                    maxLength={CONFIG.MAX_LOCATION_LENGTH}
                  />
                </div>

                <div className="grid gap-5 md:grid-cols-2">
                  <Input
                    label="Expected Distance (km) *"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={CONFIG.MAX_DISTANCE_KM}
                    value={formData.distanceKm}
                    onChange={(e) => handleInputChange('distanceKm', e.target.value)}
                    placeholder="e.g., 480.00"
                    error={errors.distanceKm}
                  />
                  <Input
                    label="Fuel Requested (L) *"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={CONFIG.MAX_LITRES}
                    value={formData.litres}
                    onChange={(e) => handleInputChange('litres', e.target.value)}
                    placeholder="e.g., 45.50"
                    error={errors.litres}
                  />
                </div>

                {errors.submit && (
                  <div className="text-red-600 dark:text-red-400 text-sm" role="alert">
                    {errors.submit}
                  </div>
                )}

                <div className="flex gap-3 pt-4">
                  <Button type="submit" size="lg" loading={submitting} className="w-full md:w-auto">
                    Submit Request
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setFormData({ from: '', to: '', distanceKm: '', litres: '' })} className="w-full md:w-auto">
                    Clear Form
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {activeTab === 'my-requests' && (
          <div className="bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] rounded-xl overflow-hidden">
            <div className="p-4 border-b border-[#E5E5E5] dark:border-[#26292D]">
              <h2 className="text-xl font-semibold text-[#1E2023] dark:text-white">My Requests</h2>
              <p className="text-sm text-[#888] dark:text-[#666] mt-1">
                Showing {requests.items.length} of {requests.total} requests
              </p>
            </div>
            <Table
              columns={columns}
              data={requests.items}
              keyExtractor={(row) => row.id}
              emptyMessage="No requests yet. Submit your first request using the Submit Request tab."
              pagination={{
                page: requests.page,
                pageSize: requests.pageSize,
                total: requests.total,
                totalPages: requests.totalPages,
                onPageChange: handlePageChange,
              }}
            />
          </div>
        )}

        {activeTab === 'my-consumption' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold text-[#1E2023] dark:text-white">My Consumption</h1>
                <p className="text-sm text-[#888] dark:text-[#666]">Processed and stored requests for the current week.</p>
              </div>
              <Button variant="secondary" onClick={() => void loadSelfConsumption()} loading={selfConsumptionLoading}>
                Refresh
              </Button>
            </div>
            {selfConsumptionError && (
              <div className="text-red-600 dark:text-red-400 text-sm" role="alert">{selfConsumptionError}</div>
            )}
            {selfConsumptionLoading ? (
              <div className="py-8 text-center" role="status">Loading your consumption…</div>
            ) : selfConsumption && (
              <>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-xl border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] p-5">
                    <p className="text-sm text-[#888]">Fuel requested</p>
                    <p className="mt-1 text-2xl font-semibold">{selfConsumption.fleetRow.totalLitresRequested.toFixed(2)} L</p>
                  </div>
                  <div className="rounded-xl border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] p-5">
                    <p className="text-sm text-[#888]">Fuel released</p>
                    <p className="mt-1 text-2xl font-semibold">{selfConsumption.fleetRow.totalLitresReleased.toFixed(2)} L</p>
                  </div>
                  <div className="rounded-xl border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] p-5">
                    <p className="text-sm text-[#888]">Distance</p>
                    <p className="mt-1 text-2xl font-semibold">{selfConsumption.fleetRow.totalKm.toFixed(2)} km</p>
                  </div>
                  <div className="rounded-xl border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] p-5">
                    <p className="text-sm text-[#888]">L/km</p>
                    <p className="mt-1 text-2xl font-semibold">{selfConsumption.fleetRow.lkm.toFixed(3)}</p>
                  </div>
                </div>
                <div className="rounded-xl bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] overflow-hidden">
                  <Table
                    columns={consumptionColumns}
                    data={selfConsumption.requests}
                    keyExtractor={row => row.id}
                    emptyMessage="No processed or stored requests this week."
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </MainLayout>
  );
}