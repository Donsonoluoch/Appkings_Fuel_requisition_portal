'use client';

import { ReactNode } from 'react';
import { Header } from './Header';
import { getAuthProvider } from '@/lib/auth';
import type { User } from '@/types';

interface MainLayoutProps {
  children: ReactNode;
  user: User | null;
  isPrototype?: boolean;
  availableUsers?: User[];
  onSwitchUser?: (userId: string) => void;
}

export function MainLayout({ children, user, isPrototype, availableUsers, onSwitchUser }: MainLayoutProps) {
  return (
    <div className="min-h-screen bg-[#F9F8F6] dark:bg-[#1E2023] flex flex-col">
      <Header
        user={user}
        isPrototype={isPrototype}
        availableUsers={availableUsers}
        onSwitchUser={onSwitchUser}
      />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>
      <footer className="bg-white dark:bg-[#1E2023] border-t border-[#E5E5E5] dark:border-[#26292D] py-4 px-4">
        <div className="max-w-7xl mx-auto text-center text-sm text-[#888] dark:text-[#666]">
          AppKINGS Fuel Requisition Portal &copy; {new Date().getFullYear()}
        </div>
      </footer>
    </div>
  );
}