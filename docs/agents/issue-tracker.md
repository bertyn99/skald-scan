# Issue tracker: Linear (CLI)

Issues and specs for this repo live in the **Linear** workspace `yggdraz`, team **YGG**.

**Use the Linear CLI only** (`linear` / [schpet/linear-cli](https://github.com/schpet/linear-cli)). Do **not** use the Linear MCP for this workspace — the CLI credentials are what can reach `yggdraz`.

Repo config is in `.linear.toml` (`workspace = "yggdraz"`, `team_id = "YGG"`). Prefer running commands from the repo root so that file is picked up. Pass `--workspace yggdraz` explicitly when unsure.

## Conventions

- **Create an issue**:
  ```bash
  linear issue create \
    --title "..." \
    --description-file /tmp/issue-body.md \
    --team YGG \
    --label needs-triage \
    --no-interactive
  ```
  Prefer `--description-file` for markdown bodies. Add labels with repeated `--label`. Attach to a Linear project with `--project <name|uuid>` when relevant (e.g. Skaldscan).

- **Read an issue**: `linear issue view <TEAM-NUMBER>` (e.g. `YGG-123`). Add comments via `linear issue comment list <id>`.

- **List / query issues**:
  ```bash
  linear issue query --team YGG --label needs-triage --state unstarted --json --no-pager
  ```
  Useful filters: `--label`, `--state` (`triage`/`backlog`/`unstarted`/`started`/`completed`/`canceled`), `--assignee`, `--project`, `--search`.

- **Comment on an issue**: `linear issue comment add <id> --body "..."` (check `linear issue comment add --help` for exact flags).

- **Apply / remove labels**:
  ```bash
  linear issue update <id> --add-label ready-for-agent --remove-label needs-triage --no-interactive
  ```
  `--label` **replaces** the entire label set — prefer `--add-label` / `--remove-label` for incremental changes.

- **Close / cancel**: `linear issue update <id> --state completed` or `--state canceled`.

- **Start work**: `linear issue start <id>` (assigns + moves to started when configured).

## Pull requests as a triage surface

**PRs as a request surface: no.** External GitHub PRs are not treated as Linear triage input. GitHub remains the code host; Linear remains the work queue.

## When a skill says "publish to the issue tracker"

Create a Linear issue with `linear issue create` (team `YGG`, workspace `yggdraz`).

## When a skill says "fetch the relevant ticket"

Run `linear issue view <TEAM-NUMBER>` (and `linear issue comment list <id>` if comments matter).

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single Linear issue; **child** issues are tickets under it.

- **Map**: one issue labelled `wayfinder:map`, holding Notes / Decisions-so-far / Fog in the description. Create with `linear issue create --label wayfinder:map ...`.
- **Child ticket**: create with `--parent <MAP-ID>` and label `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`). Once claimed, assign to the driving dev (`--assignee self`).
- **Blocking**: `linear issue relation add <child> blocked-by <blocker>` (confirm relation type names via `linear issue relation add --help`). A ticket is unblocked when every blocker is completed/canceled.
- **Frontier query**: `linear issue query` for open children of the map (or by `wayfinder:*` labels), drop any with an open blocker or an assignee; first in map order wins.
- **Claim**: `linear issue update <id> --assignee self` — the session's first write.
- **Resolve**: comment the answer, set `--state completed`, then append a context pointer to the map issue's Decisions-so-far (update description or comment on the map).

## Anti-patterns

- Do **not** call Linear MCP tools for Skaldscan / `yggdraz` work.
- Do **not** create GitHub Issues for agent tickets when Linear is available.
- Notion (see `AGENTS.md` NOTION TRACKING) is for client/project notes — not the engineering issue queue.
