import type { User } from '@/types';

export function SuccessPage({ reference, user }: { reference: string; user: User }) {
  return (
    <div className="mx-auto max-w-2xl p-6 text-center">
      <div className="mb-6">
        <svg
          className="mx-auto h-16 w-16 text-green-600"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <h1 className="mt-4 text-2xl font-semibold text-gray-900 dark:text-white">Request Submitted</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-300">Your fuel request has been submitted successfully.</p>
      </div>

      <div className="mb-6 rounded-lg bg-gray-50 p-4 text-left dark:bg-[#26292D]">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-500">Reference</dt>
          <dd className="font-mono font-medium text-gray-900 dark:text-white">{reference}</dd>
          <dt className="text-gray-500">Submitted by</dt>
          <dd className="text-gray-900 dark:text-white">{user.name}</dd>
          <dt className="text-gray-500">Status</dt>
          <dd className="text-gray-900 dark:text-white">Pending Approval</dd>
        </dl>
      </div>

      <div className="flex justify-center gap-4">
        <a
          href="/staff/new-request"
          className="rounded-md bg-blue-600 px-6 py-3 text-white hover:bg-blue-700"
        >
          Submit Another Request
        </a>
        <a
          href="/staff"
          className="rounded-md bg-gray-200 px-6 py-3 text-gray-700 hover:bg-gray-300 dark:bg-[#26292D] dark:text-white"
        >
          Back to Dashboard
        </a>
      </div>
    </div>
  );
}
