import { describe, expect, it } from 'vitest';
import { readCommand } from './read-command.ts';

describe('readCommand', () => {
  it('reads import fhir with a file as the FHIR import, and refuses it without one', () => {
    expect(readCommand(['import', 'fhir', 'bundle.json'])).toEqual({
      kind: 'import_fhir',
      path: 'bundle.json',
    });
    expect(readCommand(['import', 'fhir']).kind).toBe('invalid');
  });

  it('reads demo healthcare as the demo', () => {
    expect(readCommand(['demo', 'healthcare'])).toEqual({ kind: 'demo_healthcare' });
  });

  it('reads the five forms of the callers command, with any number of access labels', () => {
    expect([
      readCommand(['callers', 'add', 'Invented clinician A', '--label', 'ward:a', '--label', 'ward:b']),
      readCommand(['callers', 'add', 'Invented clinician B']),
      readCommand(['callers', 'token', 'c-1']),
      readCommand(['callers', 'revoke', 'c-1']),
      readCommand(['callers', 'revoke-token', 't-1']),
      readCommand(['callers', 'list']),
    ]).toEqual([
      { kind: 'add_caller', name: 'Invented clinician A', accessLabels: ['ward:a', 'ward:b'] },
      { kind: 'add_caller', name: 'Invented clinician B', accessLabels: [] },
      { kind: 'add_caller_token', callerId: 'c-1' },
      { kind: 'revoke_caller', callerId: 'c-1' },
      { kind: 'revoke_caller_token', tokenId: 't-1' },
      { kind: 'list_callers' },
    ]);
  });

  it('refuses a callers command with a flag it does not know or a label missing', () => {
    expect(readCommand(['callers', 'add', 'A', '--role', 'admin']).kind).toBe('invalid');
    expect(readCommand(['callers', 'add', 'A', '--label']).kind).toBe('invalid');
    expect(readCommand(['callers', 'revoke']).kind).toBe('invalid');
  });
});
