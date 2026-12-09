'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';

export default function ActivatePage() {
  const router = useRouter();
  const [payrollNumber, setPayrollNumber] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payrollNumber, code, newPassword }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'Payroll number or activation code not recognised or expired');
        return;
      }

      // Successful activation - redirect based on role
      if (data.role === 'finance_manager') {
        router.push('/finance');
      } else if (data.role === 'admin') {
        router.push('/admin');
      } else {
        router.push('/staff');
      }
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F9F8F6] dark:bg-[#1E2023] flex items-center justify-center py-12 px-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl font-bold text-[#1E2023] dark:text-white">
            Activate Your Account
          </CardTitle>
          <p className="text-sm text-[#888] dark:text-[#666] mt-2">
            Enter your activation code and set a new password
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {error && (
              <div className="p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-600 dark:text-red-400 text-sm" role="alert">
                {error}
              </div>
            )}

            <Input
              label="Payroll Number"
              type="text"
              value={payrollNumber}
              onChange={(e) => setPayrollNumber(e.target.value)}
              placeholder="PFN ASL - P001"
              autoComplete="username"
              required
              disabled={loading}
            />

            <Input
              label="Activation Code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="K7QM-2XDF-9HPB"
              autoComplete="one-time-code"
              required
              disabled={loading}
              maxLength={14}
            />

            <Input
              label="New Password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              required
              disabled={loading}
              helperText="Minimum 8 characters. Cannot be your payroll number or name."
            />

            <Input
              label="Confirm Password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              disabled={loading}
            />

            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Activate and Sign In
            </Button>
          </form>

          <div className="mt-6 text-center">
            <Link
              href="/login"
              className="text-sm text-[#B5441F] hover:underline"
            >
              Already have an account? Sign in
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}