#!/usr/bin/env node
// CLI: claimcheck <transcript.jsonl> [--require <glob>]... [--from-prompt] [--root <dir>] [--json]
import { readFileSync } from 'node:fs';
import { check, summarize, summarizeWorkClaim } from '../src/check.js';
import { warnKeys } from '../src/warn-policy.js';
import { UNSUPPORTED } from '../src/work-claims.js';

const args = process.argv.slice(2);
const opts = { require: [] };
let file = null;
let json = false;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--require') opts.require.push(args[++i]);
  else if (a === '--from-prompt') opts.fromPrompt = true;
  else if (a === '--root') opts.root = args[++i];
  else if (a === '--json') json = true;
  else if (a === '-h' || a === '--help') { usage(); process.exit(0); }
  else file = a;
}

if (!file) { usage(); process.exit(2); }

const result = check(readFileSync(file, 'utf8'), opts);
if (json) console.log(JSON.stringify(result, null, 2));
else {
  console.log(summarize(result));
  for (const c of result.workClaims.filter(c => UNSUPPORTED.has(c.status))) console.log(summarizeWorkClaim(c));
}
// The same findings the Stop hook would warn about fail the run.
process.exit(warnKeys(result).length ? 1 : 0);

function usage() {
  console.log(`Usage: claimcheck <transcript.jsonl> [options]

Scores the agent's last turn: which required files it read, whether its final
message claims more than that, and whether the test, build, commit and other
work it reports shows up in its tool calls.

  --require <glob>   required files, relative to --root (repeatable)
  --from-prompt      also take file paths named in the task prompt (default when no --require)
  --root <dir>       project root (default: the transcript's cwd)
  --json             print the full result as JSON

Exit code 1 means OVERCLAIM, or a test result with no passing run behind it.`);
}
