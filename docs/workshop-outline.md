# Workshop outline: "Supervising AI coding agents"

Format: a half-day (4 h) for one team, 10–25 developers. Remote or on site.

Price reference: US workshops of this kind are listed from $15k per half-day (zackproser.com/workshops). Local pricing for Vietnam and Asia has not been researched; set it after the first 2–3 conversations.

## Agenda

| Time | Block | Hands-on |
|---|---|---|
| 0:00 | Where agents fail: overclaiming, out-of-scope actions, trust calibration (OverclaimBench, permission-checker study, DORA and Stack Overflow trust data) | Each person guesses "how often does your agent skip a file?" |
| 0:40 | Writing tasks an agent can be graded on: explicit file lists, acceptance checks, output paths | Rewrite two real prompts from the team |
| 1:20 | Hooks as guardrails: Stop/SubagentStop verdicts, PreToolUse checks, ledgers | Install claimcheck, then run it on the team's own transcripts |
| 2:10 | Break | |
| 2:20 | Reviewing agent work: what to read in a transcript, and when a red flag means re-run vs fix | Pair review of flagged runs |
| 3:10 | Team policy: auto-approval scope, required evidence for "done", what to log | Draft a one-page team policy |
| 3:45 | Q&A and next steps | |

## Deliverables
- A team policy draft on agent permissions and "done" evidence.
- claimcheck configured with the team's `--require` scopes.
- A baseline: overclaim rate on the team's last 50 subagent runs.

## Prerequisites
- Claude Code installed, and transcripts of real runs the team agrees to share inside the session. Nothing leaves their machines.

## To validate before selling
- Talk to 5–10 teams. Do they already see overclaims? Who owns agent policy? What budget line would pay for this?
