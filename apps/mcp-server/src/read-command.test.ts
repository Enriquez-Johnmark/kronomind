import { describe, expect, it } from 'vitest';
import { readCommand } from './read-command.ts';

describe('readCommand', () => {
  it('reads import fhir with a file as the FHIR import, and refuses it without one', () => {
    expect(readCommand(['import', 'fhir', 'bundle.json'])).toEqual({
      kind: 'import_fhir',
      path: 'bundle.json',
      labelSystem: null,
    });
    expect(readCommand(['import', 'fhir']).kind).toBe('invalid');
  });

  it('reads import fhir with the code system whose meta.security codes become access labels', () => {
    expect(
      readCommand(['import', 'fhir', 'bundle.json', '--label-system', 'http://example.org/ward']),
    ).toEqual({
      kind: 'import_fhir',
      path: 'bundle.json',
      labelSystem: 'http://example.org/ward',
    });
    expect(readCommand(['import', 'fhir', 'bundle.json', '--label-system']).kind).toBe('invalid');
    expect(readCommand(['import', 'fhir', 'bundle.json', '--labels', 'x']).kind).toBe('invalid');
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

  it('reads reads list with no filter, and with a caller, a fact, a period and a limit', () => {
    expect(readCommand(['reads', 'list'])).toEqual({
      kind: 'list_reads',
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 100,
    });
    expect(
      readCommand([
        'reads',
        'list',
        '--caller',
        'c-1',
        '--fact',
        'f-1',
        '--since',
        '2026-06-01',
        '--until',
        '2026-06-02',
        '--limit',
        '5',
      ]),
    ).toEqual({
      kind: 'list_reads',
      callerId: 'c-1',
      factId: 'f-1',
      readFrom: '2026-06-01T00:00:00.000Z',
      readUntil: '2026-06-02T00:00:00.000Z',
      limit: 5,
    });
  });

  it('refuses reads list with a flag it does not know, a date it cannot read, or a limit below 1', () => {
    expect(readCommand(['reads', 'list', '--query', 'x']).kind).toBe('invalid');
    expect(readCommand(['reads', 'list', '--since', 'yesterday']).kind).toBe('invalid');
    expect(readCommand(['reads', 'list', '--limit', '0']).kind).toBe('invalid');
    expect(readCommand(['reads', 'list', '--caller']).kind).toBe('invalid');
  });
});
