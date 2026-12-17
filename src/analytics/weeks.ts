/**
 * Weeks start Monday in America/Mexico_City, which since 2022 is a fixed UTC-6
 * (no daylight saving). We shift to local wall-clock, snap to Monday, shift back.
 */
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MX_OFFSET_MS = 6 * 60 * 60 * 1000;

/** The UTC instant of Monday 00:00 (America/Mexico_City) of the week containing `instant`. */
export function weekStartUtc(instant: Date): Date {
  const local = new Date(instant.getTime() - MX_OFFSET_MS);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - sinceMonday);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() + MX_OFFSET_MS);
}
