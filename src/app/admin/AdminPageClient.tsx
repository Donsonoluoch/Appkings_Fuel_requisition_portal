'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge, GenericBadge } from '@/components/ui/Badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Table, Column } from '@/components/ui/Table';
import { MainLayout } from '@/components/layout/MainLayout';
import { DistanceDisplay } from '@/components/requests/DistanceDisplay';
import { FuelSettingsPanel } from '@/components/settings/FuelSettingsPanel';
import type { AdminWeeklyCounts, AuditEntry, FuelRequest, PaginatedResult, User, StaffMember } from '@/types';

interface AdminPageClientProps {
  initialUser: User | null;
  initialStaff: StaffMember[];
  initialRequests: PaginatedResult<FuelRequest>;
  isPrototype: boolean;
  availableUsers: User[];
  csrfToken?: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
}

export default function AdminPageClient({
  initialUser,
  initialStaff,
  initialRequests,
  isPrototype,
  availableUsers,
  csrfToken,
  previousLoginAt,
  passwordResetNotice,
}: AdminPageClientProps) {
  const router = useRouter();
  const [user] = useState<User | null>(initialUser);
  const [staff, setStaff] = useState<StaffMember[]>(initialStaff);
  const [requests, setRequests] = useState<PaginatedResult<FuelRequest>>(initialRequests);
  const [weeklyCounts, setWeeklyCounts] = useState<AdminWeeklyCounts | null>(null);
  const [weeklyCountsError, setWeeklyCountsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'requests' | 'submit' | 'list' | 'create' | 'audit' | 'settings'>('requests');
  const [processingRequest, setProcessingRequest] = useState<FuelRequest | null>(null);
  const [processingForm, setProcessingForm] = useState({ processingRef: '', litresReleased: '', releaseNote: '' });
  const [processingError, setProcessingError] = useState<string | null>(null);
  const [processingSubmitting, setProcessingSubmitting] = useState(false);
  const [decliningRequest, setDecliningRequest] = useState<FuelRequest | null>(null);
  const [declineNote, setDeclineNote] = useState('');
  const [declineError, setDeclineError] = useState<string | null>(null);
  const [declineSubmitting, setDeclineSubmitting] = useState(false);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);

  useEffect(() => {
    let cancelled = false;

    const loadWeeklyCounts = async () => {
      try {
        const response = await fetch('/api/finance?action=admin-counts');
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to load weekly counts');
        if (!cancelled) setWeeklyCounts(data.counts);
      } catch (error) {
        if (!cancelled) {
          setWeeklyCountsError(error instanceof Error ? error.message : 'Failed to load weekly counts');
        }
      }
    };

    void loadWeeklyCounts();
    return () => {
      cancelled = true;
    };
  }, []);

  // Create form state
  const [createForm, setCreateForm] = useState({ code: '', name: '' });
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const handleInputChange = (field: string, value: string) => {
    setCreateForm(prev => ({ ...prev, [field]: value }));
    if (createErrors[field]) {
      setCreateErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  const validateCreateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!createForm.code.trim()) {
      newErrors.code = 'Staff code is required';
    } else if (!/^ASL-PF\d{3}$/i.test(createForm.code.trim())) {
      newErrors.code = 'Code must use the ASL-PF001 format.';
    }

    if (!createForm.name.trim()) {
      newErrors.name = 'Name is required';
    } else if (createForm.name.trim().length < 2) {
      newErrors.name = 'Name must be at least 2 characters';
    }

    setCreateErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();

    if (!validateCreateForm()) return;

    setCreateSubmitting(true);
    setCreateSuccess(null);

    try {
      const response = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          code: createForm.code.trim().toUpperCase(),
          name: createForm.name.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to create staff');
      }

      setCreateSuccess(data.staff.code);
      setCreateForm({ code: '', name: '' });
      setCreateErrors({});

      // Refresh staff list
      const listResponse = await fetch('/api/admin');
      const listData = await listResponse.json();
      if (listData.staff) {
        setStaff(listData.staff);
      }
    } catch (error) {
      console.error('Create error:', error);
      setCreateErrors({ submit: error instanceof Error ? error.message : 'Failed to create staff' });
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleRename = async (staffId: string, newName: string) => {
    if (!newName.trim() || newName.trim().length < 2) {
      alert('Name must be at least 2 characters');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rename',
          staffId,
          name: newName.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to rename staff');
      }

      setStaff(prev => prev.map(s => s.id === staffId ? { ...s, name: newName.trim() } : s));
      setEditingId(null);
    } catch (error) {
      console.error('Rename error:', error);
      alert(error instanceof Error ? error.message : 'Failed to rename staff');
    } finally {
      setLoading(false);
    }
  };

  const handleDeactivate = async (staffId: string, staffName: string) => {
    if (!confirm(`Deactivate ${staffName}? This will prevent them from logging in.`)) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'deactivate',
          staffId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to deactivate staff');
      }

      setStaff(prev => prev.map(s => s.id === staffId ? { ...s, isActive: false } : s));
    } catch (error) {
      console.error('Deactivate error:', error);
      alert(error instanceof Error ? error.message : 'Failed to deactivate staff');
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async (staffId: string, staffName: string) => {
    if (!confirm(`Reactivate ${staffName}?`)) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'activate',
          staffId,
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to activate staff');
      }

      setStaff(prev => prev.map(s => s.id === staffId ? { ...s, isActive: true } : s));
    } catch (error) {
      console.error('Activate error:', error);
      alert(error instanceof Error ? error.message : 'Failed to activate staff');
    } finally {
      setLoading(false);
    }
  };

  const handleResetCredential = async (staffId: string, staffName: string) => {
    if (!confirm(`Issue a new activation code for ${staffName}? The code will be shown once.`)) {
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset-credential',
          staffId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to reset credential');
      }

      // Show the one-time activation code.
      if (data.credential) {
        alert(
          `Activation code for ${staffName}:\n\n` +
          `Code: ${data.credential.activationCode}\n` +
          `Expires: ${new Date(data.credential.expiresAt).toLocaleString()}\n\n` +
          `Share this securely. The user must use it to activate their account and set a password.`
        );
      }
    } catch (error) {
      console.error('Reset credential error:', error);
      alert(error instanceof Error ? error.message : 'Failed to reset credential');
    } finally {
      setLoading(false);
    }
  };

  const handleProcessRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!processingRequest) return;

    setProcessingSubmitting(true);
    setProcessingError(null);
    try {
      const response = await fetch(`/api/requests/${processingRequest.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mark_processed',
          expectedStatus: processingRequest.status,
          expectedVersion: processingRequest.version,
          processingRef: processingForm.processingRef.trim(),
          litresReleased: Number(processingForm.litresReleased),
          releaseNote: processingForm.releaseNote.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to process request');
      if (!data.request) throw new Error('The server did not return the processed request');

      setRequests(prev => ({
        ...prev,
        items: prev.items.map(request => request.id === data.request.id ? data.request : request),
      }));
      setProcessingRequest(null);
      setProcessingForm({ processingRef: '', litresReleased: '', releaseNote: '' });
    } catch (error) {
      setProcessingError(error instanceof Error ? error.message : 'Failed to process request');
    } finally {
      setProcessingSubmitting(false);
    }
  };

  const handleDeclineRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!decliningRequest) return;

    setDeclineSubmitting(true);
    setDeclineError(null);
    try {
      const response = await fetch(`/api/requests/${decliningRequest.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'decline',
          expectedStatus: decliningRequest.status,
          expectedVersion: decliningRequest.version,
          closeNote: declineNote.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to decline request');
      if (!data.request) throw new Error('The server did not return the declined request');

      setRequests(prev => ({
        ...prev,
        items: prev.items.map(request => request.id === data.request.id ? data.request : request),
      }));
      setDecliningRequest(null);
      setDeclineNote('');
    } catch (error) {
      setDeclineError(error instanceof Error ? error.message : 'Failed to decline request');
    } finally {
      setDeclineSubmitting(false);
    }
  };

  const loadMyAuditTrail = async (page = 1) => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const response = await fetch(`/api/finance?action=audit&page=${page}&pageSize=50`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load your audit trail');
      setAuditEntries(data.audit.items);
      setAuditPage(data.audit.page);
      setAuditTotalPages(Math.max(1, data.audit.totalPages));
    } catch (error) {
      setAuditError(error instanceof Error ? error.message : 'Failed to load your audit trail');
    } finally {
      setAuditLoading(false);
    }
  };

  const auditColumns: Column<AuditEntry>[] = [
    {
      key: 'timestamp',
      header: 'Time (EAT)',
      render: row => new Date(row.timestamp).toLocaleString('en-KE', {
        timeZone: 'Africa/Nairobi',
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    },
    { key: 'action', header: 'Action' },
    { key: 'requestId', header: 'Request / Resource' },
    { key: 'outcome', header: 'Outcome' },
  ];

  const requestColumns: Column<FuelRequest>[] = [
    { key: 'reference', header: 'Request' },
    { key: 'staffName', header: 'Staff' },
    { key: 'from', header: 'From' },
    { key: 'to', header: 'To' },
    { key: 'distanceKm', header: 'Distance (km)', render: row => <DistanceDisplay request={row} /> },
    { key: 'litresRequested', header: 'Requested (L)', render: row => row.litresRequested.toFixed(2) },
    {
      key: 'status',
      header: 'Status',
      render: row => row.closedKind
        ? <GenericBadge variant="danger" size="sm">{row.closedKind}</GenericBadge>
        : <Badge status={row.status} size="sm" />,
    },
    {
      key: 'closeNote',
      header: 'Decline note',
      render: row => row.closedKind === 'DECLINED' ? row.closeNote : null,
    },
    {
      key: 'actions',
      header: 'Action',
      render: row => {
        if (row.status === 'Requested' && !row.closedKind) {
          return (
            <div className="flex flex-col gap-1">
              <Button
                size="sm"
                onClick={() => {
                  setDecliningRequest(null);
                  setProcessingRequest(row);
                  setProcessingForm({ processingRef: '', litresReleased: row.litresRequested.toFixed(2), releaseNote: '' });
                  setProcessingError(null);
                }}
              >
                Process
              </Button>
              {row.staffId !== user?.id && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setProcessingRequest(null);
                    setDecliningRequest(row);
                    setDeclineNote('');
                    setDeclineError(null);
                  }}
                >
                  Decline
                </Button>
              )}
            </div>
          );
        }
        if (row.status === 'Processed' && !row.closedKind) {
          return <span className="text-sm text-[#888]">Awaiting Finance</span>;
        }
        return null;
      },
    },
  ];

  // Table columns for staff list
  const columns: Column<StaffMember>[] = [
    { key: 'code', header: 'Code' },
    { key: 'name', header: 'Name' },
    {
      key: 'role',
      header: 'Role',
      render: (row) => (
        <GenericBadge
          variant={row.role === 'admin' ? 'danger' : row.role === 'finance_manager' ? 'warning' : 'success'}
          size="sm"
        >
          {row.role === 'finance_manager' ? 'Finance Manager' : row.role === 'admin' ? 'Admin' : 'Staff'}
        </GenericBadge>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      render: (row) => (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full"
          style={{
            backgroundColor: row.isActive ? '#8BB82D' : '#888888',
            color: '#1E2023'
          }}>
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex gap-2">
          {editingId === row.id ? (
            <>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRename(row.id, editName);
                  if (e.key === 'Escape') setEditingId(null);
                }}
                className="w-40"
                autoFocus
              />
              <Button size="sm" variant="primary" onClick={() => handleRename(row.id, editName)}>
                Save
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setEditingId(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => { setEditName(row.name); setEditingId(row.id); }}>
                Rename
              </Button>
              {row.isActive ? (
                <Button size="sm" variant="ghost" onClick={() => handleDeactivate(row.id, row.name)}>
                  Deactivate
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => handleActivate(row.id, row.name)}>
                  Activate
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => handleResetCredential(row.id, row.name)}>
                Reset Cred
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const releaseNoteRequired = Boolean(
    processingRequest?.recommendedLitres !== undefined
    && processingRequest.appliedMaxOverridePercent !== undefined
    && Number(processingForm.litresReleased) > processingRequest.recommendedLitres
      * (1 + processingRequest.appliedMaxOverridePercent / 100)
  );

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
            onClick={() => setActiveTab('requests')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'requests'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            Requests ({requests.items.filter(request => request.status === 'Requested' && !request.closedKind).length} pending)
          </button>
          <button
            onClick={() => setActiveTab('submit')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'submit'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            New Requisition
          </button>
          <button
            onClick={() => setActiveTab('list')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'list'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            Staff List
          </button>
          <button
            onClick={() => setActiveTab('create')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'create'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            Add Staff
          </button>
          <button
            onClick={() => {
              setActiveTab('audit');
              void loadMyAuditTrail();
            }}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'audit'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            My Audit Trail
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === 'settings'
                ? 'border-[#B5441F] text-[#B5441F]'
                : 'border-transparent text-[#888] dark:text-[#666] hover:text-[#1E2023] dark:hover:text-white'
            }`}
          >
            Fuel Settings
          </button>
        </div>

        {activeTab === 'settings' && <FuelSettingsPanel canEdit={false} />}

        {activeTab === 'requests' && (
          <div className="space-y-6">
            {weeklyCountsError && (
              <div className="text-sm text-red-600 dark:text-red-400" role="alert">{weeklyCountsError}</div>
            )}
            {weeklyCounts && (
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div>
                    <h2 className="font-semibold text-[#1E2023] dark:text-white">This week’s request counts</h2>
                    <p className="text-xs text-[#888]">
                      {new Date(weeklyCounts.weekStart).toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium' })}
                      {' – '}
                      {new Date(weeklyCounts.weekEnd).toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium' })}
                    </p>
                  </div>
                  <div className="flex gap-6 text-sm">
                    <span>Requested <strong>{weeklyCounts.requested}</strong></span>
                    <span>Processed <strong>{weeklyCounts.processed}</strong></span>
                  </div>
                </CardContent>
              </Card>
            )}
            {processingRequest && (
              <Card>
                <CardHeader>
                  <CardTitle>Process {processingRequest.reference}</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                  <form onSubmit={handleProcessRequest} className="space-y-5">
                    <p className="text-sm text-[#888] dark:text-[#666]">
                      Enter the voucher reference and the litres actually released. The request will then be available to Finance for storage.
                    </p>
                    <div className="grid gap-5 md:grid-cols-2">
                      <Input
                        label="Processing / Voucher Reference"
                        value={processingForm.processingRef}
                        onChange={event => setProcessingForm(prev => ({ ...prev, processingRef: event.target.value }))}
                        minLength={3}
                        maxLength={40}
                        required
                      />
                      <Input
                        label="Litres Released"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max="500"
                        value={processingForm.litresReleased}
                        onChange={event => setProcessingForm(prev => ({ ...prev, litresReleased: event.target.value }))}
                        required
                      />
                    </div>
                    <label className="block text-sm font-medium text-[#1E2023] dark:text-white">
                      Release note {releaseNoteRequired ? '*' : '(optional)'}
                      <textarea
                        value={processingForm.releaseNote}
                        onChange={event => setProcessingForm(previous => ({ ...previous, releaseNote: event.target.value }))}
                        maxLength={300}
                        minLength={releaseNoteRequired || processingForm.releaseNote.length > 0 ? 10 : undefined}
                        required={releaseNoteRequired}
                        rows={3}
                        className="mt-1 block w-full rounded-lg border border-[#E5E5E5] bg-white p-3 dark:border-[#26292D] dark:bg-[#1E2023]"
                      />
                      <span className="mt-1 block text-xs text-[#888]">
                        {releaseNoteRequired ? 'Required: explain why the released amount exceeds the allowance (10–300 characters).' : 'Optional; if provided, use 10–300 characters. Required when released litres exceed the approved variance allowance.'}
                      </span>
                    </label>
                    {processingError && (
                      <div className="text-red-600 dark:text-red-400 text-sm" role="alert">
                        {processingError}
                      </div>
                    )}
                    <div className="flex gap-3">
                      <Button type="submit" loading={processingSubmitting}>
                        Confirm Processed
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={processingSubmitting}
                        onClick={() => setProcessingRequest(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}
            {decliningRequest && (
              <Card>
                <CardHeader>
                  <CardTitle>Decline {decliningRequest.reference}</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                  <form onSubmit={handleDeclineRequest} className="space-y-5">
                    <p className="text-sm text-[#888] dark:text-[#666]">
                      A note is optional and will be visible to the requester. Declining closes the request without changing its status.
                    </p>
                    <label className="block text-sm font-medium text-[#1E2023] dark:text-white">
                      Optional reason for decline
                      <textarea
                        value={declineNote}
                        onChange={event => setDeclineNote(event.target.value)}
                        maxLength={300}
                        rows={4}
                        className="mt-1 block w-full rounded-lg border border-[#E5E5E5] dark:border-[#26292D] bg-white dark:bg-[#1E2023] p-3 text-[#1E2023] dark:text-white"
                      />
                      <span className="mt-1 block text-xs text-[#888]">{declineNote.length}/300</span>
                    </label>
                    {declineError && (
                      <div className="text-red-600 dark:text-red-400 text-sm" role="alert">
                        {declineError}
                      </div>
                    )}
                    <div className="flex gap-3">
                      <Button type="submit" loading={declineSubmitting}>
                        Confirm Decline
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={declineSubmitting}
                        onClick={() => setDecliningRequest(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader>
                <CardTitle>Fuel Requests</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table
                  columns={requestColumns}
                  data={requests.items}
                  keyExtractor={request => request.id}
                  emptyMessage="No fuel requests have been submitted yet."
                />
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'submit' && (
          <div className="max-w-2xl rounded-xl border border-[#E5E5E5] bg-white p-6 dark:border-[#26292D] dark:bg-[#1E2023]">
            <h2 className="text-xl font-semibold">Create a verified fuel request</h2>
            <p className="mt-2 text-sm text-[#888]">Choose verified locations and review the server-calculated route and fuel estimate before submission.</p>
            <a href="/staff/new-request" className="mt-5 inline-flex rounded-lg bg-[#B5441F] px-5 py-2.5 font-medium text-white">
              Start a new request
            </a>
          </div>
        )}

        {activeTab === 'list' && (
          <Card>
            <CardHeader>
              <CardTitle>Staff Members</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {staff.length > 0 ? (
                <Table
                  columns={columns}
                  data={staff}
                  keyExtractor={(row) => row.id}
                  emptyMessage="No staff members yet"
                />
              ) : (
                <div className="p-6 text-center text-[#888] dark:text-[#666]">
                  No staff members yet. Use the Add Staff tab to create the first account.
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {activeTab === 'create' && (
          <div className="max-w-2xl">
            <Card>
              <CardHeader>
                <CardTitle>Create Staff Account</CardTitle>
              </CardHeader>
              <CardContent className="p-6">
                <form onSubmit={handleCreate} className="space-y-5" noValidate>
                  <div className="grid gap-5 md:grid-cols-2">
                    <Input
                      label="Staff Code *"
                      value={createForm.code}
                      onChange={(e) => handleInputChange('code', e.target.value)}
                      placeholder="e.g., ASL-PF001"
                      error={createErrors.code}
                      className="text-uppercase"
                    />
                    <Input
                      label="Full Name *"
                      value={createForm.name}
                      onChange={(e) => handleInputChange('name', e.target.value)}
                      placeholder="e.g., John Doe"
                      error={createErrors.name}
                    />
                  </div>

                  {createErrors.submit && (
                    <div className="text-red-600 dark:text-red-400 text-sm" role="alert">
                      {createErrors.submit}
                    </div>
                  )}

                  {createSuccess && (
                    <div className="p-4 bg-[#8BB82D]/10 border border-[#8BB82D] rounded-lg text-[#8BB82D] dark:text-[#8BB82D]" role="status">
                      <p className="font-medium">Staff account created successfully!</p>
                      <p className="text-sm mt-1">Code: <strong>{createSuccess}</strong></p>
                      <p className="text-sm mt-1">Issue a one-time activation code from the Staff list. The staff member will set their own password during activation.</p>
                    </div>
                  )}

                  <div className="flex gap-3 pt-4">
                    <Button type="submit" size="lg" loading={createSubmitting} className="w-full md:w-auto">
                      Create Staff Account
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setCreateForm({ code: '', name: '' })} className="w-full md:w-auto">
                      Clear Form
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'audit' && (
          <Card>
            <CardHeader>
              <CardTitle>My Audit Trail</CardTitle>
            </CardHeader>
            {auditError && <div className="p-4 text-sm text-red-600 dark:text-red-400" role="alert">{auditError}</div>}
            {auditLoading ? (
              <div className="p-6 text-center" role="status">Loading your audit events…</div>
            ) : (
              <>
                <CardContent className="p-0">
                  <Table
                    columns={auditColumns}
                    data={auditEntries}
                    keyExtractor={row => row.id}
                    emptyMessage="No audit events for your actions."
                  />
                </CardContent>
                <div className="flex items-center justify-between p-4 text-sm">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={auditPage <= 1 || auditLoading}
                    onClick={() => void loadMyAuditTrail(auditPage - 1)}
                  >
                    Previous
                  </Button>
                  <span>Page {auditPage} of {auditTotalPages}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={auditPage >= auditTotalPages || auditLoading}
                    onClick={() => void loadMyAuditTrail(auditPage + 1)}
                  >
                    Next
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}
      </div>
    </MainLayout>
  );
}