import {
  type EntityPurgePlan,
  type NameMentions,
  planEntityPurge,
  purgeEntity,
  textsOfProposal,
} from '@kronomind/core';
import { clearAfterPurge } from './clear-after-purge.ts';
import type { Command } from './read-command.ts';
import type { PurgeCommandDeps } from './run-purge-command.ts';

/** A heading with one indented line per row, or "nothing". */
function describeRows(heading: string, rows: readonly (readonly string[])[]): readonly string[] {
  return rows.length === 0 ? [`${heading} nothing`] : [heading, ...rows.map((row) => `  ${row.join('\t')}`)];
}

const onOneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim();

/** What a purge left that holds one of the names, by identifier and without its text. */
function describeWhatIsLeft(mentions: NameMentions): readonly string[] {
  return describeRows('Still holds one of the names:', [
    ...mentions.entities.map(({ id }) => [id, 'entity']),
    ...mentions.facts.map(({ fact }) => [fact.id, 'fact']),
    ...mentions.sources.map(({ id }) => [id, 'source']),
    ...mentions.proposals.map(({ id }) => [id, 'proposed change']),
  ]);
}

/** What a purge would do, for the person to judge. The one place a purge command prints text. */
function describePlan(plan: EntityPurgePlan): readonly string[] {
  const { mentions } = plan;
  return [
    ...describeRows('Would be purged:', [
      ...plan.entities.map((entity) => [entity.id, `${entity.type} ${entity.name}`]),
      ...plan.facts.map(({ fact }) => [fact.id, fact.statement]),
      ...plan.sources.map((source) => [source.id, `the whole text of a ${source.kind}`]),
    ]),
    ...describeRows(
      'Kept, although the text it came from would be purged, because it is not a fact about it:',
      plan.keptFacts.map(({ fact }) => [fact.id, fact.statement]),
    ),
    ...describeRows('Left as it is, although it holds the name. Look whether it is the same one:', [
      ...mentions.entities.map((entity) => [entity.id, entity.type, entity.name]),
      ...mentions.facts.map(({ fact }) => [fact.id, 'fact', fact.statement]),
      ...mentions.sources.map((source) => [
        source.id,
        'source',
        onOneLine(source.content ?? source.locator ?? ''),
      ]),
      ...mentions.proposals.map((proposal) => [
        proposal.id,
        'proposed change',
        onOneLine(textsOfProposal(proposal).join(' ')),
      ]),
    ]),
    `Only these names were looked for: ${plan.names.join(', ')}. Give another with --also-named.`,
    'Nothing was changed. Run the command again with --confirm to purge. It cannot be undone.',
  ];
}

/**
 * Runs `purge entity` and returns the exit code (FL-155, ADR 0049). Without `--confirm` it shows
 * what would be purged and changes nothing. With it, it purges, prints identifiers and no text,
 * those of what still holds a name included, because the entity cannot be asked about again, closes the store and clears the database's files. A confirmed purge of a name nobody has clears
 * the files too, so that running the same purge again finishes a clearing that could not finish.
 */
export async function runPurgeEntityCommand(
  deps: PurgeCommandDeps,
  command: Extract<Command, { readonly kind: 'purge_entity' }>,
): Promise<number> {
  const { store, namespace, write } = deps;
  const refuse = (error: { readonly code: string; readonly message: string }): number => {
    write(`${error.code}: ${error.message}`);
    return 1;
  };
  const clear = async (): Promise<number> => {
    await store.close();
    const cleared = await clearAfterPurge(deps.purgedDatabase);
    for (const line of cleared.lines) write(line);
    return cleared.exitCode;
  };
  const found = await store.findEntities({ namespace, name: command.name, type: command.entityType });
  if (!found.ok) return refuse(found.error);
  const [entity] = found.value;
  if (entity === undefined) {
    write(`not_found: No ${command.entityType} of this name in this namespace.`);
    if (command.isConfirmed) await clear();
    return 1;
  }
  const input = { namespace, entityId: entity.id, alsoNamed: command.alsoNamed };
  if (!command.isConfirmed) {
    const plan = await planEntityPurge(deps, input);
    if (!plan.ok) return refuse(plan.error);
    for (const line of describePlan(plan.value)) write(line);
    return 0;
  }
  // A person's command has no caller (ADR 0038).
  const purged = await purgeEntity(
    { ...deps, caller: null },
    { ...input, trigger: 'person', reasonCode: command.reason },
  );
  if (!purged.ok) return refuse(purged.error);
  write(`Purged entities: ${purged.value.purgedEntityIds.join(', ')}`);
  write(`Purged facts: ${purged.value.purgedFactIds.join(', ') || 'none'}`);
  write(`Purged sources: ${purged.value.purgedSourceIds.join(', ') || 'none'}`);
  for (const line of describeWhatIsLeft(purged.value.mentions)) write(line);
  return clear();
}
