'use client';

import { ReactNode, use } from 'react';
import { io } from 'next/cache';
import { Header } from './Header';
import type { User } from '@/types';

interface MainLayoutProps {
  children: ReactNode;
  user: User | null;
  isPrototype?: boolean;
  availableUsers?: User[];
  csrfToken?: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
}

export function MainLayout({
  children,
  user,
  isPrototype,
  availableUsers,
  csrfToken,
  previousLoginAt,
  passwordResetNotice,
}: MainLayoutProps) {
  use(io());
  const copyrightYear = new Date().getFullYear();

  return (
    <div className="min-h-screen bg-[#F9F8F6] dark:bg-[#1E2023] flex flex-col">
      <Header
        key={user ? `${user.id}:${user.role}:${user.name}` : 'anonymous'}
        user={user}
        isPrototype={isPrototype}
        availableUsers={availableUsers}
        csrfToken={csrfToken}
        previousLoginAt={previousLoginAt}
        passwordResetNotice={passwordResetNotice}
      />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>
      <footer className="bg-white dark:bg-[#1E2023] border-t border-[#E5E5E5] dark:border-[#26292D] py-4 px-4">
        <div className="max-w-7xl mx-auto text-center text-sm text-[#888] dark:text-[#666]">
          AppKINGS Fuel Requisition Portal &copy; {copyrightYear}
        </div>
      </footer>
    </div>
  );
}