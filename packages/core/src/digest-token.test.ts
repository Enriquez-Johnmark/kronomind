import { describe, expect, it } from 'vitest';
import { digestToken } from './digest-token.ts';

describe('digestToken', () => {
  it('gives the SHA-256 of a token as lower-case hex', async () => {
    // Worked out apart from this code, with Python's hashlib.sha256.
    expect(await digestToken('kmt_invented-token-for-a-test')).toBe(
      '9be8d85b4d142f34b05a69f60905e5329dd26e0e42831214019309352cf06511',
    );
  });
});
