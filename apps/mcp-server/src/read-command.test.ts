import { describe, expect, it } from 'vitest';
import { readCommand } from './read-command.ts';

describe('readCommand', () => {
  it('reads purge entity with a type, a name and a reason, any number of other names, and a confirmation', () => {
    const purge = ['purge', 'entity', 'person', 'Anna Reyes', '--reason', 'erasure_requested'];
    const read = {
      kind: 'purge_entity',
      entityType: 'person',
      name: 'Anna Reyes',
      reason: 'erasure_requested',
      alsoNamed: [],
      isConfirmed: false,
    };

    expect(readCommand(purge)).toEqual(read);
    expect(readCommand([...purge, '--also-named', 'Anna', '--confirm', '--also-named', 'Ann'])).toEqual({
      ...read,
      alsoNamed: ['Anna', 'Ann'],
      isConfirmed: true,
    });
    for (const refused of [
      purge.slice(0, 4),
      ['purge', 'entity', 'person', ' ', '--reason', 'erasure_requested'],
      [...purge.slice(0, 5), 'because'],
      [...purge, '--also-named'],
      [...purge, '--force', 'yes'],
      [...purge, '--reason', 'secret_stored'],
    ]) {
      expect(readCommand(refused).kind, refused.join(' ')).toBe('invalid');
    }
  });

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

  it('reads the five forms of the callers command, with any number of access labels and an approver', () => {
    expect([
      readCommand(['callers', 'add', 'Invented clinician A', '--label', 'ward:a', '--label', 'ward:b']),
      readCommand(['callers', 'add', 'Invented clinician B']),
      readCommand(['callers', 'add', 'Invented clinician C', '--approver', '--label', 'ward:a']),
      readCommand(['callers', 'token', 'c-1']),
      readCommand(['callers', 'revoke', 'c-1']),
      readCommand(['callers', 'revoke-token', 't-1']),
      readCommand(['callers', 'list']),
    ]).toEqual([
      {
        kind: 'add_caller',
        name: 'Invented clinician A',
        accessLabels: ['ward:a', 'ward:b'],
        canApprove: false,
      },
      { kind: 'add_caller', name: 'Invented clinician B', accessLabels: [], canApprove: false },
      { kind: 'add_caller', name: 'Invented clinician C', accessLabels: ['ward:a'], canApprove: true },
      { kind: 'add_caller_token', callerId: 'c-1' },
      { kind: 'revoke_caller', callerId: 'c-1' },
      { kind: 'revoke_caller_token', tokenId: 't-1' },
      { kind: 'list_callers' },
    ]);
  });

  it('refuses a callers command with a flag it does not know or a label missing', () => {
    expect(readCommand(['callers', 'add', 'A', '--role', 'admin']).kind).toBe('invalid');
    expect(readCommand(['callers', 'add', 'A', '--label']).kind).toBe('invalid');
    expect(readCommand(['callers', 'add', 'A', '--approver', '--approver']).kind).toBe('invalid');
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

  it('reads annotations add with a kind and a file, and annotations list with a fact', () => {
    expect(
      readCommand(['annotations', 'add', 'f-1', '--kind', 'amendment_request', '--file', 'request.txt']),
    ).toEqual({
      kind: 'add_annotation',
      factId: 'f-1',
      annotationKind: 'amendment_request',
      path: 'request.txt',
    });
    expect(readCommand(['annotations', 'list', 'f-1'])).toEqual({ kind: 'list_annotations', factId: 'f-1' });
  });

  it('refuses annotations add with a kind it does not know or no file', () => {
    expect(readCommand(['annotations', 'add', 'f-1', '--kind', 'comment', '--file', 'a.txt']).kind).toBe(
      'invalid',
    );
    expect(readCommand(['annotations', 'add', 'f-1', '--kind', 'rebuttal']).kind).toBe('invalid');
    expect(readCommand(['annotations', 'list']).kind).toBe('invalid');
  });
});
