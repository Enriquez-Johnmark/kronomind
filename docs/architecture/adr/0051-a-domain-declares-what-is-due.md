# A domain declares what is due, and the server's time zone decides when

Status: accepted, by the owner on 2026-12-30, after review. The author wrote it while building EPIC-21. The owner had agreed, in rounds 1 to 3, on a read-only tool that lists what is due, on a report of what is late, on one time zone setting, and that only this domain has the tool. Built as FL-157 and FL-159 in [EPIC-21](../../roadmap/epics/EPIC-21.md).

1. **A domain may declare a due list**: the entity type that can be due, the predicate that holds its date, the predicate that holds its state, and the states in which it is finished. Everything generic reads this declaration, so `core` and `graph-rag` still know no domain (REQ-31).
2. **The use case `listDue`** answers from current facts: each unfinished entity of that type due up to a day, and apart from them those with no date. An entity with no state is unfinished. It makes no LLM call and changes nothing.
3. **The MCP server offers the tool `list_due` only when its domain declares a due list.** The six other tools are the same in every domain.
4. **Maintenance reports** each entity that is late as a flagged item. It changes nothing.
5. **`KRONOMIND_TIME_ZONE`** is the name of a time zone, such as `Europe/Berlin`; without it, UTC. It decides which day it is:
   - for `listDue` and the report: something is late from the day after its date;
   - for `remember`: the model is told the local day and its name with the reference time, so that "tomorrow" and "by Friday" are counted from the writer's day.

## Why

- **`recall` cannot answer "what is due".** It ranks by likeness to a question and returns the best few, so it can leave out a late promise with nothing to show that it did.
- **At 23:30 in New York it is already tomorrow in UTC.** Counted from the UTC day, "by tomorrow" is a day too late.
- **A tool nobody can use costs every session.** A host sends each tool's name to the model.

## Alternatives rejected

- **A filter on dates in `recall`.** It would mix two questions, and `recall` limits its answer.
- **A tool in every domain that answers "this domain has none".**
- **A time zone on each fact or each call.** One person uses the server. A traveller changes the setting.
- **The time zone of the computer.** It would change what a memory means when a laptop travels, with no trace.

## Consequences

- **The setting does not change what a calendar date means in `as_of` or `valid_from`**: still 00:00 UTC of that day. A fact that became true "today" can therefore start some hours early or late by the writer's clock.
  - The due list and the late report read what holds from the start of the owner's day, so what is done today counts at once. `recall` does not: east of UTC, it answers with the old state until 00:00 UTC.
  - A second change on one day, such as a day that moves twice, takes the moment of the note as the moment of change (`remember`, in every domain). East of UTC, in the hours before 00:00 UTC, it is returned as skipped instead.
- **The extraction input changes when a time zone is set or the domain declares a due list.** The recordings of the other domains use neither, so they stay as they are.
- **It lists every unfinished commitment the notes state**, one that Ben made to Carol too. The owner asked for their own and those made to them; the facts of each say whose it is, and leaving some out would hide one whose maker was misread.
- The HTTP API has no such route yet.
