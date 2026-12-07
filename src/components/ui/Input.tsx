'use client';

import { forwardRef, InputHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, helperText, className = '', id, ...props }, ref) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-[#1E2023] dark:text-[#F9F8F6] mb-1.5">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`
            w-full px-3 py-2 text-base text-[#1E2023] dark:text-[#F9F8F6]
            bg-white dark:bg-[#1E2023]
            border rounded-lg
            border-[#26292D] dark:border-[#F9F8F6]
            placeholder:text-[#888] dark:placeholder:text-[#666]
            focus:outline-none focus:ring-2 focus:ring-[#B5441F] focus:border-transparent
            disabled:bg-[#F9F8F6] disabled:cursor-not-allowed dark:disabled:bg-[#26292D]
            transition-colors min-h-[44px]
            ${error ? 'border-red-500 focus:ring-red-500' : ''}
            ${className}
          `}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
          {...props}
        />
        {error && (
          <p id={`${inputId}-error`} className="mt-1.5 text-sm text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={`${inputId}-helper`} className="mt-1.5 text-sm text-[#888] dark:text-[#666]">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';