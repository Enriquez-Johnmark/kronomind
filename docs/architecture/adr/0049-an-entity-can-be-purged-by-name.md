# An entity can be purged by name

Status: accepted, by the owner on 2026-12-30, after review. The author wrote it while building EPIC-21. The owner had agreed, in `grilling` rounds 1 to 3 for personal business memory, that Kronomind can erase a person's name, what goes with it, and that only a person can ask for it, with a command. Built as FL-154 and FL-155 in [EPIC-21](../../roadmap/epics/EPIC-21.md). It answers question 7 of [ADR 0012](0012-purge-is-the-one-exception.md) and Q-84.

A **purge** can have an entity as its target, in every **domain** and on every store. It replaces the entity's name with the marker `[purged]`, once, and it takes everything Kronomind knows about that entity with it.

1. **The entity** is the one named, with every entity merged with it, in either direction, by a merge in force.
2. **Its names** are the names of those entities, and any other name the person gives, such as a first name used alone.
3. **What is purged** is found by repeating two rules until nothing is added:
   - every fact, live or not, whose subject or object is the entity is purged, with the copies of it, its sources, the sources that explained a change to it, and the sources of proposals to change it;
   - of the other facts taken from a purged source, those whose statement or value holds one of the names are purged too.
4. **A fact about someone else is kept**, when it does not hold a name, although the text it came from is gone. It is then an **orphaned fact**.
5. **What is only listed:** every other entity, fact, source and proposal that holds one of the names, for the person to judge. A name is matched as whole words, whatever its case and spacing, and here also without its part in brackets, which only tells two people of one name apart.
6. **The database holds the rule.** An entity row changes only by being purged once, and only when no unpurged fact names it. Its type, its identifier and its time of creation stay. A purged entity is found by no name, is never merged, and takes no new fact.
7. **The command shows first.** Without `--confirm` it prints what it would purge, what it would keep from the same texts, and what holds a name and stays, with its text, and changes nothing. With `--confirm` it prints the identifiers of what still holds a name, because the entity can no longer be asked about, and says what it could not reach.
8. **The old name is cleared from the files** as [ADR 0047](0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md) describes, which on Postgres now covers the `entity` table.

## Why

- **Where people are stored by name, a purge that keeps the name is not an erasure.** The other domains name people by number, but nothing makes a model obey that.
- **Working from the entity finds what working from a source misses.** One person is in many notes.
- **A name in a statement is as much a name as the one in the entity's row.** Rule 3 is why the statement of a promise that says "to Anna Reyes" goes with her, although the promise is a fact about someone else.
- **A name can be common.** Purging every text in memory that holds the word "Anna" would purge other people, so what is found by its words alone is listed and not purged.

The [spike](../../../spikes/purge-entity/README.md) showed that both databases can purge the name and hold the rule.

## Alternatives rejected

- **Naming every person by number.** The domain would then need a second place that says who number 7 is, with the same problem.
- **Purging only the name, and keeping the facts about "[purged]".** What a person promised, to whom and when, is often enough to know who it was.
- **Keeping the text of a note that also names other people.** The note holds the name.
- **A list of names that may not be recorded again.** It would keep the name.
- **A tool for agents, or a route of the API.** An irreversible operation stays with a person, as in ADR 0047.

## Consequences

- One new column, `purged_at`, on `entity`, and one replaced trigger, in migration `0021` of both stores.
- **A pending proposal from a purged text can only be rejected**, also one about somebody else, as with any purged source.
- **Written about again, the person is a new entity**, with nothing that links them to the old one.
- **Whoever reads the kept facts can no longer read their text.** The owner accepted this in round 2.
- What a purge does not reach stays as in ADR 0012 and ADR 0047, except entity names. No claim is made that this satisfies any law (Q-64).
