import type { Timestamp } from './timestamp.ts';

/** A calendar day, written YYYY-MM-DD. Text order is time order. */
export type CalendarDay = string;

/** The time zone used where none is set. */
export const DEFAULT_TIME_ZONE = 'UTC';

/** Whether this computer knows a time zone by this name, such as Europe/Berlin. */
export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The day it is in a time zone at a moment, and the name of that day in English (FL-157, ADR 0051). */
export function calendarDayIn(
  timeZone: string,
  moment: Timestamp,
): { readonly day: CalendarDay; readonly weekday: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
  }).formatToParts(new Date(moment));
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    day: `${read('year').padStart(4, '0')}-${read('month')}-${read('day')}`,
    weekday: read('weekday'),
  };
}
