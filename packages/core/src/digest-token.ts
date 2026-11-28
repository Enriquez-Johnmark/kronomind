import { hashContent } from './operations/hash-content.ts';

/**
 * The digest a caller's token is stored and found by: its SHA-256 as lower-case hex (ADR 0030).
 * The token itself is never stored, so a copy of the database holds no working token.
 */
export function digestToken(token: string): Promise<string> {
  return hashContent(token);
}
