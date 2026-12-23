# EPIC-19: Patient documents

| | |
|---|---|
| Status | Completed |
| Phases | 5 |
| Packages | `packages/llm` (new), `packages/adapters`, `apps/api`, `apps/mcp-server`, `workers/documents` (new, Python) |
| Requirements | REQ-33 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

Split from [EPIC-11](EPIC-11.md) on 2026-12-22. Planned with the owner in `grilling` rounds 1 to 3 of EPIC-19, on 2026-12-22: the owner accepted every recommendation in advance ("yes to all"), and the author changed one after reading the code ([ADR 0043](../../architecture/adr/0043-a-document-version-is-one-source-remembered-over-the-api.md), 3). The design is ADR 0043 and [ADR 0044](../../architecture/adr/0044-a-python-worker-reads-documents-and-posts-their-text.md); the libraries were checked in [`spikes/documents`](../../../spikes/documents/README.md).

## Outcome

A patient's letters and scanned pages become memory in the healthcare domain, as FHIR records already do. Each **document version** is a **source**: what a letter said on a date is an as-of question, and a later version that changes a value is a **proposal** an **approver** decides through the API. A small Python worker reads a PDF file or a scan and posts its text, as a **caller**, so it can write only through the API.

## Scope

- The Anthropic LLM client in a package that both apps import (FL-141).
- `POST /n/:namespace/documents`, which remembers one document version with the caller of the request and the conflict judge (FL-142).
- An invented discharge letter amended through the API, on SQLite and Postgres, with the healthcare domain's instructions for letters (FL-143).
- The Python worker, which reads a text layer with pypdf and a scan with tesserocr, and posts the text (FL-144).
- The worker's check in CI, and a test of the worker against the API end to end (FL-145), and a review of the epic.

## Out of scope

- A new domain for documents, the clinic's own protocols, and the enterprise knowledge domain: [EPIC-12](EPIC-12.md) and later.
- Documents longer than 20,000 characters (Q-97).
- Facts read from a document waiting for a person before they count (Q-95).
- Measuring a real model on clinical letters, which needs an API key (Q-96).
- Page spans, a `derived_from` link, date value types and a qualifier on the conflict key (ADR 0043, 2 and 6).
- Transcription of audio: [EPIC-12](EPIC-12.md).
- A document management system: Kronomind points at the versions of documents and does not hold the files ([`PRODUCT.md`](../../product/PRODUCT.md), "What it is not").

## Boundaries and constraints

- **Only the adapter knows the domain** (REQ-31). No healthcare or document name appears in `core`, `graph-rag` or a store.
- **The worker is outside the write path** ([ADR 0009](../../architecture/adr/0009-one-commit-writes-everything.md)): it reads a file and calls the API; it never opens the database.
- **No schema change.** A document version is a source as sources are; its kind is `document` or `scanned_document`.
- **Python is confined to `workers/documents/`**, with its own pinned and hashed dependencies, and its own check in CI. `pnpm check` still covers the TypeScript workspace.
- **Invented data only.** Every letter, scan and patient is invented and marked so. Kronomind is not ready for patient data.

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-11](EPIC-11.md) | Approvers, and the routes that decide proposals |
| [EPIC-10](EPIC-10.md) | The HTTP API and Postgres |
| [EPIC-14](EPIC-14.md) | The healthcare domain |
| [EPIC-08](EPIC-08.md) | Proposals and the conflict judge |

## Success criteria

- Version 1 of an invented discharge letter is remembered through the API; version 2 changes a dose. Until an approver approves, a question for now returns the old dose; after approval, a question as of a date before the change returns the old dose with version 1 as its source, and one for now the new dose with version 2.
- After a rejection the old dose stays, and the rejection is in the fact's history.
- The worker reads an invented PDF file with a text layer, a scanned page and an image-only PDF, and the facts recorded from each have that document version as their source, with its content hash.
- A search of `core`, `graph-rag` and the stores finds no healthcare or document name outside test data.
- `pnpm check` passes with and without a Postgres database, and the worker's check passes on Linux and macOS arm64 in CI.

## Open decisions

