/** The error code Postgres gives a duplicate primary key or unique value. */
const UNIQUE_VIOLATION = '23505';

/**
 * Whether node-postgres threw for a duplicate key: another connection wrote the same identifier
 * between a store's check and its insert. The store then answers `already_exists`, as it does when
 * it finds the identifier itself.
 */
export function isUniqueViolation(cause: unknown): boolean {
  return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === UNIQUE_VIOLATION;
}
