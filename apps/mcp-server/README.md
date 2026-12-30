# @kronomind/mcp-server

The MCP server that Claude Code and Codex start as a local process, and the composition root: the one place that names the concrete storage, LLM and embedding implementations and passes them to the use cases.

It is an application and exports nothing. Its entry point is `src/main.ts`. A tool handler only translates input, calls one use case, and translates the result.

## Register the server

A set-up made under the project's old name is moved across with [the steps for the rename](MOVE-AFTER-RENAME.md).

Claude Code and Codex each start the server as a local process over stdio. The steps below start it from a clone of this repository; nothing is published. The commands follow the "Claude Code" and "OpenAI Codex" sections of the [MCP research](../../docs/research/technical/mcp.md), which read them from each host's documentation. They have not yet been run on a Mac in either host: the owner runs them in FL-038, and this section then carries the date and the versions they were confirmed with. On 2026-11-17, on Linux with Claude Code 2.1.326 and a throwaway home directory, the `claude mcp add` command below registered the server and `claude mcp list` reported it connected, and the `.mcp.json` entry was listed as waiting for approval. No session was started and no tool was called. Codex was not available there.

**Confirmed on 2026-11-25** on macOS 26.5 (arm64, MacBook Air with Apple M1), Node.js v26.13.1, Claude Code 2.1.331: the Claude Code command below, `/mcp` with six tools, and a fact recorded in one session and recalled in the next. Codex: not yet run.

**Prerequisites.** Node.js `^22.18.0 || >=24`, the range in the root `package.json` ([ADR 0015](../../docs/architecture/adr/0015-toolchain.md)). A clone of the repository, and `pnpm install` at its root. Replace `/absolute/path/to/kronomind` below with the path of the clone: the guide uses absolute paths because the working directory a host starts a server in is unverified (Q-16).

**Configuration.** The server reads three variables ([`MCP-TOOLS.md`](../../docs/architecture/MCP-TOOLS.md)):

| Variable | Meaning | Default |
|---|---|---|
| `KRONOMIND_NAMESPACE` | The memory every tool call reads and writes. Use one name per repository, such as `repo:shop-api` | None. Required: the server does not start without it |
| `KRONOMIND_DB` | Path of the SQLite file | `~/.kronomind/kronomind.db` |
| `KRONOMIND_POSTGRES_URL`, `KRONOMIND_POSTGRES_SCHEMA` | The Postgres database of the HTTP API, and its schema (`public` by default). Only the `callers`, `reads`, `proposals` and `annotations` commands use it; every other mode refuses it, because the MCP server runs on SQLite (FL-129) | None |
| `ANTHROPIC_API_KEY` | Key for `remember`, the one tool that calls an LLM | None. The other five tools work without it |

The first tool call that embeds a text, `record_fact`, `remember` or `recall`, downloads the embedding model from huggingface.co into `~/.kronomind/models`, so it needs network access and takes longer than later calls. Never write a real key into a command or a file you commit: the examples show the variable's name only.

**Claude Code.** In the repository whose memory this is, register the server for that project only (`local` scope, stored in `~/.claude.json`):

```sh
claude mcp add --transport stdio --scope local kronomind --env KRONOMIND_NAMESPACE=repo:shop-api -- node /absolute/path/to/kronomind/apps/mcp-server/src/main.ts
```

The server's name comes before `--env`: `--env` takes several values, and given first it takes the name as one of them and the command fails with "Invalid environment variable format". To let `remember` work, add `--env ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY` after the first `--env`: the shell puts in the key from your environment, and Claude Code stores it in `~/.claude.json`, which is not in any repository. The equivalent entry in a project's `.mcp.json`, which is meant to be committed, takes the key from the environment Claude Code runs in and is empty when none is set:

```json
{
  "mcpServers": {
    "kronomind": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/kronomind/apps/mcp-server/src/main.ts"],
      "env": {
        "KRONOMIND_NAMESPACE": "repo:shop-api",
        "ANTHROPIC_API_KEY": "${ANTHROPIC_API_KEY:-}"
      }
    }
  }
}
```

