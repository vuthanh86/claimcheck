// Stop / SubagentStop hook: scores the turn that just ended and appends the result to a ledger.
// Speaks only on an overclaim, once per set of missing files: any output makes Claude continue the turn.
// Warns by default; set CLAIMCHECK_MODE=block to make Claude fix the overclaim before stopping.
import { readFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { check, summarize } from '../src/check.js';
import { shouldWarn, previousWarnings } from '../src/warn-policy.js';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
const transcriptPath = input.agent_transcript_path ?? input.transcript_path;
if (!transcriptPath || !existsSync(transcriptPath)) process.exit(0);

const result = check(readFileSync(transcriptPath, 'utf8'), { root: input.cwd });

const session = input.session_id;
const agent = input.agent_id ?? null;
const dataDir = process.env.CLAUDE_PLUGIN_DATA;
const ledger = dataDir ? join(dataDir, 'ledger.jsonl') : null;
const earlier = ledger && existsSync(ledger) ? previousWarnings(readFileSync(ledger, 'utf8'), session, agent) : [];
const warn = shouldWarn(result, earlier);

if (ledger) {
  mkdirSync(dataDir, { recursive: true });
  appendFileSync(ledger, JSON.stringify({
    at: new Date().toISOString(),
    event: input.hook_event_name,
    session,
    agent,
    verdict: result.verdict,
    coverage: result.coverage,
    missing: result.missing,
    claims: result.claims,
    warned: warn,
  }) + '\n');
}

if (!warn) process.exit(0);

const message = summarize(result);
if (process.env.CLAIMCHECK_MODE === 'block' && !input.stop_hook_active) {
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason: `${message} Read the missing files, or correct the claim, before stopping.`,
  }));
} else {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: input.hook_event_name ?? 'Stop', additionalContext: message },
  }));
}
