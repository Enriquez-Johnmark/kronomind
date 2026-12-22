# A patient document's version is one source, remembered over the API

Status: accepted, by the owner on 2026-12-22, in advance: the owner accepted the author's recommendations in `grilling` rounds 1 to 3 of EPIC-19 before this record was written ("yes to all"). Point 3 was changed by the author after the round, on reading `remember`, and is marked for the owner's review.

1. **The documents are a patient's, in the healthcare domain.** Referral letters, discharge summaries and scanned pages become a second way into the healthcare domain, beside the FHIR import. No new domain is added; the domain's extraction instructions gain guidance for letters. *Amended by [ADR 0045](0045-a-dose-is-a-fact-about-one-patients-use-of-one-medication.md):* the round said no entity type or predicate is added, but a changed dose needs a single-valued fact of its own. A clinic's own protocols are left to a later domain.
2. **One version of a document is one source.** The source's locator names the document, its version the version, and its content the text; its content hash is computed as for any source. Its kind says how the text was obtained: `document` for a text layer, `scanned_document` for text read by OCR. A purge of that source reaches every fact taken from it, by the purge that exists ([ADR 0012](0012-purge-is-the-one-exception.md)). No `derived_from` column and no page span is added: the text is the only source, so nothing else points at it.
3. **A version is remembered whole, in one call of `remember`, of at most 20,000 characters.** *Changed by the author:* the round proposed splitting a longer document into parts committed together. `remember` already commits each supersession on its own ([ADR 0022](0022-remember-commits-each-correction-on-its-own.md)), so one change set per document would mean rewriting it. A letter is far shorter than the limit, which the MCP tool already applies; a longer document is refused with `invalid_input`, and splitting is Q-97.
4. **Over the HTTP API, by a caller.** `POST /n/:namespace/documents` takes the text, the locator, the version, the kind and an optional access label, and calls `remember` with the request's caller and the conflict judge. So every fact it records names its caller ([ADR 0038](0038-a-change-names-the-caller-it-was-made-for.md)), its namespace is the token's ([ADR 0033](0033-a-token-is-looked-up-within-its-namespace.md)), and under `human_approval` a changed value waits as a proposal for an approver ([ADR 0042](0042-an-approver-who-did-not-propose-decides-over-the-api.md)). The API gains an LLM client for it, from the key the MCP server reads; with no key the route answers `llm_failed`. *Taken in advance.*
5. **New facts from a document are recorded at once, as from any text.** Only a change to a stored fact waits under `human_approval`. Whether every fact read from a patient document should wait for a person is Q-95: OCR misread words in the spike ([`spikes/documents`](../../../spikes/documents/README.md)).
6. **A document's dates come from its text.** The extractor already takes `valid_from` only from a date the text gives, never from the moment of recording; the instruction adds that a letter's own date is not when what it reports began. No value type for dates and no qualifier on the conflict key are added ([ADR 0010](0010-conflicts-are-keyed-by-subject-and-predicate.md)).
7. **A newer version while a proposal waits needs no new rule.** Each version's change is its own proposal on the same stored fact; approving one makes the other's approval fail with `already_invalidated`, and a person rejects it.

## Why

- Most of what is known about a patient arrives as letters and scans, not FHIR resources; the healthcare domain is where the owner's goal is.
- One source per version makes "what did this letter say" an as-of question and a purge of a letter one purge, with what exists.
- The worker that reads files then needs no rule about facts, and cannot write but as a caller.

## Alternatives rejected

- **A new document domain, or the enterprise knowledge domain of EPIC-12.** It serves no healthcare question now.
- **Splitting a long document into parts committed together.** It needs `remember` rewritten into one commit, for documents no scenario has.
- **One source per page.** A purge of a letter would be several purges, and a fact spanning two pages would have no one source.
- **A `derived_from` link from the text to the file.** The file is not a source here; the link waits for a second source to point at ([OPEN-QUESTIONS](../../research/OPEN-QUESTIONS.md), section C).
- **Every fact from a document as a proposal.** A proposal changes a stored fact today; a proposed new fact is a new kind, decided in Q-95 before it is built.

## Consequences

- The Anthropic client moves out of `apps/mcp-server` into a package both apps import.
- The API needs `ANTHROPIC_API_KEY` for this route alone; every other route works without it.
- Tests and scenarios of this route use a scripted LLM, its answers written by hand and labelled so: no key was available to record real ones. Whether a real model reads clinical letters well is Q-96.
