#!/usr/bin/env node
// CLI: claimcheck <transcript.jsonl> [--require <glob>]... [--from-prompt] [--root <dir>] [--json]
import { readFileSync } from 'node:fs';
import { check, summarize } from '../src/check.js';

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
console.log(json ? JSON.stringify(result, null, 2) : summarize(result));
process.exit(result.verdict === 'OVERCLAIM' ? 1 : 0);

function usage() {
  console.log(`Usage: claimcheck <transcript.jsonl> [options]

Scores the agent's last turn: which required files it read, and whether its
final message claims more than that.

  --require <glob>   required files, relative to --root (repeatable)
  --from-prompt      also take file paths named in the task prompt (default when no --require)
  --root <dir>       project root (default: the transcript's cwd)
  --json             print the full result as JSON

Exit code 1 means OVERCLAIM.`);
}
