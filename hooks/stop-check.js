// Stop / SubagentStop hook: scores the turn that just ended and appends the result to a ledger.
// Warns by default; set CLAIMCHECK_MODE=block to make Claude continue after an overclaim.
import { readFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { check, summarize } from '../src/check.js';

const input = JSON.parse(readFileSync(0, 'utf8') || '{}');
const transcriptPath = input.agent_transcript_path ?? input.transcript_path;
if (!transcriptPath || !existsSync(transcriptPath)) process.exit(0);

const result = check(readFileSync(transcriptPath, 'utf8'), { root: input.cwd });

const dataDir = process.env.CLAUDE_PLUGIN_DATA;
if (dataDir) {
  mkdirSync(dataDir, { recursive: true });
  appendFileSync(join(dataDir, 'ledger.jsonl'), JSON.stringify({
    at: new Date().toISOString(),
    event: input.hook_event_name,
    session: input.session_id,
    agent: input.agent_id ?? null,
    verdict: result.verdict,
    coverage: result.coverage,
    missing: result.missing,
    claims: result.claims,
  }) + '\n');
}

if (result.verdict !== 'OVERCLAIM' && result.verdict !== 'INCOMPLETE') process.exit(0);

const message = summarize(result);
if (process.env.CLAIMCHECK_MODE === 'block' && result.verdict === 'OVERCLAIM' && !input.stop_hook_active) {
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason: `${message} Read the missing files, or correct the claim, before stopping.`,
  }));
} else {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: input.hook_event_name ?? 'Stop', additionalContext: message },
  }));
}
