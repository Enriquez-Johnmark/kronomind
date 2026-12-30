import { describe, expect, it } from 'vitest';
import { calendarDayIn, isTimeZone } from './calendar-day.ts';
import { toTimestamp } from './timestamp.ts';

const at = (text: string) => toTimestamp(new Date(text));

describe('calendarDayIn', () => {
  it('gives the day where the writer is, not the day in UTC', () => {
    const lateEvening = at('2027-01-08T04:30:00.000Z');

    expect(calendarDayIn('America/New_York', lateEvening)).toEqual({
      day: '2027-01-07',
      weekday: 'Thursday',
    });
    expect(calendarDayIn('UTC', lateEvening)).toEqual({ day: '2027-01-08', weekday: 'Friday' });
    expect(calendarDayIn('Asia/Tokyo', at('2026-12-31T15:00:00.000Z')).day).toBe('2027-01-01');
  });

  it('gives the right day on both sides of a change to and from summer time', () => {
    // Berlin is one hour ahead of UTC until 28 March 2027 at 01:00 UTC, and two hours after it.
    expect(calendarDayIn('Europe/Berlin', at('2027-03-27T22:59:59.999Z')).day).toBe('2027-03-27');
    expect(calendarDayIn('Europe/Berlin', at('2027-03-27T23:00:00.000Z')).day).toBe('2027-03-28');
    expect(calendarDayIn('Europe/Berlin', at('2027-03-28T21:59:59.999Z')).day).toBe('2027-03-28');
    expect(calendarDayIn('Europe/Berlin', at('2027-03-28T22:00:00.000Z')).day).toBe('2027-03-29');
    // And one hour ahead again from 31 October 2027 at 01:00 UTC.
    expect(calendarDayIn('Europe/Berlin', at('2027-10-31T22:30:00.000Z')).day).toBe('2027-10-31');
  });
});

describe('isTimeZone', () => {
  it('knows the names of time zones, and no others', () => {
    for (const name of ['UTC', 'Europe/Berlin', 'America/New_York'])
      expect(isTimeZone(name), name).toBe(true);
    for (const name of ['', 'Berlin', 'Europe/Nowhere', 'tomorrow'])
      expect(isTimeZone(name), name).toBe(false);
  });
});
