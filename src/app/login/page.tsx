'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';

export default function LoginPage() {
  const [payrollNumber, setPayrollNumber] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payrollNumber, password }),
        credentials: 'include', // Include cookies in the request
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'Payroll number or password not recognised');
        return;
      }

      // Successful login - do full page reload to target page so cookies are sent
      const role = data.role?.toLowerCase();
      let targetUrl = '/staff';
      if (role === 'finance_manager') {
        targetUrl = '/finance';
      } else if (role === 'admin') {
        targetUrl = '/admin';
      }
      window.location.href = targetUrl;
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
            AppKINGS Fuel Portal
          </CardTitle>
          <p className="text-sm text-[#888] dark:text-[#666] mt-2">
            Sign in to your account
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
              placeholder="ASL-PF001"
              autoComplete="username"
              required
              disabled={loading}
            />

            <Input
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              disabled={loading}
            />

            <Button type="submit" size="lg" className="w-full" loading={loading}>
              Log in
            </Button>
          </form>

          <div className="mt-6 text-center">
            <Link
              href="/activate"
              className="text-sm text-[#B5441F] hover:underline"
            >
              First time? Activate your account
            </Link>
          </div>

          <p className="mt-4 text-center text-xs text-[#888] dark:text-[#666]">
            Forgot your password? Ask the Admin.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}