| Decision | What is known |
|---|---|
| Whether every fact from a patient document waits for a person | Q-95: new facts are recorded at once today; OCR misread a word in the spike |
| How a document longer than 20,000 characters is remembered | Q-97 |

## Review

On 2026-12-22, after FL-145, the `code-review` skill reviewed everything since `2d81092` on two axes, standards and spec, each by an agent with a fresh context. The spec review found the route, its body schema, the no-key answer, the 409 on a second approval and the worker's four functional requirements as asked.

- **Fixed:**
  - the lint sections of `llm` and `embedder` did not forbid each other, which SYSTEM-BOUNDARIES says they must not import; an import each way now fails the lint (`d2b6532`);
  - a text PDF downloaded the OCR data it never uses, where ADR 0044, 2 says it is downloaded once, for OCR; the data is now fetched only when a page needs OCR, with a test that refuses the fetch for a text layer (`de8e772`);
  - the documents route and the MCP `remember` tool each wrote the 20,000-character limit and the shape of a skipped fact; `transport-json` now holds `toRememberOutput`, its schema and `REMEMBER_TEXT_LIMIT` for both (`99b8e69`, `d05b72d`);
  - for the two scans, the end-to-end test checked the stored hash against the stored text only; it now asks the worker's own reader for each fixture's text and compares the stored content and hash with it, and a text changed by one character fails all three (`84db389`);
  - several tests checked two or three behaviours, and the read-log test of `remember` passed silently if the read log could not be listed; each now checks one, and the worker's usage errors assert exit code 2 (`993e78d`, `de8e772`);
  - the worker's function names were nouns, and its `run` did five things; they are verbs, and `run` calls a parser and a usage check (`de8e772`);
  - pillow, a third runtime dependency, contradicted ADR 0044, 4, which now records it; ADR 0045 said the owner had accepted it, which the owner has not seen, and now says it is the author's, for the owner's review; Q-96 now names the risk that a model names one medication use two ways (`929e7b9`).
- **Not pursued, with the reason:**
  - the scenario of FL-143 reads memory with `listFacts` at a valid and a known time rather than asking `recall`, since testing.md asks a scenario to read memory that way; `recall` is tested on its own;
  - `judge` stays optional in `ApiDeps`: the route's tests leave it out, and then a conflict is skipped, as `remember` documents;
  - the glossary gains no entry for a medication use or a dose, since it holds no term of one domain, not even a measurement series;
  - FL-141 said the package imports core and the SDK only; it also imports `zod`, as a type, which SYSTEM-BOUNDARIES lists.
- **CI:** run 336 (`d152dbb`), with FL-143, passed every job on Linux and macOS arm64. Runs 333 to 335 passed every job that got a runner; their other macOS jobs were cancelled with no runner assigned and no step run. The spikes run 332 was cancelled the same way before it began, and was started again as run 340, which passed on macOS arm64. Run 339 (`929e7b9`), after the review, passed both `worker` jobs.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-141 | The Anthropic LLM client in a package both apps import | 5 | None | Completed |
| FL-142 | A route that remembers a document version | 5 | FL-141 | Completed |
| FL-143 | An invented discharge letter amended through the API | 5 | FL-142 | Completed |
| FL-144 | A Python worker that reads PDF files and scans | 5 | FL-142 | Completed |
| FL-145 | The worker's check in CI, and the worker against the API | 5 | FL-143, FL-144 | Completed |

### FL-141: The Anthropic LLM client in a package both apps import

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | None |
| Requirements | REQ-33 |
| Components | `packages/llm`, `apps/mcp-server`, `apps/api` |

**Objective.** The API can call the LLM the MCP server calls, without one app importing the other.

**Background.** ADR 0043, consequences. The client is in `apps/mcp-server/src/create-anthropic-llm-client.ts`; the API is its second use.

**Outcome.** `@kronomind/llm` exports the Anthropic client and its default models; the MCP server imports it from there, and behaves as before.

**Scope.**
- The client, its message sender and its default models, moved with their tests.
- `SYSTEM-BOUNDARIES.md` gains the package.

**Non-goals.**
- Any change to the client's behaviour.

