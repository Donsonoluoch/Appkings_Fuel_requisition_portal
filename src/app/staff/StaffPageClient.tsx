'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { MainLayout } from '@/components/layout/MainLayout';
import { Table, Column } from '@/components/ui/Table';
import type { FuelRequest, User, PaginatedResult } from '@/types';
import { CONFIG } from '@/types';

interface StaffPageClientProps {
  initialUser: User | null;
  initialRequests: PaginatedResult<FuelRequest>;
  isPrototype: boolean;
  availableUsers: User[];
  onSwitchUser: (userId: string) => void;
}

export default function StaffPageClient({
  initialUser,
  initialRequests,
  isPrototype,
  availableUsers,
  onSwitchUser,
}: StaffPageClientProps) {
  const router = useRouter();
  const [user] = useState<User | null>(initialUser);
  const [requests, setRequests] = useState<PaginatedResult<FuelRequest>>(initialRequests);
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState<'submit' | 'my-requests'>('submit');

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
          litres: parseFloat(formData.litres),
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
      const listResponse = await fetch('/api/requests');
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
      key: 'litres',
      header: 'Litres',
      render: (row) => row.litres.toFixed(2),
      className: 'tabular-nums',
    },
    {
      key: 'lkm',
      header: 'L/km',
      render: (row) => (row.distanceKm > 0 ? (row.litres / row.distanceKm).toFixed(3) : 'N/A'),
      className: 'tabular-nums',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge status={row.status} size="sm" />,
    },
    {
      key: 'outlier',
      header: '',
      render: (row) => row.outlierFlag ? (
        <Badge size="sm" variant="warning">⚠ Outlier</Badge>
      ) : null,
    },
  ];

  const handlePageChange = async (newPage: number) => {
    const response = await fetch(`/api/requests?page=${newPage}&pageSize=${requests.pageSize}`);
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
      onSwitchUser={onSwitchUser}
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
                onPageChange: handlePageChange,
              }}
            />
          </div>
        )}
      </div>
    </MainLayout>
  );
}