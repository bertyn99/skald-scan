# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root (created lazily by `/domain-modeling` when terms are resolved)
- **`AGENTS.md`** at the repo root — high-signal monorepo layout, bindings, auth tiers, sync flow (always present)
- **`docs/adr/`** — read ADRs that touch the area you're about to work in
- Package-local guides when relevant: `apps/dashboard/AGENTS.md`, `apps/reader/AGENTS.md`, `packages/shared/AGENTS.md`, `packages/sources/README.md`

If `CONTEXT.md` or ADRs don't exist yet, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

This repo is configured as **single-context** (one glossary + shared ADR tree), even though it is a pnpm monorepo. Package boundaries are documented in `AGENTS.md`; domain language stays global.

```
/
├── AGENTS.md
├── CONTEXT.md                 ← created when domain modeling runs
├── docs/adr/
│   └── NNNN-title.md
├── apps/
│   ├── dashboard/
│   └── reader/
└── packages/
    ├── shared/
    └── sources/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md` (and, until that exists, prefer vocabulary already used in `AGENTS.md` / schema: manga, chapter, source, sync-chapters, download-pages, etc.). Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (…) — but worth reopening because…_
