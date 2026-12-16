'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { FuelSettings, FuelSettingsUpdateInput } from '@/types';

interface FuelSettingsPanelProps {
  canEdit: boolean;
  csrfToken?: string;
}

const EMPTY_SETTINGS: FuelSettingsUpdateInput = {
  standardKmPerLitre: '',
  bufferPercent: '',
  maxOverridePercent: '',
  maxTankLitres: '',
  minTripKm: '',
  maxKm: '',
  samePlaceRadiusMeters: 200,
  allowSuburbs: false,
};

const NUMBER_FIELDS: Array<{
  key: keyof Pick<FuelSettingsUpdateInput, 'standardKmPerLitre' | 'bufferPercent' | 'maxOverridePercent' | 'maxTankLitres' | 'minTripKm' | 'maxKm' | 'samePlaceRadiusMeters'>;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'standardKmPerLitre', label: 'Standard vehicle efficiency (km/L)', min: 3, max: 30, step: 0.1 },
  { key: 'bufferPercent', label: 'Fuel estimate buffer (%)', min: 0, max: 50, step: 0.01 },
  { key: 'maxOverridePercent', label: 'Request variance allowance (%)', min: 0, max: 100, step: 0.01 },
  { key: 'maxTankLitres', label: 'Maximum tank capacity (L)', min: 10, max: 200, step: 0.1 },
  { key: 'minTripKm', label: 'Minimum route distance (km)', min: 0.1, max: 50, step: 0.1 },
  { key: 'maxKm', label: 'Maximum route distance (km)', min: 50, max: 5000, step: 0.01 },
  { key: 'samePlaceRadiusMeters', label: 'Same-place radius (m)', min: 0, max: 2000, step: 1 },
];

export function FuelSettingsPanel({ canEdit, csrfToken }: FuelSettingsPanelProps) {
  const [settings, setSettings] = useState<FuelSettingsUpdateInput>(EMPTY_SETTINGS);
  const [updatedAt, setUpdatedAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    void fetch('/api/settings', { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load fuel settings.');
        return data.settings as FuelSettings;
      })
      .then(value => {
        if (!active) return;
        setSettings({
          standardKmPerLitre: value.standardKmPerLitre,
          bufferPercent: value.bufferPercent,
          maxOverridePercent: value.maxOverridePercent,
          maxTankLitres: value.maxTankLitres,
          minTripKm: value.minTripKm,
          maxKm: value.maxKm,
          samePlaceRadiusMeters: value.samePlaceRadiusMeters,
          allowSuburbs: value.allowSuburbs,
        });
        setUpdatedAt(value.updatedAt);
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load fuel settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    setFieldErrors({});
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        },
        body: JSON.stringify(settings),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.errors && typeof data.errors === 'object') {
          setFieldErrors(data.errors as Record<string, string>);
          return;
        }
        throw new Error(data.error || 'Could not save fuel settings.');
      }
      const value = data.settings as FuelSettings;
      setSettings({
        standardKmPerLitre: value.standardKmPerLitre,
        bufferPercent: value.bufferPercent,
        maxOverridePercent: value.maxOverridePercent,
        maxTankLitres: value.maxTankLitres,
        minTripKm: value.minTripKm,
        maxKm: value.maxKm,
        samePlaceRadiusMeters: value.samePlaceRadiusMeters,
        allowSuburbs: value.allowSuburbs,
      });
      setUpdatedAt(value.updatedAt);
      setNotice('Fuel settings saved. New settings apply to future requests; existing requests retain their estimate snapshots.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save fuel settings.');
    } finally {
      setSaving(false);
    }
  };

  const updateValue = (key: keyof FuelSettingsUpdateInput, value: string | number | boolean) => {
    setSettings(previous => ({ ...previous, [key]: value }));
    setFieldErrors(previous => ({ ...previous, [key]: '' }));
  };

  return (
    <section className="mx-auto max-w-3xl space-y-5">
      <header>
        <h2 className="text-xl font-semibold text-[#1E2023] dark:text-white">Fuel estimate settings</h2>
        <p className="mt-1 text-sm text-[#666] dark:text-[#AAA]">
          These values validate routes and calculate recommended fuel amounts.
        </p>
        {updatedAt && (
          <p className="mt-1 text-xs text-[#888]">
            Last updated: {new Date(updatedAt).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })} EAT
          </p>
        )}
      </header>

      {loading ? <p role="status">Loading settings…</p> : (
        <form onSubmit={submit} className="space-y-5">
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          {notice && <p className="text-sm text-green-700" role="status">{notice}</p>}

          <div className="grid gap-4 md:grid-cols-2">
            {NUMBER_FIELDS.map(field => (
              <label key={field.key} className="grid gap-1 text-sm">
                <span className="font-medium">{field.label}</span>
                <input
                  type="number"
                  min={field.min}
                  max={field.max}
                  step={field.step}
                  value={settings[field.key]}
                  onChange={event => updateValue(field.key, field.key === 'samePlaceRadiusMeters'
                    ? event.target.valueAsNumber
                    : event.target.value)}
                  readOnly={!canEdit}
                  required
                  className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 read-only:bg-gray-50 dark:border-[#26292D] dark:bg-[#1E2023] dark:read-only:bg-[#26292D]"
                />
                {fieldErrors[field.key] && <span className="text-xs text-red-600" role="alert">{fieldErrors[field.key]}</span>}
                <span className="text-xs text-[#888]">Allowed: {field.min}–{field.max}</span>
              </label>
            ))}
          </div>

          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={settings.allowSuburbs}
              onChange={event => updateValue('allowSuburbs', event.target.checked)}
              disabled={!canEdit}
              className="mt-1"
            />
            <span>
              Allow suburbs as route endpoints
              <span className="block text-xs text-[#888]">When disabled, users must select a specific address, building, business or landmark.</span>
            </span>
          </label>
          {fieldErrors.allowSuburbs && <p className="text-xs text-red-600" role="alert">{fieldErrors.allowSuburbs}</p>}

          {canEdit && (
            <button
              type="submit"
              disabled={saving || loading}
              className="rounded-lg bg-[#B5441F] px-5 py-2.5 font-medium text-white disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save fuel settings'}
            </button>
          )}
        </form>
      )}
    </section>
  );
}
