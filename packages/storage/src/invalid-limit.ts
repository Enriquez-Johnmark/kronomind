import { err, type Result } from '@kronomind/core';

/** The refusal of a read whose limit is not a whole number of at least 1, in both stores. */
export function invalidLimit(): Result<never> {
  return err('invalid_input', 'The limit must be a whole number of at least 1.');
}
