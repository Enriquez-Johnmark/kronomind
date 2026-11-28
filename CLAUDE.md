# Kronomind

A memory layer for AI systems, in two products that share this repository.

- **Product 1, temporal graph RAG:** stores knowledge as entities and facts, records when each fact was true and when it was learned, and recalls facts filtered by time.
- **Product 2, self-correcting and self-healing memory:** keeps that knowledge true and tidy, using only the operations product 1 exposes.

The first use is memory for coding agents through an MCP server. Implementation has just begun: `docs/roadmap/ROADMAP.md` says which work items are done. Most of each package is still a placeholder.

## Commands

Run `pnpm install` once. The spikes are outside the workspace; each runs from its own folder with `npm ci`.

| Command | Does |
|---|---|
| `pnpm check` | Format check, lint, type check and tests. Run it before every commit |
| `pnpm test` | Tests only |
| `pnpm format` | Rewrites files to the project format |
| `pnpm eval` | Tests that need the real embedding model. None exist yet |

Every push to `main` runs `pnpm check` on Linux and macOS arm64 (`.github/workflows/ci.yml`).

## Where things are

| Need | Read |
|---|---|
| What a term means | `GLOSSARY.md` |
| How the system is divided and how data flows | `docs/architecture/ARCHITECTURE.md` |
| Which package may import which | `docs/architecture/SYSTEM-BOUNDARIES.md` |
| Tables and the rules they enforce | `docs/architecture/SCHEMA.md` |
| Storage, LLM and embeddings interfaces, fact operations | `docs/architecture/INTERFACES.md` |
| MCP tools | `docs/architecture/MCP-TOOLS.md` |
| How it is tested and measured | `docs/architecture/TESTING.md` |
| Why a decision was made | `docs/architecture/DECISIONS.md` |
| What is planned, and its status | `docs/roadmap/ROADMAP.md` |
| What the product must do | `docs/product/REQUIREMENTS.md` |
| Research behind the design | `docs/research/` |
| What is still unverified | `docs/research/OPEN-QUESTIONS.md` |

## Rules

The conventions are in `.claude/rules/` and are the only copy. Each loads when it applies.

| File | Applies to |
|---|---|
| `git.md` | Everything |
| `engineering-principles.md` | Everything |
| `architecture.md` | `packages/` and `apps/` |
| `typescript.md` | TypeScript files |
| `data.md` | `packages/storage/` |
| `testing.md` | Test files |

## Working here

- Use the glossary's terms exactly, in code, documents and commit messages.
- Do not state a version, an API or a command from memory. Check it, and cite where.
- Build only what the current phase needs.
- `spikes/` holds throwaway scripts that verify a claim. They are not the implementation.
- When brainstorming or discussing a plan or design with the owner, grill them with the `grilling` skill, and record what is settled with `domain-modeling` (glossary and ADRs). `grill-me` and `grill-with-docs` do the same but only the owner can start them, with `/grill-me` or `/grill-with-docs`. The owner asked for this on 2026-11-28.

## Agent skills

### Issue tracker

Work is tracked in Markdown under `docs/roadmap/`, not in GitHub Issues. `docs/roadmap/ROADMAP.md` is the index. See `docs/agents/issue-tracker.md`. That file also gives the order of steps for completing a work item, and `scripts/roadmap/` holds the two scripts that keep the index consistent.

### Commit signing

Commits are signed so that GitHub shows them as verified. The setup is lost with each new session. See `docs/agents/commit-signing.md` before the first commit.

### Model choice

When a stronger model than the everyday one is worth using: at the end of a phase, when the plan did not foresee something, when a bug survives two attempts. See `docs/agents/model-choice.md`.

### Domain docs

Single context: `GLOSSARY.md` at the root, decision records in `docs/architecture/adr/`. See `docs/agents/domain.md`.
