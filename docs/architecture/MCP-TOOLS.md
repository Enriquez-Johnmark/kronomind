# MCP tool surface

The tools the phase 1 MCP server exposes to Claude Code and Codex. This is a design; nothing is implemented.

Terms in bold are defined in [`GLOSSARY.md`](../../GLOSSARY.md). What is known about the MCP SDK and the two hosts is in the [MCP research](../research/technical/mcp.md).

## Shape of the server

- **Transport:** stdio, started by the host as a local process. Only protocol messages go to standard output; all logging goes to standard error.
- **Scope:** tools only. No resources and no prompts in phase 1.
- **State:** none between calls. Every call carries what it needs, including its dates.
- **Namespace:** set when the server starts, from configuration. Tools do not take a namespace, so an agent cannot read or write the wrong one by mistake.
- **Instructions:** the server sets a short `instructions` string, because Claude Code loads only tool names and server instructions at session start and fetches full tool definitions later. The text says what the memory holds and when to use it, with the important words first, and stays well under the 4,096 characters Claude Code keeps.

Configuration, read from environment variables by the composition root:

| Variable | Meaning | Default |
|---|---|---|
| `KRONOMIND_DB` | Path of the SQLite file | `~/.kronomind/kronomind.db` |
| `KRONOMIND_NAMESPACE` | The namespace every tool call uses | None. Required |
| `ANTHROPIC_API_KEY` | Key for extraction. Needed only by `remember` | none |
| `KRONOMIND_ARCHIVE_AFTER_DAYS` | How many days a fact must go unrecalled before the maintenance command archives it (FL-073). A placeholder until Q-57 is answered. The tools do not read it | `180` |
| `KRONOMIND_REPO` | The git repository that the maintenance command verifies facts against (FL-050). The tools do not read it | The working directory |
| `KRONOMIND_TIME_ZONE` | The name of the time zone the owner's days are counted in, such as `Europe/Berlin` (FL-157, [ADR 0051](adr/0051-a-domain-declares-what-is-due.md)). `remember` tells the model the owner's day, so that "tomorrow" written late in the evening is the right day. An unknown name stops the server. It does not change what a calendar date means in `as_of` or `valid_from`: still 00:00 UTC of that day | none, and days are counted in UTC |
| `KRONOMIND_DOMAIN` | The domain the tools and commands run under: `software_development`, `healthcare` for the proof on invented data only (FL-091, [ADR 0026](adr/0026-healthcare-proof-before-phase-4.md)), `customer_support`, also shown on invented data only (FL-150), or `personal_business`, one person's people, companies, commitments and deals, on invented data only and not ready for real notes (FL-158). Any other name stops the server with the list of known ones. The `import fhir <file>` command runs only under `healthcare` (FL-092) | `software_development` |

`KRONOMIND_NAMESPACE` has no default. The server refuses to start without it and says why: the default database is one file per user, so a shared default namespace would mix the memory of every repository that user works in.

How each host passes its working directory to a server, and so whether the namespace could be derived from the repository, is not verified. It stays explicit until it is ([open questions](../research/OPEN-QUESTIONS.md)).

Each host session starts its own server process, so several processes can have the same database file open. The settings that make this safe are under "Connection settings" in [`SCHEMA.md`](SCHEMA.md).

## Subscriptions and API keys

Two different things can need a key, and they are easy to confuse.

- **The coding agent.** Claude Code and Codex each run on either a subscription or an API key. That is between the user and the agent's provider. Kronomind is a local MCP server that the agent starts, so how the agent is paid for should make no difference to registering or calling it. This has not been run in each set-up yet; the registration guide records the result for each one ([open questions](../research/OPEN-QUESTIONS.md), Q-79).
- **Kronomind's own LLM call.** Only `remember` makes one, to extract facts from free text. It needs `ANTHROPIC_API_KEY`. A subscription cannot be used for it: Anthropic's terms do not let a third-party program route its own requests through a user's Claude plan ([open questions](../research/OPEN-QUESTIONS.md), Q-80, closed on 2026-11-16).

So a user with a subscription and no API key can use everything except `remember`. The agent is already a language model: it reads the conversation, works out the facts, and records each one with `record_fact`, which makes no LLM call. The server's instructions tell the agent to do this, and `remember` answers `llm_failed` with the same advice when no key is set.

| Tool | Needs a key of Kronomind's own |
|---|---|
| `recall`, `record_fact`, `invalidate_fact`, `get_fact_history`, `give_feedback`, `list_due` | No |
| `remember` | Yes, `ANTHROPIC_API_KEY` |

