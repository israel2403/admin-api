import { describe, expect, it } from 'vitest';
import { WEEK_MS, weekStartUtc } from './weeks.js';

describe('weekStartUtc (Monday, America/Mexico_City)', () => {
  const monday = weekStartUtc(new Date());

  it('returns Monday 00:00 Mexico City, which is 06:00 UTC', () => {
    expect(monday.getUTCDay()).toBe(1); // Monday
    expect(monday.getUTCHours()).toBe(6);
    expect(monday.getUTCMinutes()).toBe(0);
    expect(monday.getUTCSeconds()).toBe(0);
    expect(monday.getUTCMilliseconds()).toBe(0);
  });

  it('keeps Sunday 23:59:59.999 in the week that started that Monday', () => {
    const sundayEnd = new Date(monday.getTime() + WEEK_MS - 1);
    expect(weekStartUtc(sundayEnd).getTime()).toBe(monday.getTime());
  });

  it('puts one millisecond before Monday 00:00 into the previous week', () => {
    const beforeMonday = new Date(monday.getTime() - 1);
    expect(weekStartUtc(beforeMonday).getTime()).toBe(monday.getTime() - WEEK_MS);
  });

  it('starts a new week exactly at the next Monday 00:00', () => {
    const nextMonday = new Date(monday.getTime() + WEEK_MS);
    expect(weekStartUtc(nextMonday).getTime()).toBe(nextMonday.getTime());
  });

  it('is idempotent on a week start', () => {
    expect(weekStartUtc(monday).getTime()).toBe(monday.getTime());
  });
});
