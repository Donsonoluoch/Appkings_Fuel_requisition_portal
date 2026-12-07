/**
 * Date utilities for EAT (Africa/Nairobi, UTC+3) timezone handling
 */

export function toEAT(date: Date): Date {
  // EAT is UTC+3
  return new Date(date.getTime() + 3 * 60 * 60 * 1000);
}

export function fromEAT(date: Date): Date {
  return new Date(date.getTime() - 3 * 60 * 60 * 1000);
}

export function getWeekBoundsEAT(date: Date = new Date()): { weekStart: Date; weekEnd: Date } {
  const eatDate = toEAT(date);
  const day = eatDate.getUTCDay(); // 0 = Sunday, 1 = Monday, etc.
  const daysSinceMonday = (day + 6) % 7; // Monday = 0

  const weekStart = new Date(eatDate);
  weekStart.setUTCDate(eatDate.getUTCDate() - daysSinceMonday);
  weekStart.setUTCHours(0, 0, 0, 0);

  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);
  weekEnd.setUTCHours(23, 59, 59, 999);

  return {
    weekStart: fromEAT(weekStart),
    weekEnd: fromEAT(weekEnd),
  };
}

export function formatEAT(date: Date, options: Intl.DateTimeFormatOptions = {}): string {
  const eatDate = toEAT(date);
  return eatDate.toLocaleDateString('en-KE', {
    timeZone: 'Africa/Nairobi',
    ...options,
  });
}

export function formatEATDateTime(date: Date): string {
  return formatEAT(date, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}