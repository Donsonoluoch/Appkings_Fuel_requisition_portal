'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';

interface SessionWarningProps {
  idleExpiresAt: string; // ISO string
  onExtend: () => Promise<void>;
  onLogout: () => void;
}

export default function SessionWarning({ idleExpiresAt, onExtend, onLogout }: SessionWarningProps) {
  const [showWarning, setShowWarning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(0);

  useEffect(() => {
    const checkWarning = () => {
      const expiresAt = new Date(idleExpiresAt).getTime();
      const now = Date.now();
      const diff = expiresAt - now;

      // Show warning 2 minutes before expiry
      if (diff > 0 && diff <= 2 * 60 * 1000) {
        setShowWarning(true);
        setTimeLeft(Math.ceil(diff / 1000));
      } else {
        setShowWarning(false);
      }
    };

    checkWarning();
    const interval = setInterval(checkWarning, 1000);
    return () => clearInterval(interval);
  }, [idleExpiresAt]);

  useEffect(() => {
    if (!showWarning) return;
    const interval = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          setShowWarning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [showWarning]);

  if (!showWarning) return null;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;

  return (
    <div className="fixed bottom-4 right-4 z-50 w-full max-w-md animate-slide-in">
      <div className="bg-[#F9F8F6] dark:bg-[#26292D] border border-[#E5E5E5] dark:border-[#F9F8F6] rounded-xl p-4 shadow-lg">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 text-[#E6B81E] mt-0.5">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div className="flex-1">
            <p className="font-medium text-[#1E2023] dark:text-white">
              Your session will expire soon
            </p>
            <p className="text-sm text-[#888] dark:text-[#666] mt-1">
              You will be logged out in <strong>{minutes}:{seconds.toString().padStart(2, '0')}</strong> due to inactivity.
            </p>
          </div>
          <div className="flex gap-2 ml-2">
            <Button size="sm" variant="primary" onClick={onExtend}>
              Stay Signed In
            </Button>
            <Button size="sm" variant="ghost" onClick={onLogout}>
              Log Out
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}