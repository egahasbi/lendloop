/**
 * Date range validation, overlap detection, overdue computation,
 * and relative automation activity formatting.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === value;
}

export function assertValidDateRange(startDate: string, endDate: string): void {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    throw new Error("BAD_REQUEST: Dates must use valid YYYY-MM-DD format.");
  }
  if (endDate < startDate) {
    throw new Error("BAD_REQUEST: End date must be on or after start date.");
  }
}

/**
 * Closed-interval overlap check for ISO YYYY-MM-DD strings.
 */
export function dateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Compute whole overdue days for an approved loan whose endDate is strictly before todayUtc.
 */
export function computeOverdueDays(endDate: string, todayUtc: string): number {
  if (!isValidIsoDate(endDate) || !isValidIsoDate(todayUtc)) return 0;
  if (endDate >= todayUtc) return 0;
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayUtc}T00:00:00Z`);
  return Math.floor((todayMs - endMs) / 86_400_000);
}

/**
 * Deterministic daily idempotency key for overdue reminders.
 */
export function buildOverdueIdempotencyKey(loanId: string, todayUtc: string): string {
  return `overdue:${loanId}:${todayUtc}`;
}

/**
 * Human-readable relative label for bonus automation activity display
 * (e.g. "Reminder sent 2 days ago").
 */
export function formatRelativeActivity(
  prefix: string,
  sentAtMs: number,
  nowMs: number = Date.now()
): string {
  const diffSec = Math.max(0, Math.floor((nowMs - sentAtMs) / 1000));
  if (diffSec < 60) return `${prefix} just now`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${prefix} ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${prefix} ${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${prefix} ${diffDays} ${diffDays === 1 ? "day" : "days"} ago`;
}
