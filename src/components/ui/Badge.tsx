'use client';

import { STATUS_BADGE_CONFIG } from '@/types';

interface BadgeProps {
  status: 'Requested' | 'Processed' | 'Stored';
  size?: 'sm' | 'md';
}

export function Badge({ status, size = 'md' }: BadgeProps) {
  const config = STATUS_BADGE_CONFIG[status];
  const sizes = {
    sm: 'px-2 py-0.5 text-xs gap-1',
    md: 'px-2.5 py-1 text-sm gap-1.5',
  };

  return (
    <span
      className={`inline-flex items-center font-medium rounded-full ${sizes[size]}`}
      style={{
        backgroundColor: config.fill,
        color: config.text,
      }}
      role="status"
      aria-label={`${config.label} status`}
    >
      <span aria-hidden="true">{config.icon}</span>
      <span>{config.label}</span>
    </span>
  );
}

// Generic badge for other uses
interface GenericBadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'outline' | 'success' | 'warning' | 'danger';
  size?: 'sm' | 'md';
}

export function GenericBadge({ children, variant = 'default', size = 'md' }: GenericBadgeProps) {
  const variants = {
    default: 'bg-[#26292D] text-white dark:bg-[#F9F8F6] dark:text-[#1E2023]',
    outline: 'bg-transparent border border-[#26292D] text-[#1E2023] dark:border-[#F9F8F6] dark:text-[#F9F8F6]',
    success: 'bg-[#8BB82D] text-[#1E2023]',
    warning: 'bg-[#E6B81E] text-[#1E2023]',
    danger: 'bg-[#DC2626] text-white',
  };

  const sizes = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-2.5 py-1 text-sm',
  };

  return (
    <span className={`inline-flex items-center font-medium rounded-full ${variants[variant]} ${sizes[size]}`}>
      {children}
    </span>
  );
}