Extraction through another provider's key, such as OpenAI's, is not planned for phase 1. The LLM sits behind an interface, so a second provider can be added when someone needs it.

## Tools

Six tools, in this order: the five of phase 1 and `give_feedback`, added in phase 2 as [ADR 0016](adr/0016-mcp-stdio-server-with-five-tools.md) provides. A server whose domain declares a due list offers a seventh, `list_due` ([ADR 0051](adr/0051-a-domain-declares-what-is-due.md)); of the domains, only `personal_business` does. Every input field has a description in its schema. Every tool declares an output schema and returns the same JSON both as `structuredContent` and as text.

| Tool | Does | Calls an LLM | Read-only |
|---|---|---|---|
| `recall` | Finds the facts that answer a question | No | Yes |
| `remember` | Extracts facts from text and records them | Yes | No |
| `record_fact` | Records one fact that is already structured | No | No |
| `invalidate_fact` | Says a fact is wrong or no longer true | No | No |
| `get_fact_history` | Shows how a fact changed and why | No | Yes |
| `give_feedback` | Records that a fact was found right, wrong or out of date | No | No |
| `list_due`, only where the domain has a due list | Lists what is unfinished and due, and what is late | No | Yes |

`recall` is first because it is the tool an agent should reach for most.

### Dates

Wherever a tool takes a date it accepts either a full UTC timestamp, `2026-03-15T09:30:00.000Z`, or a calendar date, `2026-03-15`, which means 00:00 UTC of that day. Anything else is `invalid_input`. Tools return full timestamps.

A fact that began later on that day is not yet valid at that instant, and the day is the UTC day, not the developer's local day.

### `recall`

Use case: `recall`.

| Input | Type | Required | Meaning |
|---|---|---|---|
| `question` | string, 1 to 2,000 characters | Yes | What to look for, in natural language |
| `as_of` | date | No | Return what was true in the world on this date. Default: the `known_at` date if one is given, otherwise now |
| `known_at` | date | No | Return what Kronomind believed on this date. Default: now |
| `limit` | integer, 1 to 50 | No | Most facts to return. Default: 10 |
| `include_archived` | boolean | No | Also return archived facts for a question about now. A question with `as_of` or `known_at` always includes them. Default: false (FL-073) |

Output: `{ facts: RecalledFact[] }`, best match first. An **archived fact** is left out of a question about now unless `include_archived` is true. Recalling it does not unarchive it.

| `as_of` | `known_at` | The question it answers |
|---|---|---|
| absent | absent | What is true now. Every fact returned is a **current fact** |
| given | absent | What was true on that date, as Kronomind believes today |
| absent | given | What Kronomind believed was true on that date. `as_of` takes the same date |
| given | given | What Kronomind believed on `known_at` about what was true on `as_of` |

A fact whose text gave no date has an unknown `valid_from`. It is therefore returned for any earlier `as_of` date, however early.

```ts
type RecalledFact = {
  fact_id: string;
  statement: string;
  subject: { type: string; name: string };
  predicate: string;
  object: { type: string; name: string } | { value: string };
  confidence: number;
  valid_from: string | null;
  valid_to: string | null;
  recorded_at: string;
  invalidated_at: string | null;
  superseded_by_fact_id: string | null;
  score: number;
  /** When the fact was archived, or null when it is not (FL-073). */
  archived_at: string | null;
  sources: { kind: string; locator: string | null; version: string | null; observed_at: string }[];
  /** FL-116, ADR 0036: every annotation of the fact, oldest first, with its text (the marker once purged). */
  annotations: { annotation_id: string; kind: string; text: string | null; recorded_at: string }[];
};
```

`recorded_at` is the fact's `created_at`. `invalidated_at` and `superseded_by_fact_id` are `null` unless a past `known_at` was given: a fact that Kronomind believed then may have been withdrawn since, and these two fields say so.

An empty list is a normal result, not an error.

### `remember`

Use case: `remember`.

| Input | Type | Required | Meaning |
|---|---|---|---|
| `text` | string, 1 to 20,000 characters | Yes | What to remember, in natural language |
| `source` | object | No | Where it came from. Default: a note from the agent |
| `source.kind` | string | No | For example `agent_note`, `conversation`, `file`. Default: `agent_note` |
| `source.locator` | string | No | A path or URL |
| `source.version` | string | No | For a file in git, the commit. Left out for a `file` source, the server records the repository's `HEAD` and the path from the repository root, so maintenance can check the fact (ADR 0023) |