**Functional requirements.**
1. Every test of the client passes in its new place.
2. No file outside `packages/llm` imports the Anthropic SDK, but for the apps' composition roots and recordings that already do.

**Technical requirements.**
- The package imports `@kronomind/core` and the Anthropic SDK only.

**Constraints.**
- One public entry, `src/index.ts` ([architecture rules](../../../.claude/rules/architecture.md)).

**Acceptance criteria.**
- [x] `pnpm check` passes, and the MCP server's tests are unchanged.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5. In `9738330` and `a46cac8`. The client and its test moved with `git mv` into `packages/llm/src/`, unchanged; `apps/mcp-server` imports it from `@kronomind/llm` and no longer depends on the SDK. Only `packages/llm` imports `@anthropic-ai/sdk` now: no composition root or recording does. A lint section for `packages/llm` allows `core` alone; an import of `hono` from it, and of `@kronomind/llm` from `graph-rag`, each failed the lint once and were removed. The clean install packs the new package with the others and the installed server passed. `pnpm check` without a database: `Tests  1739 passed | 57 skipped`, the same count as before the move.

### FL-142: A route that remembers a document version

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-141 |
| Requirements | REQ-33 |
| Components | `apps/api` |

**Objective.** A caller remembers the text of one document version, as one source, over the API.

**Background.** ADR 0043, 2 to 4.

**Outcome.** `POST /n/:namespace/documents` with `{ text, locator, version, kind, access_label? }` calls `remember` with the request's caller, the domain's conflict judge and the LLM client, and answers with the facts it recorded, the proposals it made and the facts it skipped.

**Scope.**
- The route and its body schema: `kind` is `document` or `scanned_document`; `text` is 1 to 20,000 characters; `locator` and `version` are required.
- The API's configuration reads the Anthropic key the MCP server reads; with none, the route answers `llm_failed`.
- The recording answers the caller with facts, so it is recorded as a read of kind `record_fact` (FL-114).

**Non-goals.**
- Splitting a longer text (Q-97).

**Functional requirements.**
1. The source recorded has the given locator, version and kind, the text as content, and its content hash.
2. Under `human_approval`, a changed value is answered as a proposal, not recorded.
3. A text over 20,000 characters, or another kind, is answered 400.
4. Every fact recorded names the caller in its history.

**Technical requirements.**
- Tests with a scripted LLM, its answers written by hand and labelled so.

**Constraints.**
- The route holds no rule about facts ([architecture rules](../../../.claude/rules/architecture.md)).

**Acceptance criteria.**
- [x] A test for each functional requirement.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `be3efbb`, `77b6c88` and `8d7d55d`. `remember-document.test.ts` has a test for each functional requirement on an invented care summary, with the extractor's and the judge's answers written by hand: the source holds the locator, version, kind, text and SHA-256 hash; a changed HbA1c under `human_approval` is answered in `skipped` as `proposal_stored` with its proposal; a text of 20,001 characters and the kind `agent_note` are 400; the history of each fact names the caller. With no key, the real client built without one answers 500 `llm_failed`. `ANTHROPIC_API_KEY` is read as the MCP server reads it, and `main.ts` passes `judgeConflicts` from `maintenance`, so `SYSTEM-BOUNDARIES.md` now lets the API import it. What differs from the work item as written: the read of kind `record_fact` is recorded in `remember` itself, for every caller, not in the route, since the route holds no rule; it is tested in `remember.test.ts`. The 20,000-character limit and that read were each broken by hand once and their tests failed. The first run of `pnpm check` failed because the repository's secret scan matched the test key `'test-key'` assigned to `ANTHROPIC_API_KEY`; it is now joined at run time, as in the MCP server's test. `pnpm check` with a database: `Tests  1996 passed (1996)`.

### FL-143: An invented discharge letter amended through the API

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-142 |
| Requirements | REQ-33 |
| Components | `packages/adapters`, `apps/api` |

**Objective.** Show the epic's outcome on invented data, on both stores.

**Background.** ADR 0043, 5 to 7; FL-139.

