'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import type { User } from '@/types';
import ChangePasswordModal from '@/components/auth/ChangePasswordModal';
import { PROTOTYPE_ACTOR_COOKIE } from '@/lib/auth-constants';

function setPrototypeActorCookie(actorId: string): void {
  document.cookie = `${PROTOTYPE_ACTOR_COOKIE}=${actorId}; path=/; max-age=31536000; SameSite=Lax`;
}

interface HeaderProps {
  user: User | null;
  availableUsers?: User[];
  isPrototype?: boolean;
  csrfToken?: string;
  previousLoginAt?: string;
  passwordResetNotice?: string;
}

export function Header({
  user,
  availableUsers,
  isPrototype,
  csrfToken,
  previousLoginAt,
  passwordResetNotice,
}: HeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(user);

  // Sync with prop changes
  useEffect(() => {
    setCurrentUser(user);
  }, [user]);

  const navItems = [
    { href: '/staff', label: 'My Requests', roles: ['staff', 'finance_manager', 'admin'] },
    { href: '/finance', label: 'Finance Dashboard', roles: ['finance_manager'] },
    { href: '/admin', label: 'Staff Management', roles: ['admin'] },
  ];

  const filteredNav = navItems.filter(item => currentUser && item.roles.includes(currentUser.role));

  const handleSwitchUser = async (userId: string) => {
    if (!isPrototype) return;
    try {
      // Set cookie for server-side persistence
      setPrototypeActorCookie(userId);

      // Find the actor from available users
      const actor = availableUsers?.find(u => u.id === userId);
      if (actor) {
        setCurrentUser(actor);
        if (actor.role === 'finance_manager') {
          router.push('/finance');
        } else if (actor.role === 'admin') {
          router.push('/admin');
        } else {
          router.push('/staff');
        }
      }
    } catch (error) {
      console.error('Switch user error:', error);
    }
    setShowUserMenu(false);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  return (
    <header className="bg-white dark:bg-[#1E2023] border-b border-[#E5E5E5] dark:border-[#26292D] sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-3" aria-label="AppKINGS Fuel Portal Home">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#C8522E] flex items-center justify-center">
                <span className="text-white font-bold text-lg">♔</span>
              </div>
              <div>
                <span className="text-xl font-bold text-[#1E2023] dark:text-white tracking-wide">AppKINGS</span>
                <div className="flex h-1.5 gap-0.5 mt-0.5">
                  <div className="w-3 h-1.5 bg-[#E6B81E]" />
                  <div className="w-3 h-1.5 bg-[#C8522E]" />
                  <div className="w-3 h-1.5 bg-[#8BB82D]" />
                  <div className="w-3 h-1.5 bg-[#2B90D9]" />
                </div>
                <span className="text-xs uppercase tracking-widest text-[#1E2023] dark:text-white italic">Viable enterprise solutions</span>
              </div>
            </div>
          </Link>

          {/* Navigation */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Main navigation">
            {filteredNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`text-sm font-medium transition-colors ${
                  pathname === item.href
                    ? 'text-[#B5441F]'
                    : 'text-[#1E2023] dark:text-[#F9F8F6] hover:text-[#B5441F]'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          {/* Right side - User menu / Prototype switcher */}
          <div className="flex items-center gap-4">
            {isPrototype && availableUsers && availableUsers.length > 0 && (
              <div className="relative">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  className="gap-1.5"
                  aria-expanded={showUserMenu}
                  aria-haspopup="listbox"
                >
                  <span className="text-sm font-medium text-[#1E2023] dark:text-white">
                    Viewing as: {currentUser?.name}
                  </span>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </Button>

                {showUserMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setShowUserMenu(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] rounded-lg shadow-lg py-1 z-20">
                      {availableUsers.map((u) => (
                        <button
                          key={u.id}
                          onClick={() => handleSwitchUser(u.id)}
                          className={`w-full px-4 py-2 text-left text-sm ${
                            u.id === currentUser?.id
                              ? 'bg-[#B5441F] text-white'
                              : 'text-[#1E2023] dark:text-white hover:bg-[#F9F8F6] dark:hover:bg-[#26292D]'
                          } flex items-center gap-2`}
                          role="option"
                          aria-selected={u.id === currentUser?.id}
                        >
                          {u.id === currentUser?.id && <span aria-hidden="true">✓</span>}
                          <span>{u.name}</span>
                          <span className="text-xs text-[#888] dark:text-[#666] ml-auto capitalize">{u.role.replace('_', ' ')}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {currentUser && !isPrototype && (
              <>
                {/* Account menu for production mode */}
                <div className="relative">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAccountMenu(!showAccountMenu)}
                    className="gap-1.5"
                    aria-expanded={showAccountMenu}
                    aria-haspopup="listbox"
                  >
                    <span className="text-sm font-medium text-[#1E2023] dark:text-white">
                      {currentUser.name}
                    </span>
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </Button>

                  {showAccountMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-10"
                        onClick={() => setShowAccountMenu(false)}
                        aria-hidden="true"
                      />
                      <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#1E2023] border border-[#E5E5E5] dark:border-[#26292D] rounded-lg shadow-lg py-1 z-20">
                        {previousLoginAt && (
                          <div className="px-4 py-2 text-xs text-[#888] dark:text-[#666] border-b border-[#E5E5E5] dark:border-[#26292D]">
                            Last sign-in: {new Date(previousLoginAt).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}
                          </div>
                        )}
                        {passwordResetNotice && (
                          <div className="px-4 py-2 text-xs text-red-600 dark:text-red-400 border-b border-[#E5E5E5] dark:border-[#26292D]">
                            {passwordResetNotice}
                          </div>
                        )}
                        <button
                          onClick={() => { setShowAccountMenu(false); setShowChangePassword(true); }}
                          className="w-full px-4 py-2 text-left text-sm text-[#1E2023] dark:text-white hover:bg-[#F9F8F6] dark:hover:bg-[#26292D] flex items-center gap-2"
                          role="menuitem"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                          </svg>
                          Change Password
                        </button>
                        <button
                          onClick={handleLogout}
                          className="w-full px-4 py-2 text-left text-sm text-[#DC2626] hover:bg-[#F9F8F6] dark:hover:bg-[#26292D] flex items-center gap-2"
                          role="menuitem"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                          </svg>
                          Log Out
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {currentUser && isPrototype && (
              <div className="flex items-center gap-3">
                <span className="hidden sm:block text-sm text-[#1E2023] dark:text-white">
                  {currentUser.name}
                </span>
                <span className="px-2 py-1 text-xs font-medium rounded-full bg-[#F9F8F6] dark:bg-[#26292D] text-[#1E2023] dark:text-white capitalize">
                  {currentUser.role.replace('_', ' ')}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Change Password Modal */}
      <ChangePasswordModal
        isOpen={showChangePassword}
        onClose={() => setShowChangePassword(false)}
        csrfToken={csrfToken ?? ''}
      />
    </header>
  );
}