Output: `{ facts: RecordedFact[], skipped: SkippedFact[] }`. A text with nothing worth remembering returns two empty lists. When the namespace has the form `repo:<name>`, the extraction reads "we", "our", "us" and "this repository" in a text that names no other repository as the repository `<name>` (FL-078); with any other namespace, a text must name its repository for a fact about it to be extracted.

```ts
type RecordedFact = {
  fact_id: string;
  statement: string;
  valid_from: string | null;
  valid_to: string | null;
  outcome: 'recorded' | 'restated';
  /** Phase 2. The stored fact this one took the place of, and how, or null. */
  supersedes: { fact_id: string; kind: 'succession' | 'correction' } | null;
  /** FL-116, ADR 0036: the annotations of a restated fact, as every fact gives them. */
  annotations: { annotation_id: string; kind: string; text: string | null; recorded_at: string }[];
};

type SkippedFact = {
  statement: string;
  reason: 'conflicts_with_stored_fact' | 'conflicts_within_text' | 'proposal_stored' | 'value_not_accepted';
  conflicting_fact_ids: string[];
  /** Phase 2 (FL-070). The proposal stored in its place under human_approval, or null. */
  proposal_id: string | null;
};
```

In phase 1 `remember` does not judge conflicts. It applies two deterministic rules to each extracted fact.

- **Restatement.** A fact with the same subject, predicate and object as a live fact is not recorded again. The new source is attached to the existing fact, which is returned with `outcome: "restated"`.
- **Value rule.** Where a domain says which values a predicate takes, a fact with any other object is returned in `skipped` with `reason: "value_not_accepted"`, and the rest of the text is recorded ([ADR 0050](adr/0050-a-predicate-may-say-which-values-it-takes.md)). `record_fact` and `invalidate_fact` answer `invalid_input` instead, and say what is accepted. Of the domains, only `personal_business` has such rules.
- **Single-value rule.** For a single-valued predicate, a fact whose valid period overlaps that of a live fact with a different object is not recorded. It is returned in `skipped` with `reason: "conflicts_with_stored_fact"` and the identifiers of the facts in the way. Two facts from the same text that would overlap each other are both skipped, with `reason: "conflicts_within_text"` and an empty `conflicting_fact_ids`, because neither has an identifier.

The agent then decides, and calls `invalidate_fact` with a replacement if the stored fact should give way. Phase 2 replaces the second rule with conflict detection and the correction policy of the stored fact's predicate.

From phase 2 (FL-042), under the correction policy `automatic`, a fact that conflicts with a stored fact goes to the conflict judge. On `succession` the stored fact is ended at the moment of change and the new fact is recorded as its successor; on `correction` the stored fact is invalidated and the new fact replaces it. The new fact is returned with `supersedes` naming the stored fact and which of the two it was. Every other outcome leaves the fact in `skipped`, as above. The facts that need no correction are recorded with one source, as in phase 1, and each succession or correction is its own commit with its own source holding the same text ([ADR 0022](adr/0022-remember-commits-each-correction-on-its-own.md)). If one of those commits finds memory changed by another process, its fact is returned in `skipped` and the rest of the call stands. Under the policy `human_approval` (FL-070) the stored fact is not changed: a proposal is stored for a person to approve with the proposals command, and the new fact is returned in `skipped` with `reason: "proposal_stored"` and its `proposal_id`. No tool approves a proposal: an agent must not approve its own.

### `record_fact`

Use case: `recordStructuredFacts`. For a caller that already knows the subject, predicate and object. It makes no LLM call and needs no API key.

| Input | Type | Required | Meaning |
|---|---|---|---|
| `subject` | `{ type, name }` | Yes | The entity the fact is about. Created if it does not exist |
| `predicate` | string | Yes | One of the domain's predicates |
| `object` | `{ type, name }` or `{ value }` | Yes | Another entity, or a literal value |
| `statement` | string | Yes | The fact as one sentence |
| `valid_from` | date | No | When it became true. Default: unknown |
| `valid_to` | date | No | When it stopped being true. Default: no known end |
| `confidence` | number, 0 to 1 | No | Default: 1 |
| `source` | object | No | As for `remember` |

Output: `{ fact: RecordedFact }`. The restatement rule of `remember` applies: a fact that is already live gains the source and is returned with `outcome: "restated"`. A fact that breaks the single-value rule is not skipped: the call fails with `conflict`.

An unknown entity type or predicate is `invalid_input`, and the message lists the allowed values.

### `invalidate_fact`

Use case: `changeFact`, which calls the core operation `invalidateFact` or `endFact` and makes one commit either way. One tool, because an agent thinks "this fact is no longer right" before it thinks about which time axis is involved. The `because` field carries that distinction.

