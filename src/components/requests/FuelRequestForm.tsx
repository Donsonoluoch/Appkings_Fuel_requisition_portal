'use client';

import { FormEvent, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { CONFIG, type FuelRequest } from '@/types';

interface FuelRequestFormProps {
  onCreated?: (request: FuelRequest) => void;
}

export function FuelRequestForm({ onCreated }: FuelRequestFormProps) {
  const [formData, setFormData] = useState({
    from: '',
    to: '',
    distanceKm: '',
    litres: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const handleInputChange = (field: keyof typeof formData, value: string) => {
    setFormData(previous => ({ ...previous, [field]: value }));
    if (errors[field]) {
      setErrors(previous => ({ ...previous, [field]: '' }));
    }
  };

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    const distanceKm = Number(formData.distanceKm);
    const litres = Number(formData.litres);

    if (!formData.distanceKm || !Number.isFinite(distanceKm) || distanceKm <= 0) {
      nextErrors.distanceKm = 'This is a required question';
    } else if (distanceKm > CONFIG.MAX_DISTANCE_KM) {
      nextErrors.distanceKm = `Distance must not exceed ${CONFIG.MAX_DISTANCE_KM} km`;
    } else if (!/^\d+(\.\d{1,2})?$/.test(formData.distanceKm)) {
      nextErrors.distanceKm = 'Distance must have at most 2 decimal places';
    }

    if (!formData.litres || !Number.isFinite(litres) || litres <= 0) {
      nextErrors.litres = 'This is a required question';
    } else if (litres > CONFIG.MAX_LITRES) {
      nextErrors.litres = `Litres must not exceed ${CONFIG.MAX_LITRES} L`;
    } else if (!/^\d+(\.\d{1,2})?$/.test(formData.litres)) {
      nextErrors.litres = 'Litres must have at most 2 decimal places';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (!validate()) return;

    setSubmitting(true);
    setSubmitSuccess(null);
    setErrors({});

    try {
      const response = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: formData.from.trim(),
          to: formData.to.trim(),
          distanceKm: Number(formData.distanceKm),
          litresRequested: Number(formData.litres),
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        if (data.errors) {
          setErrors(data.errors);
          return;
        }
        throw new Error(data.error || 'Failed to submit request');
      }

      setSubmitSuccess(data.request.reference);
      setFormData({ from: '', to: '', distanceKm: '', litres: '' });
      onCreated?.(data.request);
    } catch (error) {
      setErrors({ submit: error instanceof Error ? error.message : 'Failed to submit request' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] rounded-xl p-6">
      <h1 className="text-2xl font-semibold text-[#1E2023] dark:text-white mb-6">New Fuel Requisition</h1>

      {submitSuccess && (
        <div className="mb-6 p-4 bg-[#8BB82D]/10 border border-[#8BB82D] rounded-lg text-[#8BB82D]" role="status">
          <p className="font-medium">Requisition submitted successfully!</p>
          <p className="text-sm mt-1">Reference: <strong>{submitSuccess}</strong></p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="grid gap-5 md:grid-cols-2">
          <Input
            label="From (optional)"
            value={formData.from}
            onChange={event => handleInputChange('from', event.target.value)}
            placeholder="e.g., Nairobi"
            maxLength={CONFIG.MAX_LOCATION_LENGTH}
          />
          <Input
            label="To (optional)"
            value={formData.to}
            onChange={event => handleInputChange('to', event.target.value)}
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
            onChange={event => handleInputChange('distanceKm', event.target.value)}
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
            onChange={event => handleInputChange('litres', event.target.value)}
            placeholder="e.g., 45.50"
            error={errors.litres}
          />
        </div>

        {errors.submit && (
          <div className="text-red-600 dark:text-red-400 text-sm" role="alert">{errors.submit}</div>
        )}

        <div className="flex gap-3 pt-4">
          <Button type="submit" size="lg" loading={submitting} className="w-full md:w-auto">
            Submit Requisition
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setFormData({ from: '', to: '', distanceKm: '', litres: '' })}
            className="w-full md:w-auto"
          >
            Clear Form
          </Button>
        </div>
      </form>
    </div>
  );
}