**Outcome.** A test of the API on the healthcare domain: version 1 of an invented discharge letter, then version 2 with a changed dose, decided by an approver.

**Scope.**
- The healthcare domain's extraction instructions gain guidance for letters: a letter's own date is not when what it reports began.
- The test, on SQLite and, with a database, on Postgres.

**Non-goals.**
- A real model's reading (Q-96).

**Functional requirements.**
1. Before approval, the dose for now is the old one; after, the old one as of a date before the change, with version 1 as its source, and the new one for now, with version 2.
2. A rejection leaves the old dose, with the rejection in its history.
3. With a proposal from version 2 still pending, version 3 makes a second; approving one makes the other's approval answer 409.

**Technical requirements.**
- Invented data, labelled so; a scripted LLM, its answers labelled as written by hand.

**Constraints.**
- Nothing in the test may read as a claim of compliance.

**Acceptance criteria.**
- [x] The test passes on both stores, locally and in CI.

**Validation.** `pnpm check`, with and without a database, and CI.

**Completion evidence.** The commits, the `pnpm check` output and the CI run.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `668efed`, `84d7e2a` and `d152dbb`. `amended-discharge-letter.test.ts` posts versions of an invented discharge letter as the document worker's caller and decides as an invented clinician, an approver, on SQLite and on Postgres. Before approval the dose for now is version 1's 500 mg, with one proposal pending; after approval the dose on 1 March is 500 mg and for now 1000 mg, with version 2 as its source; after a rejection the dose stays, and its history reads `fact.recorded`, `proposal.recorded` by the worker, `proposal.rejected` by the clinician; with versions 2 and 3 both proposed, the first approval answers 200 and the second 409 `already_invalidated`. Memory is read with `listFacts` at a valid and a known time, as testing.md asks of a scenario, not with a question to `recall`. What differs from the work item as written: (1) the plan had not foreseen that `takes` holds many values, so a changed dose would be a second live dose with no conflict and no proposal. ADR 0045, accepted by the author for the owner's review and by the owner on 2026-12-23, makes a dose a single-valued fact about one patient's use of one medication, and the domain gained `medication_use`, `dosed_as` and `medication_use_of`; with `dosed_as` multi-valued by hand, five tests fail. (2) After approval the ended dose cites version 1, which stated it, and version 2, which ended it: a succession ends a fact with the source that reported the change, so "with version 1 as its source" holds, but not alone. (3) The extraction instructions also name a measured value, which the domain already had. `pnpm check` with a database: `Tests  2005 passed (2005)`; without one: `Tests  1752 passed | 57 skipped`. CI run 336, on `d152dbb`, passed every job on Linux and macOS arm64.

### FL-144: A Python worker that reads PDF files and scans

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-142 |
| Requirements | REQ-33 |
| Components | `workers/documents` |

**Objective.** Turn a PDF file or a scan into text and post it to the API.

**Background.** ADR 0044; [`spikes/documents`](../../../spikes/documents/README.md).

**Outcome.** `uv run kronomind-documents <file> --namespace <ns> --locator <locator> --version <v>` reads the file and posts it, with the address and token from `KRONOMIND_API_URL` and `KRONOMIND_API_TOKEN`, and prints the answer.

**Scope.**
- Reading: pypdf for a text layer; tesserocr for a page with none and for an image file; `kind` set to `document` or `scanned_document` accordingly.
- Posting with `urllib`; a non-2xx answer exits with its code and message.
- Invented fixtures generated by a committed script: a text PDF, a PNG scan and an image-only PDF.
- Tests with `unittest`, against a fake HTTP server from the standard library; ruff for format and lint.

**Non-goals.**
- Retries, queues, watching a directory.

**Functional requirements.**
1. A text PDF is posted as `document` with its text exactly.
2. A scan and an image-only PDF are posted as `scanned_document`.
3. A missing token, address or file exits non-zero before any request.
4. The token is sent only as a bearer header, and never printed.

**Technical requirements.**
- Python 3.14, uv with a hashed lock, pypdf and tesserocr pinned, the English OCR data pinned by SHA-256.

**Constraints.**
- No database access, no rule about facts (ADR 0044).

