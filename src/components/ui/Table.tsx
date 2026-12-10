'use client';

import { ReactNode } from 'react';

export interface Column<T extends object> {
  key: string;
  header: string;
  render?: (row: T, index: number) => ReactNode;
  className?: string;
  headerClassName?: string;
}

export interface TableProps<T extends object> {
  columns: Column<T>[];
  data: T[];
  keyExtractor: (row: T) => string;
  emptyMessage?: string;
  striped?: boolean;
  hoverable?: boolean;
  className?: string;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    onPageChange: (page: number) => void;
  };
}

export function Table<T extends object>({
  columns,
  data,
  keyExtractor,
  emptyMessage = 'No data available',
  striped = true,
  hoverable = true,
  className = '',
  pagination,
}: TableProps<T>) {
  if (data.length === 0) {
    return (
      <div className="w-full">
        <div className="text-center py-12 text-[#888] dark:text-[#666]">
          {emptyMessage}
        </div>
      </div>
    );
  }

  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full text-sm" role="table">
        <thead>
          <tr className="bg-[#F9F8F6] dark:bg-[#26292D] text-left text-[#1E2023] dark:text-[#F9F8F6]">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`px-4 py-3 font-medium text-xs uppercase tracking-wider ${column.headerClassName || ''}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E5E5E5] dark:divide-[#26292D]">
          {data.map((row, rowIndex) => (
            <tr
              key={keyExtractor(row)}
              className={`
                ${striped && rowIndex % 2 === 1 ? 'bg-[#F9F8F6] dark:bg-[#26292D]' : 'bg-white dark:bg-[#1E2023]'}
                ${hoverable ? 'hover:bg-[#F0F0F0] dark:hover:bg-[#26292D]' : ''}
                transition-colors
              `}
            >
              {columns.map((column) => (
                <td key={column.key} className={`px-4 py-3 ${column.className || ''}`}>
                  {column.render
                    ? column.render(row, rowIndex)
                    : String(Object.getOwnPropertyDescriptor(row, column.key)?.value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {pagination && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-[#E5E5E5] dark:border-[#26292D]">
          <div className="text-sm text-[#888] dark:text-[#666]">
            Showing {pagination.page * pagination.pageSize - pagination.pageSize + 1} to{' '}
            {Math.min(pagination.page * pagination.pageSize, pagination.total)} of {pagination.total} results
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => pagination.onPageChange(pagination.page - 1)}
              disabled={pagination.page === 1}
              className="px-3 py-1.5 text-sm border border-[#E5E5E5] dark:border-[#26292D] rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#F9F8F6] dark:hover:bg-[#26292D] min-h-[44px]"
              aria-label="Previous page"
            >
              Previous
            </button>
            <button
              onClick={() => pagination.onPageChange(pagination.page + 1)}
              disabled={pagination.page === pagination.totalPages}
              className="px-3 py-1.5 text-sm border border-[#E5E5E5] dark:border-[#26292D] rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[#F9F8F6] dark:hover:bg-[#26292D] min-h-[44px]"
              aria-label="Next page"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Helper to compute total pages for pagination
export function getTotalPages(total: number, pageSize: number): number {
  return Math.ceil(total / pageSize);
}