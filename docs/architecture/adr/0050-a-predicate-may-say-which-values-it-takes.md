# A predicate may say which values it takes

Status: accepted, by the owner on 2026-12-30, after review. The author wrote it while building EPIC-21. The owner had agreed that a due date is a checked calendar date (round 1) and which states a promise and a deal have (round 2). Built as FL-156 in [EPIC-21](../../roadmap/epics/EPIC-21.md).

A predicate definition gains an optional **value rule**. It is one of two:

- `calendar_date`: the object is a value written `YYYY-MM-DD`, naming a day that exists;
- `one_of`: the object is a value from a fixed list.

A fact whose predicate has a value rule and whose object breaks it, or is an entity, or carries a unit, is refused:

1. **Given by a caller**, through `record_fact`, a replacement, the API or an operation in `core`, the answer is `invalid_input`, and the message says what is accepted.
2. **Read from a text** by `remember`, that one fact is skipped with the reason `value_not_accepted`, and the rest of the text is recorded.
3. **The model is told**: the rule is part of the line that describes the predicate in the extraction instructions.

A predicate with no rule behaves as before.

## Why

- **A list of what is due compares dates as text.** `2027-01-08` sorts by time; "8 January" and "next Friday" do not. One wrong value would hide a promise or keep it late for ever.
- **"done" and "completed" are two values to a program.** A promise marked with a word the due list does not know would stay late.
- **The check belongs in `core`**, where every write passes, so no route can forget it.

## Alternatives rejected

- **A date column on `fact`.** A migration and a second kind of value, when text of a fixed form already sorts by time ([ADR 0007](0007-timestamps-as-fixed-width-utc-text.md) uses the same).
- **The due date as the end of the fact's valid time.** A promise does not stop being owed on the day it is due.
- **A general language for value types.** Two rules have a use today.

## Consequences

- No schema change, and no stored fact is checked again. A domain that adds a rule to a predicate already in use must look at its old values itself.
- A date has no time of day. "By five o'clock on Friday" is stored as Friday.