Claude Code asks before it uses a server from `.mcp.json` in an interactive session. Check the registration with `claude mcp list`, or with `/mcp` in a session, which shows the server as connected with its six tools.

**Turn off Claude Code's own memory in that repository.** Claude Code ships a file memory, auto memory, that is on by default. With both, the agent kept what it learned in auto memory and never called Kronomind: in the agent comparison of 2026-11-26, it made no Kronomind tool call in 20 sessions, and said it avoided "keeping two copies" (FL-079). To make Kronomind the repository's memory, add this to the repository's `.claude/settings.json`, which Claude Code's [memory documentation](https://code.claude.com/docs/en/memory.md) names as the way to turn auto memory off for one project (read 2026-11-26):

```json
{
  "autoMemoryEnabled": false
}
```

For one session only, `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` in the environment does the same ([environment variables](https://code.claude.com/docs/en/env-vars.md)). Notes already in auto memory stay in their files and are no longer loaded; record the ones worth keeping with `record_fact`.

Turning auto memory off alone costs tokens: in the [second comparison](evals/agent-comparison/results/2026-11-26-second/report.md), the median task used 17.7% more tokens than Claude Code with auto memory, because loading and calling Kronomind's tools takes turns that auto memory, already in the context, does not. Add the recall hook below as well. Choose Kronomind for what auto memory cannot do (facts with a start and an end, answers about a past date, a record of why a fact changed), not to save tokens: with the hook it is level with auto memory, not cheaper.

**Add the recall hook.** Auto memory is in the context from the start; Kronomind's facts reach the agent only when it loads and calls `recall`, which is where those tokens went. A `UserPromptSubmit` hook closes that gap: on each prompt, Claude Code runs `hook recall` with the prompt on standard input, and the command adds the current facts that match it, five at most, to the agent's context, or one line saying that none match, so the agent does not look for itself (FL-083). It makes no LLM call and needs no key. In the same `.claude/settings.json`:

```json
{
  "autoMemoryEnabled": false,
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "KRONOMIND_NAMESPACE=repo:shop-api node /absolute/path/to/kronomind/apps/mcp-server/src/main.ts hook recall"
          }
        ]
      }
    ]
  }
}
```

The event, its input with the `prompt` field, the output in `hookSpecificOutput.additionalContext`, that the event takes no matcher, that the command runs in a shell with Claude Code's environment, and its default timeout of 30 seconds are from https://code.claude.com/docs/en/hooks.md and https://code.claude.com/docs/en/hooks-guide.md, read on 2026-11-26. Use the namespace and database of the server's registration. The first call loads the embedding model, downloading it if it is not in `~/.kronomind/models`. Measured in the [third comparison](evals/agent-comparison/results/2026-11-26-third/report.md) on 2026-11-26, against Claude Code with auto memory: no clear difference, −0.5% tokens for the median task, and all ten checks passed both ways. In the second sessions the agent made no Kronomind call and used what the hook gave it, in 77 turns against 76 without Kronomind and 101 without the hook (FL-080).

**A map of the code base (FL-082, FL-084).** Maintenance records it: in every run, the job `record_codebase_map` reads the top-level functions, classes, constants and types of the repository's JavaScript and TypeScript files at `HEAD` (`KRONOMIND_REPO`, the working directory by default), with the first sentence of the doc comment above each, and records one `defined_in` fact per declaration, the file at `HEAD` as its source ([ADR 0024](../../docs/architecture/adr/0024-maintenance-records-the-codebase-map.md)). It makes no LLM call. The recall hook hands such facts over like any other. Run maintenance at session start with the hook under "Running maintenance", and the map follows the last commit: a function moved to another file, or a file renamed, is continued at its new path, and a declaration gone from every file is ended. The agent may record map facts too, with `record_fact` and `defined_in`; in FL-082's runs it did not. Whether the map saves tokens is what FL-084 measures; until its report, it is unmeasured.

**Codex.** Register the server in `~/.codex/config.toml`:

```sh
codex mcp add kronomind --env KRONOMIND_NAMESPACE=repo:shop-api -- node /absolute/path/to/kronomind/apps/mcp-server/src/main.ts
```

The equivalent table in `~/.codex/config.toml`. `env_vars` passes `ANTHROPIC_API_KEY` on from the environment Codex runs in, so the key is never written to the file. Codex stops a tool call after `tool_timeout_sec`, 60 seconds by default; the larger value leaves room for the model download on the first call:

```toml
[mcp_servers.kronomind]
command = "node"
args = ["/absolute/path/to/kronomind/apps/mcp-server/src/main.ts"]
env_vars = ["ANTHROPIC_API_KEY"]
tool_timeout_sec = 300

[mcp_servers.kronomind.env]
KRONOMIND_NAMESPACE = "repo:shop-api"
```

Check the registration with `codex mcp list`, or with `/mcp` in a session.

### Subscriptions and API keys

The agent's own plan and Kronomind's key are separate ([`MCP-TOOLS.md`](../../docs/architecture/MCP-TOOLS.md), "Subscriptions and API keys"). Kronomind is a local process the agent starts, so the agent's plan should not change how it is registered. Only `remember` needs `ANTHROPIC_API_KEY`, and a subscription cannot stand in for it. Without a key, the agent records what it learns with `record_fact`, as the server's instructions tell it to.

| Set-up | Registered as above | Tools that work with no key of Kronomind's own | Confirmed |
|---|---|---|---|
| Claude Code on a subscription | Yes, on 2026-11-25 | All but `remember`; `remember` worked with an Anthropic API key added to the registration | Yes, macOS 26.5 with Claude Code 2.1.331 (FL-038) |
| Claude Code on an API key | Expected (Q-79) | All but `remember` | Untested |
| Codex on a subscription | Expected (Q-79) | All but `remember` | Untested |
| Codex on an API key | Expected (Q-79). An OpenAI key does not serve `remember`, which calls Anthropic | All but `remember` | Untested |

## Modes

`src/main.ts` reads its database and namespace from `KRONOMIND_DB` (default `~/.kronomind/kronomind.db`) and `KRONOMIND_NAMESPACE` (required), in every mode.

| Command | Does |
|---|---|
| `node src/main.ts` | Serves MCP over stdio: the six tools of [`MCP-TOOLS.md`](../../docs/architecture/MCP-TOOLS.md), and `list_due` under `personal_business` |
| `node src/main.ts maintenance` | Runs the maintenance jobs once, prints one JSON report and exits (FL-048) |
| `node src/main.ts hook recall` | The prompt hook: reads a host's hook input on standard input and prints the facts that match its prompt as the hook's context (FL-080) |
| `node src/main.ts purge sources <fact-id>` | Lists the sources behind a fact, without their content (FL-072) |
| `node src/main.ts purge source <source-id> --reason secret_stored\|erasure_requested` | Purges one source ([ADR 0012](../../docs/architecture/adr/0012-purge-is-the-one-exception.md)), then clears its old text from the database's files. See "Purging a source of an API on Postgres" below |
| `node src/main.ts purge entity <type> <name> --reason secret_stored\|erasure_requested [--also-named <name>]... [--confirm]` | Shows, and with `--confirm` purges, one entity's name and everything about it (FL-155). See "Purging an entity" below |
| `node src/main.ts proposals list` | Lists the pending proposals, oldest first (FL-070) |
| `node src/main.ts proposals approve <proposal-id>` | Makes the proposed change, as a person |
| `node src/main.ts proposals reject <proposal-id>` | Rejects the proposal; no fact changes |
| `node src/main.ts import fhir <file> [--label-system <uri>]` | With `KRONOMIND_DOMAIN=healthcare`: imports FHIR R4 MedicationStatement, Condition, AllergyIntolerance and Observation resources from a Bundle or a list, by fixed rules and with no LLM, and prints one JSON report (FL-092). For invented data only |
| `node src/main.ts callers add <name> [--approver] [--label <label>]...` | Creates a caller of the HTTP API in the configured namespace, with its access labels, and prints its token once (FL-106). With `--approver` it may approve and reject proposals through the API, never one its own request made ([ADR 0042](../../docs/architecture/adr/0042-an-approver-who-did-not-propose-decides-over-the-api.md)) |
| `node src/main.ts callers token <caller-id>` | Issues another token for a caller and prints it once |
| `node src/main.ts callers revoke <caller-id>` and `callers revoke-token <token-id>` | Revokes a caller, and so all its tokens, or one token |
| `node src/main.ts callers list` | Lists the callers with their labels and their tokens by identifier, never a token or a digest |
| `node src/main.ts reads list [--caller <caller-id>] [--fact <fact-id>] [--since <date>] [--until <date>] [--limit <n>]` | Lists the read log of the HTTP API, newest first, one tab-separated line per read: when, the caller or `-` for a refused request, the kind, the outcome, and the facts returned. The period is half-open; the limit is 100 unless given (FL-109) |
| `node src/main.ts annotations add <fact-id> --kind <kind> --file <file>` and `annotations list <fact-id>` | Adds an annotation to a fact, with the text of the file and the trigger `person`, or lists a fact's annotations, one tab-separated line each: when, the kind, the identifier and the text. The kinds are `amendment_request`, `amendment_denial`, `statement_of_disagreement` and `rebuttal`, in that order on a fact; one out of order exits with 1 (FL-116, ADR 0036) |
| `node src/main.ts demo healthcare` | Runs the healthcare demo on invented records, in a temporary database it removes afterwards (FL-094) |

## Purging an entity

`purge entity` removes an entity's name, every fact about it and the texts they came from, in any domain ([ADR 0049](../../docs/architecture/adr/0049-an-entity-can-be-purged-by-name.md)). Run it first without `--confirm`:

```sh
node src/main.ts purge entity person "Anna Reyes" --reason erasure_requested --also-named "Anna"
```

- **It shows and changes nothing.** It prints what would be purged, what would be kept although its text goes, and what stays and holds the name, each with its text. A name is common: look whether it is the same person. Then run the same command with `--confirm`. It cannot be undone.
- **It looks only for the names it is given.** "my sister", a nickname or a spelling mistake is found only when you give it with `--also-named`. That purges more: every fact, from the purged texts, that holds that word.
- **A fact about someone else is kept** when it does not hold a name, although nobody can read the text it came from any more. Once purged, the same name in a later text makes a new entity.
- **With `--confirm` it prints identifiers and no text**, with those of everything that still holds the name: note them, because the name can no longer be asked about. `purge source` removes such a text. It says what it could not reach, and clears the database's files as `purge source` does, with the same limits. Stop the server first on SQLite. A name it does not know is `not_found`; with `--confirm` it still clears the files, so running the same purge again finishes a clearing that could not finish.

## Purging a source of an API on Postgres

With `KRONOMIND_POSTGRES_URL` set, as for the API, all three `purge` commands work on its database (FL-149, [ADR 0047](../../docs/architecture/adr/0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md)):

```sh
KRONOMIND_POSTGRES_URL=postgres://db.example/kronomind KRONOMIND_NAMESPACE=support:invented node apps/mcp-server/src/main.ts purge source <source-id> --reason erasure_requested
```

- **It rewrites five tables and the planner's statistics.** Each table is locked while it is rewritten, so the API waits, and the server needs free disk space for a second copy of the largest one. Run it as the role that owns the database.
- **It exits with 1 when a table may still hold the text**, names the table and says what to do: another transaction still keeps old rows after 5 seconds, the table stayed locked for 30 seconds, or the role may not vacuum it. The purge itself is done. Running the same purge again clears what is left.
- **It names what it cannot reach**: the write-ahead log, its archives, standbys, backups, the server's log, the names of entities that were not themselves purged, and what was sent to the LLM provider. Kronomind makes no claim that a purge satisfies any law (Q-64).

## Importing FHIR records, on invented data only

Kronomind is not ready for patient data. The healthcare domain exists for a proof on invented records ([ADR 0026](../../docs/architecture/adr/0026-healthcare-proof-before-phase-4.md)).

`import fhir <file>` reads a FHIR R4 Bundle, or a JSON list of resources, and maps MedicationStatement, Condition and AllergyIntolerance by the rules of [EPIC-13](../../docs/roadmap/epics/EPIC-13.md), FL-092, and Observation with a quantity by those of [EPIC-14](../../docs/roadmap/epics/EPIC-14.md), FL-100. A refuted Condition or AllergyIntolerance and a medication not taken are recorded as their own facts, such as `ruled_out` ([ADR 0027](../../docs/architecture/adr/0027-a-negated-clinical-fact-is-a-specific-predicate.md)); one that contradicts a live fact is a correction for a clinician. A lab result is a `measured_as` fact on the patient's series for that test, with its unit, holding for the time it describes, and a corrected result corrects the earlier value of the same Observation ([ADR 0028](../../docs/architecture/adr/0028-a-measured-value-is-a-fact-about-a-measurement-series.md)). A date given as a year or a month starts at its earliest moment; an inclusive FHIR end becomes the first moment after it. Each resource is kept whole as the source of its fact, so its own recorded and asserted dates stay with it. A resource that ends, corrects or retracts a stored fact becomes a proposal for a person, decided with the `proposals` command. One invalid resource refuses the whole file, names where it is, and changes nothing. The report gives, per resource, `recorded`, `restated`, `proposed`, `already_proposed`, `nothing_to_withdraw`, `not_mapped` or `failed`, with each element not mapped and why.

With `--label-system <uri>`, each resource's code of that code system in `meta.security` becomes the access label of its source, so that only callers of the HTTP API with that label read its facts ([ADR 0031](../../docs/architecture/adr/0031-access-labels-sit-on-sources-and-facts-inherit-them.md), FL-110). FHIR R4 gives `meta.security` as any number of codings (hl7.org/fhir/R4/resource.html#Meta). A resource with no code of the system stays open. A resource with two is reported `not_mapped`, naming `meta.security`, because a source carries one label. A change such a resource reports keeps its label, so its proposal is as hidden as the record. Without the flag every source is open.

## The healthcare demo

```sh
node src/main.ts demo healthcare
```

It needs no setting and no key, reads no configuration, opens no database but its own temporary one, and makes no network call. It imports a short story of one invented patient as FHIR R4 records: metformin, a penicillin allergy, type 2 diabetes, possible asthma and an HbA1c of 6.8 %; then asthma is ruled out, the laboratory corrects the HbA1c to 7.1 %, the allergy is found to be entered in error and metformin is stopped. It shows the four proposals waiting for a clinician and approves them as a person, then answers what is true now, what was true on 2026-03-15, what memory believed on 2026-04-01, and what the HbA1c was as believed before the correction and as known now, and shows how each changed fact got there. Last, it imports three records of a second invented patient with ward labels, and shows what an invented cardiology clinician and an invented psychiatry clinician each read, and the read log naming both (FL-110). Then a third invented patient disputes an allergy: the request, its denial, the statement of disagreement and the rebuttal stay linked to the unchanged fact, and the duplicate job proposes merging the patient's second record, which happens only when a person approves (FL-118). Its first and last lines say the data is invented. It uses the fake embedder, because it reads memory by structure, not by meaning.

## Approving proposed changes

Where the correction policy is `human_approval`, `remember` does not end or correct a stored fact itself: it stores a proposal and returns the new fact in `skipped` with the reason `proposal_stored`. `invalidate_fact` does the same and returns `proposal_id`; with no replacement it proposes a retraction, or an end with nothing after it. The policy is the domain's, unless the fact's predicate names its own. `healthcare` holds every change; `customer_support` holds a change to a business policy's terms and makes a change of a customer's account or of an answer at once ([ADR 0046](../../docs/architecture/adr/0046-a-predicate-may-override-its-domains-correction-policy.md)). Both are for invented data only. A person decides with the `proposals` command. `list` prints one line per pending proposal, tab-separated: its identifier, `succession`, `correction` or `retraction`, when it was proposed, the stored fact's identifier and statement, and the new fact's statement, or `none` when nothing takes its place. `approve` makes the change in one commit, with the trigger `person`, and prints the identifiers of the changed and the new fact; `reject` changes no fact. Both exit with 1 and the error code when they cannot: `not_found`, `already_exists` for a proposal already decided, `already_invalidated` or `conflict` when memory changed since. Under a domain whose own policy is `human_approval` the maintenance run's duplicate job proposes a merge of two entities it finds to be the same, once per pair, instead of merging them (FL-117, [ADR 0037](../../docs/architecture/adr/0037-an-entity-merge-waits-for-a-person-under-human-approval.md)); `list` prints each pending one as its identifier, `merge`, when it was proposed, and both entities by identifier and name; `approve` merges them, reversibly, and `reject` merges nothing, and the pair is never proposed again. No MCP tool approves a proposal, because an agent must not approve its own. The software development domain uses `automatic`, so its namespaces hold no proposals.

## Running maintenance

Kronomind runs no daemon. Maintenance is the command above, started by hand, by a scheduler, or by a host's session start hook. It runs each job once, one after another, and prints the report to standard output as one JSON document: the start and end times, and for each job its name, `ok` or `failed`, and the items it examined, changed, flagged for a person, and failed on, with the identifier and reason of each flagged item. It exits with 0 when no job failed. The jobs of EPIC-09 are added to `src/maintenance-jobs.ts`.

The first job is `verify_anchored_facts` (FL-050). It reads the git repository at `KRONOMIND_REPO`, by default the working directory, at `HEAD` and never the working tree. For each fact not verified for seven days whose source is a file at a commit, it records `confirmed` when the file is unchanged since that commit, `inconclusive` when it changed, and `source_missing` when it is gone, which flags the fact for a person. Before it compares the file, it checks that each function or symbol the fact names, an entity of type `symbol`, is still in the file as a whole word, case kept; if one is gone it records `contradicted` and flags the fact (FL-071). When the file changed and the fact is a dependency's version (`pins_version`), it reads the version from `package.json` at the fact's commit and at `HEAD`: the same version is `confirmed`; a new one ends the fact at the committer time of the commit that changed it and records the new version, with the manifest as its source, under `automatic`, and is only flagged under `human_approval`; a removed dependency is flagged (FL-062). A changed file that no check decides is, when `ANTHROPIC_API_KEY` is set, read by the LLM, which answers whether the file still supports the fact: a `contradicted` answer lowers the fact's confidence by 0.2 and flags it, and changes nothing else. At most 20 such calls are made per run, no file over 50,000 characters or matching the secret check is sent, and without a key the fact stays `inconclusive` and is counted as undecided (FL-051). It needs no API key for any of these but the LLM step. A fact from a commit that is not on the current branch is skipped. If `KRONOMIND_REPO` is not a git repository, the job fails and the command exits with 1.

The second job, `repair_moved_anchors` (FL-054), runs after it. For each fact whose file was found missing, it asks git where the file went. If the file was renamed, once or several times, the fact gains a source at the new path at `HEAD`, recorded with the reason `anchor_moved`, and a fresh verification: `confirmed` if the file is unchanged and `inconclusive` if it was also edited. The fact keeps its identifier. If git shows no rename, the fact stays flagged.

The third job, `record_codebase_map` (FL-084), runs after the repair, so that a fact it continued at a renamed file is already at its path. It records the code base map from the declarations at `HEAD`, as described under "A map of the code base" above, and writes nothing on a commit it has already read. Test files, dependencies, build output and files over 200,000 characters are left out, as is a name declared in more than one file, and a comment the secret check refuses; one run writes at most 1,000 facts, so a large repository's map fills over several runs. On FL-082's fixture of 44 files it recorded 75 facts, and a whole maintenance run took 331 ms with the fake embedder of the tests.

The fourth job, `find_duplicate_entities` (FL-053), compares the entities of the namespace within each type. Symbols are left out: a symbol is named exactly as the code names it, so two with different names are never the same (FL-084). Two whose names are equal once case, punctuation, spaces and Unicode compatibility forms are set aside, such as `Node.js` and `nodejs`, are merged into the one created earlier. The domain's correction policy decides whether it merges or only reports the pair. A pair whose merge someone undid is not merged again, and a merge refused because the two hold different values is reported with the facts in the way. With an API key it then compares the names of the remaining pairs by embedding similarity, from 0.65, and asks the LLM about each candidate, with up to five facts of each entity: only an answer of "same" merges, and "unsure" is reported. A pair of two types with equal names goes to the LLM directly. At most 20 such calls are made per run. Without a key, the similar pairs are only reported (FL-064).

The fifth job, `archive_unused_facts` (FL-073), archives the current facts that were recorded more than `KRONOMIND_ARCHIVE_AFTER_DAYS` days ago (180 by default) and not recalled within that time, with the reason `unused`. It archives nothing until usage tracking has run for a whole period, so a fact is never taken as unused before its use was counted. Under `human_approval` it only reports them. An archived fact stays live: `recall` leaves it out of a question about now unless `include_archived` is set, and returns it for a dated question.

A sixth job, `report_late_entities` (FL-159), is in the run only under a domain with a due list, such as `personal_business`. It flags each unfinished commitment whose day has passed in `KRONOMIND_TIME_ZONE`, by its identifier with the reason `late: due on <day>`, and changes nothing.

By hand, from `apps/mcp-server`:

```sh
KRONOMIND_NAMESPACE=repo:shop-api node src/main.ts maintenance
```

Both hosts add what a session start hook prints to standard output to the session's context. The examples below therefore write the report to a file, so that it does not fill the agent's context on every session. Replace the path to Kronomind and the namespace with yours.

**Claude Code.** A `SessionStart` hook, in the repository's `.claude/settings.json` or in `~/.claude/settings.json`. The event, the matcher values (`startup`, `resume`, `clear`, `compact`, `fork`), the `type` and `command` fields, the `timeout` in seconds (default 600), and "Claude Code adds plain-text stdout as context" are from https://code.claude.com/docs/en/hooks, read on 2026-11-17. Where the settings files go was read only as a summary of that page, so it is **likely**, not confirmed.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup",
        "hooks": [
          {
            "type": "command",
            "command": "KRONOMIND_NAMESPACE=repo:shop-api node /path/to/kronomind/apps/mcp-server/src/main.ts maintenance > ~/.kronomind/last-maintenance.json",
            "timeout": 60
          }
        ]
      }
    ]
  }
}
```

**Codex.** A `SessionStart` hook, in `~/.codex/hooks.json` or a trusted repository's `.codex/hooks.json`. Codex runs a hook only after it has been reviewed and trusted with `/hooks`. The event, the matcher values, the file locations, the trust rule, the `timeout` in seconds (default 600) and "Plain text on `stdout` is added as extra developer context" are from https://learn.chatgpt.com/docs/hooks, to which https://developers.openai.com/codex/hooks redirects, read on 2026-11-17.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "matcher": "startup",
        "hooks": [
          {
            "type": "command",
            "command": "KRONOMIND_NAMESPACE=repo:shop-api node /path/to/kronomind/apps/mcp-server/src/main.ts maintenance > ~/.kronomind/last-maintenance.json",
            "timeout": 60
          }
        ]
      }
    ]
  }
}
```

The Claude Code hook was run on 2026-11-26 on macOS 26.5 with Claude Code 2.1.331: a session start wrote the report with the four jobs `ok`. Claude Code reads user settings from `$CLAUDE_CONFIG_DIR/settings.json` when that variable is set, so put the hook there. The Codex hook has not been run.

- Design: [`docs/architecture/MCP-TOOLS.md`](../../docs/architecture/MCP-TOOLS.md)
- Work items: [`EPIC-06`](../../docs/roadmap/epics/EPIC-06.md), [`EPIC-08`](../../docs/roadmap/epics/EPIC-08.md), [`EPIC-09`](../../docs/roadmap/epics/EPIC-09.md)