| Input | Type | Required | Meaning |
|---|---|---|---|
| `fact_id` | string | Yes | The fact, as returned by `recall` |
| `because` | `"was_wrong"` or `"no_longer_true"` | Yes | Whether the fact was never true, or was true and has stopped being true |
| `reason` | string, 1 to 1,000 characters | Yes | Why, in the agent's words. Stored as the content of a source of kind `agent_note`, not in the audit log |
| `ended_at` | date | No | With `no_longer_true`: when it stopped being true. Default: now |
| `replacement` | the inputs of `record_fact`, without `source` | No | The fact that takes its place |

| `because` | `replacement` | Result |
|---|---|---|
| `was_wrong` | given | **Correction**. The replacement takes the valid period of the fact it corrects unless it gives its own |
| `was_wrong` | absent | **Retraction** |
| `no_longer_true` | given | **Succession**. The replacement's `valid_from` defaults to `ended_at` |
| `no_longer_true` | absent | **Revision** that ends the fact |

The source that holds `reason` is the source of the replacement and of the ended copy (of the copy only where that lets no other caller read it, [ADR 0048](adr/0048-an-explanation-never-widens-who-reads-a-fact.md)), and the audit entries point to it with the reason code `reported_wrong` or `reported_ended`. The audit log itself holds no free text, so a later **purge** can remove the sentence.

Output: `{ invalidated_fact_id, replacement_fact_id, proposal_id }`, where `replacement_fact_id` is the new fact or `null`. Where the correction policy of the fact's predicate is `human_approval`, no fact changes: the report is stored as a proposal for a person to decide with the `proposals` command, `proposal_id` names it, and the other two are `null`. A report with no replacement is stored as a proposed retraction, or a proposed end with nothing after it (FL-090, FL-095). Elsewhere `proposal_id` is `null`.

A fact's identifier changes when the fact is revised. A caller that holds the old identifier gets `already_invalidated`, with the identifier of the superseding fact.

Nothing is deleted by this tool. Its annotations therefore say it is not destructive, and its description says the fact stays on record.

### `get_fact_history`

Use case: `getFactHistory`.

| Input | Type | Required | Meaning |
|---|---|---|---|
| `fact_id` | string | Yes | Any fact, current or not |

Output: `{ entries: HistoryEntry[] }`, ordered by valid time and then by recorded time. The entries are the facts linked to the given fact by supersession, followed in both directions. For a single-valued predicate they also include every other fact for the same subject and predicate, which is the whole timeline of that value.

Each entry is a `RecalledFact` without `score`, plus `changes`, a list of `{ operation, action, trigger, caller_id, reason_code, explanation, occurred_at }`, where `caller_id` is the identifier of the caller the change was made for, or `null` for a change made over MCP, by a command or by maintenance ([ADR 0038](adr/0038-a-change-names-the-caller-it-was-made-for.md)), and `explanation` is the content of the source that explains the change, or `null` if there is none or it was purged, taken from the audit log. The explanation of a change is the content of the source that `source_id` names. Since FL-140 the changes of a fact also hold the audit entries of every proposal over it, pending or decided (`proposal.recorded`, `proposal.approved`, `proposal.rejected`), so the history names who proposed a change and who decided it ([ADR 0042](adr/0042-an-approver-who-did-not-propose-decides-over-the-api.md), 9).

### `give_feedback`

Use case: `giveFeedback`. Phase 2 (FL-059).

| Input | Type | Required | Meaning |
|---|---|---|---|
| `fact_id` | string | Yes | The fact, as returned by `recall` |
| `signal` | `"right"`, `"wrong"` or `"outdated"` | Yes | What the reporter found |
| `comment` | string, 1 to 1,000 characters | No | What was said. Stored as the content of a source of kind `agent_note`, not in the audit log |

Output: `{ feedback_id, follow_up }`, where `follow_up` is one of `confidence_raised`, `confidence_lowered`, `retracted`, `ended`, `none`, and says what Kronomind did about the feedback. Since FL-060 the server acts on it by the fixed table of `actOnFeedback` in [`INTERFACES.md`](INTERFACES.md), "Feedback responder": under the correction policy `automatic`, `wrong` retracts the fact and `outdated` ends it now; `right`, and under `human_approval` `wrong` and `outdated`, move its confidence by a fixed step. A fact that is no longer live is left as it is, with `none`.

The handler calls `giveFeedback` with the configured namespace and the trigger `agent`. The feedback row changes no fact; what follows from it is a second commit, with the trigger `feedback`. Feedback is accepted for a fact that is no longer live, because a fact recalled with a past `known_at` can be one. Nothing is deleted: a retraction or an end keeps the fact on record, so the annotations say the tool is not destructive. Its description tells the agent to use `invalidate_fact` instead when it knows what replaced the fact or when it stopped being true.

