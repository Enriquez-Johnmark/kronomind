import type { Entity, FactWithSources, Source } from './fact.ts';
import type { ProposedChange } from './proposed-change.ts';

/** The form names and texts are compared in: one accent form, lower case, single spaces. */
function normalise(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

/**
 * Builds a check that says whether a text holds any of the names as whole words, whatever the
 * case and the spacing (FL-154, ADR 0049). One function for every store, so that they agree on
 * which rows name a person.
 */
export function createNameFinder(names: readonly string[]): (text: string) => boolean {
  const wanted = names.map(normalise).filter((name) => name !== '');
  if (wanted.length === 0) return () => false;
  const alternatives = wanted.map((name) => name.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&')).join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])(?:${alternatives})(?![\\p{L}\\p{N}\\p{M}])`, 'u');
  return (text) => pattern.test(normalise(text));
}

/** The rows that hold a name in their text, purged ones left out. */
export type NameMentions = {
  readonly entities: readonly Entity[];
  readonly facts: readonly FactWithSources[];
  readonly sources: readonly Source[];
  readonly proposals: readonly ProposedChange[];
};

/** The text of a proposal a purge can remove: its new fact's statement and value, and the names it would create. */
export function textsOfProposal(proposal: Pick<ProposedChange, 'newFact'>): readonly string[] {
  if (proposal.newFact === null) return [];
  const { fact, newEntities } = proposal.newFact;
  return [
    fact.statement,
    ...(fact.object.kind === 'value' ? [fact.object.value] : []),
    ...newEntities.map((entity) => entity.name),
  ];
}
