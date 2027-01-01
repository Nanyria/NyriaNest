// Lend, due and return dates are calendar days. The API sends them as midnight
// UTC without a "Z", so work with the "yyyy-MM-dd" part and never shift them into
// local time, or a lend date could show as the day before.

/** Today in the user's own time zone, as "yyyy-MM-dd" (what <input type="date"> uses) */
export function todayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "2026-11-21T00:00:00" → "2026-11-21" */
export function dateOnly(apiDate: string): string {
  return apiDate.slice(0, 10);
}

/** "yyyy-MM-dd" + n months, like the backend's AddMonths: 31 Jan + 1 → 28/29 Feb (#133) */
export function addMonths(isoDay: string, months: number): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** "yyyy-MM-dd" + n days (#149) */
export function addDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A calendar day for display: "21 Nov 2026" */
export function formatDay(apiDate: string | null | undefined): string {
  if (!apiDate) return '';
  return new Date(`${dateOnly(apiDate)}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** A moment from the API as a Date: a time without an offset is UTC */
export function toMoment(apiDate: string | Date): Date {
  // StatusHistoryItem types it as Date, but JSON gives a string
  if (apiDate instanceof Date) return apiDate;
  const s = String(apiDate);
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
}

/** A moment (a history row's timestamp), shown as the day it was in local time */
export function formatMoment(apiDate: string | Date | null | undefined): string {
  if (!apiDate) return '';
  return toMoment(apiDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
