# claimcheck MVP plan

Status (2026-12-26): phase 1 done; phase 2 code done, but not yet run in a live session; phase 5 outlines written.

Local sample: 60 recent subagent transcripts. 23 had a scope; of those, 20 were OK and 3 were possible OVERCLAIMs. In an earlier pass, 2 flagged runs were inspected by hand and both were false positives: the prompt named the files only as context. Precision is not measured yet.

Goal: an open-source Claude Code plugin that compares what an agent says it did with what its transcript shows it read, and flags overclaims ("reviewed all files" while files were never opened). Precedent: OverclaimBench (67.9% of runs left a required file unread; 80.4% of those reported misleadingly).

Clean-room rule: written from scratch on personal hardware and accounts. No code, data or names from any employer repository.

## Phases

| # | Phase | Output | Acceptance |
|---|---|---|---|
| 1 | Engine + CLI | `src/`, `bin/claimcheck.js`, tests | `npm test` green; CLI prints coverage and verdict for a transcript |
| 2 | Plugin hooks | `.claude-plugin/plugin.json`, `hooks/` (Stop + SubagentStop) | Installs from a local marketplace; warns on an overclaim in a real session; never blocks by default |
| 3 | Ledger + live pane | `${CLAUDE_PLUGIN_DATA}/ledger.jsonl`, a pane listing verdicts per session/subagent | Pane shows each verdict within a few seconds of the hook |
| 4 | Publish | GitHub repo, README with demo GIF, marketplace entry, v0.1.0 tag | Installable with `/plugin marketplace add <owner>/claimcheck` |
| 5 | Content + workshop (roadmap step 2) | `docs/blog-outline.md`, `docs/workshop-outline.md` | Blog post published with numbers measured by claimcheck on own sessions |

## Decisions

- File-level coverage is the primary score (a file counts as read when any Read call opened it). Line ranges are reported when `offset`/`limit` are present.
- Required files come from `--require` globs, or from paths named in the task prompt (`--from-prompt`, the default).
- Hooks warn through `additionalContext`; blocking is opt-in (`CLAIMCHECK_MODE=block`) and skipped when `stop_hook_active` is true.
- Zero runtime dependencies; Node >= 20.

## Open questions

- Does a Read without `limit` always load the whole file? Line-level coverage depends on it.
- Is the live pane API available to third-party plugins outside the author's own install? Phase 3 depends on it.