**Acceptance criteria.**
- [x] The worker's tests and ruff pass locally.

**Validation.** `uv run python -m unittest` and `uv run ruff check` in `workers/documents`.

**Completion evidence.** The commits and the test output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with CPython 3.14.6 and uv 0.11.32. In `f9f6e8a`, and after the review in `de8e772`. `workers/documents` pins pypdf 7.4.2, tesserocr 2.13.0 and pillow 13.0.0, with ruff 0.17.6 for development, the newest release older than two weeks; `uv.lock` holds 55 SHA-256 hashes, and the build backend is `uv_build>=0.14.0,<0.15`, as uv's documentation gives it. `uv run --locked python -m unittest`: `Ran 15 tests … OK`; `ruff format --check` and `ruff check` pass. The tests post invented fixtures, written by `tests/fixtures.py`, to a fake API on a local port: the text PDF goes as `document` with its text exactly; the PNG scan and the image-only PDF go as `scanned_document`; a missing token, address or file exits 2 with no request; the token is sent as `Authorization: Bearer` and is in no output, body or path. Printing the token was tried by hand and its test failed. What differs from the work item as written: (1) pillow is a third runtime dependency, which ADR 0044, 4 now records. (2) An address that is not http or https is refused before any request, since `urllib` would open `file://`; ruff's security lint pointed at it. (3) After the review, the OCR data is fetched only when a page needs OCR, so a text PDF reads with no download; a test refuses the fetch for a text PDF, and it failed when the fetch was made eager by hand. The repository's own secret scan matched the test's placeholder token at first; it is now joined at run time.

### FL-145: The worker's check in CI, and the worker against the API

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-143, FL-144 |
| Requirements | REQ-33 |
| Components | `.github/workflows/ci.yml`, `apps/api` |

**Objective.** The worker is checked on every push, and shown to record facts through the real API.

**Background.** ADR 0044, 5.

**Outcome.** A `worker` job on Linux and macOS arm64 runs the worker's check; a test in `apps/api` starts the API on a port with a scripted LLM, runs the worker on each fixture, and reads the facts recorded.

**Scope.**
- The CI job, with uv pinned by version and the action by commit.
- The end-to-end test, which runs when `uv` is on the path and is skipped otherwise.

**Non-goals.**
- Running the worker inside `pnpm check` where uv is not installed.

**Functional requirements.**
1. For each fixture, the facts recorded have the document version as their source, with the content hash of the text posted.

**Technical requirements.**
- The test's scripted LLM answers are labelled as written by hand.

**Constraints.**
- No secret in the workflow ([git rules](../../../.claude/rules/git.md)).

**Acceptance criteria.**
- [x] The job passes on both runners, and the end-to-end test passes in it.

**Validation.** CI.

**Completion evidence.** The commits and the CI run.

**Recorded evidence.** On 2026-12-22. In `93d07d5`, `ac649e5` and `89e64a6`, and after the review in `84db389`. The `worker` job installs uv 0.14.0 with `astral-sh/setup-uv` pinned by commit, runs `ruff format --check`, `ruff check` and `unittest` in `workers/documents`, then `apps/api/src/document-worker.test.ts` with `KRONOMIND_TEST_WORKER=1`; it uses no secret. That test starts the API on a free port with a scripted LLM, writes the invented fixtures with the worker's `tests/fixtures.py`, runs `uv run --locked kronomind-documents` on each, and reads the sources back: each fact has its fixture's version as its one source, of kind `document` or `scanned_document`, and the stored text and hash are those of the text the worker's own reader gives. Posting a text changed by one character, by hand, failed all three content tests. CI run 339 (`929e7b9`): `worker (ubuntu-24.04)` and `worker (macos-26)` passed, the unittest check with `Ran 15 tests … OK` on CPython 3.14.11 and the end-to-end test with `Tests  7 passed (7)` on each. What differs from the work item as written: the end-to-end test runs when `KRONOMIND_TEST_WORKER` is `1`, not whenever uv is on the path, so that `pnpm check` on a machine with uv needs no Python packages and no network; TESTING.md says so.