### `list_due`

Use case: `listDue`. Phase 6 (FL-159). Offered only by a server whose domain declares a due list.

| Input | Type | Required | Meaning |
|---|---|---|---|
| `until` | calendar date | No | The last day to include. Left out: today, so what is due today and what is late |

Output: `{ today, until, due, undated }`. `today` is the day in `KRONOMIND_TIME_ZONE`, or in UTC. `due` is a list of `{ name, due_on, is_late, facts }`, soonest first, and `undated` a list of `{ name, facts }` for what is unfinished with no day; each fact is a `RecalledFact` without `score`. Every unfinished thing is returned, however many there are, where `recall` ranks and leaves some out. Under `personal_business` it lists commitments: the writer's, those made to the writer, and any the notes say others made to each other; the facts say whose each is.

A thing is late from the day after its day. One that is done or cancelled is in neither list, and one whose state nobody gave is unfinished. A full timestamp is refused with `invalid_input`: something is due on a day.

## Secrets

`remember`, `record_fact`, `invalidate_fact` and `give_feedback` refuse input that contains a recognisable secret, such as an API key or a private key block. The check is a fixed list of patterns and runs before anything is stored or sent to the LLM. The result is `invalid_input`, and the message names the kind of secret found without repeating it. A pattern list cannot catch every secret; content that slips through is removed with a purge, which is phase 2. See [ADR 0019](adr/0019-writes-containing-a-secret-are-refused.md).

## Errors

A failure the agent can act on is returned as a normal tool result with `isError: true` and a text message. The message starts with the error code from the shared list in [`INTERFACES.md`](INTERFACES.md), then says what went wrong and what to try.

| Code | When | Tools |
|---|---|---|
| `invalid_input` | A field fails its schema, a date is malformed, a value breaks its predicate's value rule, or an entity type or predicate is not in the domain | All |
| `not_found` | `fact_id` does not exist in the namespace | `invalidate_fact`, `get_fact_history`, `give_feedback` |
| `already_invalidated` | The fact is no longer live. The message gives the identifier of the fact that superseded it, if there is one | `invalidate_fact` |
| `already_exists` | An entity with that name and type, or a row with that identifier, was created by another process between the lookup and the commit. Calling the tool again succeeds | `remember`, `record_fact`, `invalidate_fact` |
| `conflict` | The single-value rule: a live fact for the same subject and single-valued predicate overlaps the new fact in valid time. The message gives the identifiers of the overlapping facts. `remember` reports a conflict it finds before writing in `skipped`, not as an error | `remember`, `record_fact`, `invalidate_fact` |
| `embedding_model_mismatch` | The database was built with a different embedding model | All |
| `storage_failed` | The database could not complete the operation | All |
| `llm_failed` | The extraction call failed or returned output that did not match the schema, or no API key is configured. The message suggests `record_fact` | `remember` |
| `embedding_failed` | The embedder could not produce vectors | `recall`, `remember`, `record_fact`, `invalidate_fact` |

These are the nine codes of the shared list, and each has one meaning. `conflict` means only the single-value rule; a duplicate entity or identifier is `already_exists`.

Input that fails the tool's own schema is rejected by the SDK before the handler runs, with its own message. Protocol errors are left to the SDK.

## Annotations

| Tool | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
|---|---|---|---|---|
| `recall` | true | | | false |
| `remember` | false | false | false | true |
| `record_fact` | false | false | false | false |
| `invalidate_fact` | false | false | false | false |
| `get_fact_history` | true | | | false |
| `give_feedback` | false | false | false | false |
| `list_due` | true | | | false |

`remember` is open-world because it sends the text to the LLM provider.

## What a handler does

Each handler does three things and nothing else: converts the tool input to the use case's input, calls the use case, and converts the `Result` to a tool result. It contains no rules about facts. The `recall` handler does one thing more, after its result is produced: it records the usage of the returned facts with the store's `recordFactUsage`, without waiting for it, and logs and drops a failure, because usage is bookkeeping, not memory (FL-055). The HTTP API in phase 4 will call the same use cases.

## Not in phase 1

- **Conflict detection and automatic resolution inside `remember`.** Phase 2.
- **Hooks that call recall at session start.** Useful, because an agent may never call the tools on its own, but optional and later. The server must be useful with no hook installed.
- **Resources, prompts, and an HTTP transport.**
- **A tool to list or merge entities.** Phase 3.
