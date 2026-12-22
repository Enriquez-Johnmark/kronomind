import pg from 'pg';

// Type parsers that make a Postgres row look like the SQLite store's row of the same query, so
// that both stores share their row mappers. Each pool gets them; pg's global parsers are left alone.

/** PostgreSQL's type identifiers, from pg_type: int8, json, jsonb and timestamptz. */
const INT8 = 20;
const JSON_TYPE = 114;
const JSONB = 3802;
const TIMESTAMPTZ = 1184;

/** A timestamptz as the server writes it with `DateStyle=ISO` and `TimeZone=UTC`. */
const UTC_TIMESTAMP = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?\+00$/u;

/**
 * A timestamptz in Kronomind's text form, `YYYY-MM-DDTHH:MM:SS.sssZ`. A stored time has at most
 * milliseconds, because every one is written from that form.
 */
export function toTimestampText(serverText: string): string {
  const match = UTC_TIMESTAMP.exec(serverText);
  if (match === null) throw new Error(`The time "${serverText}" is not a UTC timestamp in ISO form.`);
  const [, date, time, fraction] = match;
  return `${date}T${time}.${(fraction ?? '').padEnd(3, '0').slice(0, 3)}Z`;
}

/**
 * The parsers a store's pool uses: times as Kronomind's text, JSON as text for the row mappers to
 * parse, and int8 as a number, which an identity or a count stays well within. A new set for each
 * call, so that no pool shares state with another.
 */
export function createPostgresTypes(): pg.TypeOverrides {
  const types = new pg.TypeOverrides();
  types.setTypeParser(TIMESTAMPTZ, toTimestampText);
  types.setTypeParser(JSON_TYPE, (text: string) => text);
  types.setTypeParser(JSONB, (text: string) => text);
  types.setTypeParser(INT8, (text: string) => Number(text));
  return types;
}

/** The session settings every connection of a store starts with. */
export function sessionOptions(schema: string): string {
  // The schema first, and public for the vector extension; times written in UTC and ISO form.
  return `-c search_path=${schema},public -c TimeZone=UTC -c DateStyle=ISO`;
}
