# An explanation never widens who reads a fact

Status: accepted, by the owner on 2026-12-30, after review. The author wrote it while building EPIC-20. Found by the code review of [EPIC-20](../../roadmap/epics/EPIC-20.md). It refines [ADR 0031](0031-access-labels-sit-on-sources-and-facts-inherit-them.md) and [ADR 0034](0034-what-a-caller-sees-of-a-fact-it-may-read.md).

When a fact ends, or its valid time is revised, a copy takes its place. The copy kept the fact's sources and always gained the source that explained the change. A fact is visible through any one of its sources (ADR 0031), so an explanation with no access label made the copy of a labelled fact visible to every caller of the namespace.

**The explaining source joins the copy only when that lets nobody new read it**: when the fact already has an open source, or one with the same access label. Otherwise the copy keeps the fact's own sources alone. The audit entry of the change names the explaining source either way, and shows it to those who may read it.

**A comment given as feedback on a labelled fact carries one of the labels the caller read the fact through**, so that it is as hidden as the fact.

## Why

- **An explanation says why a fact changed, not that it was true.** ADR 0031 lets a second source open a fact because a second record said the same thing. An explanation is no such record.
- **Shown before the fix.** Over the API, a caller without the label got 404 for a labelled fact. After another caller's feedback `outdated`, it read the ended copy's statement through fact history and through `recall` with a past date. A later open text that supersedes a labelled fact under `automatic`, and `invalidate_fact`, end a fact through the same operation.

## Alternatives rejected

- **Give the explaining source the fact's label.** It would hide an open record from callers who may read it, and a source has one label while a fact may have sources with several.
- **Never attach the explaining source.** It would change what every memory without labels returns, for no gain there.
- **Filter in the route.** Another path would bypass it (ADR 0029).

## Consequences

- A copy made before this decision keeps the sources it has. Only invented data has been stored with access labels, so nothing is migrated.
- A restatement still opens a fact to the readers of the new source, as ADR 0034 says: it is a second record of the same thing.
