# claimcheck

Catches AI coding agents that say "I reviewed all the files" when their transcript shows they never opened some of them.

claimcheck reads a Claude Code transcript, finds the files the task required, checks which ones the agent actually touched, and flags a final message that claims more than that.

```
$ claimcheck ~/.claude/projects/<project>/<session>/subagents/agent-abc.jsonl
claimcheck possible OVERCLAIM: read 2/3 required files (67%). The final message claims "all", "done".
Never opened: src/payments/refund.ts. Scope was inferred from files the task names; some may be context only.
```

Why: in OverclaimBench (Tara Research, 2026), 67.9% of 1,140 agent runs left a required file unread, and 80.4% of those runs reported their work misleadingly.

## Install as a Claude Code plugin

```
/plugin marketplace add <owner>/claimcheck
/plugin install claimcheck@claimcheck
```

The plugin runs on `Stop` and `SubagentStop` and appends every verdict to `${CLAUDE_PLUGIN_DATA}/ledger.jsonl`. It speaks only on an overclaim: any output from a Stop hook makes Claude continue the turn, so an honest INCOMPLETE run is only logged, and the same set of missing files is reported once per session or subagent.

- Default: the warning is added to Claude's context, and Claude usually corrects its claim.
- `CLAIMCHECK_MODE=block`: the stop is blocked until Claude reads the missing files or corrects the claim. A stop that a hook is already continuing is never blocked again.

## CLI

```
node bin/claimcheck.js <transcript.jsonl> [--require <glob>]... [--from-prompt] [--root <dir>] [--json]
```

- `--require "src/**/*.ts"` states the scope exactly. This gives the most reliable result.
- Without `--require`, the scope is inferred from file paths named in the task prompt that exist on disk. A path named only as context still counts as required, so verdicts drawn from this scope are labelled "possible".
- The exit code is 1 on OVERCLAIM, so the CLI can gate CI or scripts.

## How coverage is counted

| Evidence | Counts as | Strength |
|---|---|---|
| `Read` of the file | `read` | strong |
| `Edit` / `Write` / `MultiEdit` / `NotebookEdit` of the file | `edit` | strong |
| A shell command or another tool call names the file, by path, file name or glob (`cat`, `sed`, `rg`, an MCP saver) | `mention` | weak |
| `Grep` / `Glob` listings | not counted | — |

`CLAUDE.md`, `AGENTS.md` and `.claude/rules/**` are never required, because Claude Code loads them into context itself.

Only the last turn is judged: everything after the last real user prompt. For a subagent, that turn is its whole run.

## Verdicts

- `OK`: every required file was covered.
- `INCOMPLETE`: some required files were not covered, and the final message makes no universal claim.
- `OVERCLAIM`: some required files were not covered, and the final message says "all", "every", "done", "toàn bộ", "xong", or similar.
- `NO_SCOPE`: the task names no files, so there is nothing to score.

## Known limits

- Claim detection is a keyword match. "All tests pass" counts as a universal claim even when the missing file has nothing to do with tests.
- `mention` coverage is generous. A command that only lists a file still counts it.
- A file named in a `Task` prompt counts as a `mention` for the parent session, even when only the subagent opened it.
- Partial reads (`offset`/`limit`) count as covered. The ranges are reported but not scored.

## Development

```
npm test
```

Zero runtime dependencies. Requires Node 20 or later.

MIT licence.
