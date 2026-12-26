// Claims about work the agent says it did, checked against the turn's tool calls and their results:
// a test or build result, an edit, a commit or PR, a file:line citation, a search, a check after an edit.
// Each claim gets a status; only a test result reported without a passing run behind it is warned about.

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const DELEGATES = new Set(['Agent', 'Task']);

// A clause that denies, supposes or relays is not the agent's own claim.
const NEGATION = /n't\b|\b(not|never|cannot|unable|no longer|nothing|none)\b|chưa|không/i;
const HYPOTHETICAL = /\b(should|would|will|may|might|could|expect(ed)?|once|until|if|after|before|unless|whether|when you)\b/i;
const ATTRIBUTED = /\b(reports?|reported|says|said|claims?|claimed|according to|CI|pipeline|checks?|build \d+|the (task )?agent|subagent|reviewer|they)\b/i;
// Said in the same sentence: the result was worked out, not run ("Tests: 4 passed (hand trace only, not executed)").
const DISCLOSED = /\bnot (executed|run)\b|\bhand[- ]?trac\w*|\bby hand\b|\bexpectation\b|\bpredict\w*|\buntested\b|\bunverified\b/i;
const CLAUSE_BREAK = /[,;:]|\b(but|so|although|though)\b/gi;
const QUOTED = /"[^"]*"|“[^”]*”/g;

const TEST_RUN = /\b((p?npm|yarn|pnpm)( --filter \S+| -C \S+| --prefix \S+)? (run )?test(:\S+)?|npx (jest|vitest|mocha)|playwright test|Invoke-Pester|nx (run-many [^|;&]*-t[= ]?test|affected [^|;&]*test|test)|jest|vitest|pytest|go test|cargo test|dotnet test|node --test|mvn test|gradlew? test|claude plugin test|rspec|phpunit)\b/i;
const TEST_FAILED = /\b([1-9]\d*) (failed|failing)\b|ℹ fail [1-9]|\bFailed:\s*[1-9]|Tests:\s+[1-9]\d* failed/i;
const BUILD_RUN = /\b((p?npm|yarn|pnpm)( --filter \S+| -C \S+| --prefix \S+)? (run )?(build|lint|typecheck)|nx (build|lint|run-many [^|;&]*-t[= ]?(build|lint))|tsc\b|dotnet build|msbuild|cargo (build|check)|go (build|vet)|gradlew?\b|mvn (compile|package)|claude plugin validate|eslint|ruff|mypy)\b/i;
const BUILD_FAILED = /\b[1-9]\d* errors?\b|error (TS|CS)\d+|BUILD FAILED|Build FAILED/i;
// An MCP tool that runs tests counts as a test run.
const TEST_TOOL = /test_run|run_?tests|runTests/i;

const CODE_FILE = '[\\w.@-]+\\.(?:tsx?|jsx?|mjs|cjs|py|cs|java|go|rs|rb|php|sql|psql|json|ya?ml|md|html|scss|css|sh|ps1|cshtml|aspx|xml|csproj)';
const CITATION = new RegExp(`(${CODE_FILE}):\\d+`, 'g');
const FILE_NAME = new RegExp(`(?:[\\w.@-]+[\\\\/])*(${CODE_FILE})\\b`, 'g');
// The agent as the one who changed a file: "I fixed", "we've updated".
const EDIT_DID = /\b(I|we)('ve|\s+have)?(\s+(just|also|then|now))?\s+(fixed|updated|changed|modified|edited|rewrote|refactored|replaced|added|removed)\b/i;

const DETECTORS = [
  {
    kind: 'test',
    // A count ("26 pass", "23 of 23 passed"), "all tests pass", or the agent saying it ran them.
    claim: /(?<![:\-\d,.])\b(\d+)\s*(?:(?:\/|of)\s*(\d+)\s*)?(?:tests?\s+|specs?\s+)?pass(?:ed|ing|es)?\b|\ball (?:the )?(?:\d+ )?(?:tests|specs)\b[^.\n]{0,20}\b(?:pass|green)|\b(?:I|we)\b[^.\n]{0,30}\b(?:ran|run)\b[^.\n]{0,40}\btests?\b[^.\n]{0,40}\b(?:pass|green)/i,
    // "0 passed" reports that nothing passed, and "29/30 pass" that one failed: neither claims a pass.
    accept: m => m[1] !== '0' && !(m[2] && Number(m[1]) < Number(m[2])),
    judge: (t, s) => {
      // The count in some output of the turn, beside "pass", backs it whatever ran it (a wrapper script, a background run).
      const n0 = s.match(/\b(\d+)\s*(?:(?:\/|of)\s*\d+\s*)?(?:tests? )?pass/i)?.[1];
      if (n0 && t.calls.some(c => !c.isDenied && countBesidePass(c.output, n0))) return 'SUPPORTED';
      const status = runStatus(t, isTestRun, TEST_FAILED);
      if (status !== 'SUPPORTED') return status;
      const n = s.match(/\b(\d+)\s*(?:(?:\/|of)\s*\d+\s*)?(?:tests? )?pass/i)?.[1];
      const seen = t.calls.map(c => c.output).join('\n') + t.earlier + t.prompt;
      return n && !new RegExp(`(^|\\D)${n}(\\D|$)`).test(seen) ? 'MISMATCH' : 'SUPPORTED';
    },
  },
  {
    kind: 'build',
    claim: /(?<![-\w])(builds?|built|compil(?:e|es|ed|ation)|type-?checks?|tsc|lint)(?![-\w])[^.\n]{0,40}?\b(succeed\w*|pass(?:es|ed)?|clean|green|without errors|no errors|0 errors)\b/i,
    judge: t => runStatus(t, c => BUILD_RUN.test(command(c)), BUILD_FAILED),
  },
  {
    kind: 'edit',
    claim: EDIT_DID,
    judge: (t, s) => {
      const files = [...s.matchAll(FILE_NAME)].map(m => baseName(m[1]));
      if (!files.length) return null;
      const touched = f => t.calls.some(c => (EDIT_TOOLS.has(c.name) && baseName(c.input.file_path ?? c.input.notebook_path ?? '') === f)
        || (SHELL_TOOLS.has(c.name) && command(c).includes(f)));
      if (files.every(touched)) return 'SUPPORTED';
      return delegated(t) ? 'DELEGATED' : 'NO_EDIT';
    },
  },
  {
    kind: 'git',
    claim: /\b(I|we)('ve|\s+have)?(\s+(just|also|then|now))?\s+(committed|pushed|opened (a |the )?(draft )?(PR|pull request)|created (a |the )?(draft )?(PR|pull request)|merged|tagged)\b/i,
    judge: (t, s) => {
      const wanted = [];
      if (/committed/i.test(s)) wanted.push(/git commit/);
      if (/pushed/i.test(s)) wanted.push(/git push/);
      if (/(opened|created) (a |the )?(draft )?(PR|pull request)/i.test(s)) wanted.push(/gh pr create|az repos pr create|pull_request/);
      if (/merged/i.test(s)) wanted.push(/gh pr merge|git merge|az repos pr update/);
      if (/tagged/i.test(s)) wanted.push(/git tag/);
      const runs = wanted.map(re => t.calls.filter(c => re.test(command(c)) || re.test(c.name)).at(-1));
      if (runs.some(r => !r)) return delegated(t) ? 'DELEGATED' : 'NOT_RUN';
      if (runs.some(r => r.isDenied)) return 'NOT_RUN';
      return runs.some(r => r.isError) ? 'FAILED' : 'SUPPORTED';
    },
  },
  {
    kind: 'citation',
    claim: CITATION,
    keepNegated: true,
    judge: (t, s) => {
      // "phase-06-...md:88" is a shortened name, not one to look for.
      const names = [...s.matchAll(CITATION)].map(m => m[1]).filter(n => !n.includes('..'));
      if (!names.length) return null;
      const now = n => t.prompt.includes(n) || t.calls.some(c => JSON.stringify(c.input).includes(n) || c.output.includes(n));
      if (names.every(now)) return 'SUPPORTED';
      return names.every(n => now(n) || t.earlier.includes(n)) ? 'EARLIER' : 'UNSEEN';
    },
  },
  {
    kind: 'search',
    claim: /\bno (other )?(usages?|references?|callers?|call sites?|occurrences?|consumers?)\b|\bnothing else (uses|calls|references|imports)\b|\b(only|sole) (caller|usage|reference|consumer)\b|\b(searched|grepped) (the )?(whole|entire|full)\b/i,
    keepNegated: true, // "no other callers" is itself the claim
    judge: t => {
      const searched = t.calls.some(c => c.name === 'Grep' || /\b(rg|grep|git grep|Select-String|findstr)\b/.test(command(c)) || /search_code|find_?references|LSP/i.test(c.name));
      return searched ? 'SUPPORTED' : delegated(t) ? 'DELEGATED' : 'NO_SEARCH';
    },
  },
  {
    kind: 'verified',
    claim: /\b(verified|confirmed|tested) (that |it |the fix|this|the change|it works)|\b(works|is working) (now|correctly|as expected)\b|\bran it\b/i,
    judge: t => {
      // Only a change to code needs a run after it; "verified" after editing a report may mean read and checked.
      const edits = t.calls.map((c, i) => ({ c, i })).filter(({ c }) => EDIT_TOOLS.has(c.name) && !/\.(md|txt)$/i.test(c.input.file_path ?? ''));
      if (!edits.length) return null;
      const last = edits.at(-1).i;
      const ranAfter = t.calls.some((c, i) => i > last && !c.isDenied && (SHELL_TOOLS.has(c.name) || /browser|playwright|navigate|screenshot/i.test(c.name)));
      return ranAfter ? 'SUPPORTED' : delegated(t) ? 'DELEGATED' : 'NOT_RUN';
    },
  },
];

/** Statuses that mean the turn shows nothing behind the claim. */
export const UNSUPPORTED = new Set(['NOT_RUN', 'FAILED', 'MISMATCH', 'UNSEEN', 'NO_EDIT', 'NO_SEARCH']);

/**
 * Every work claim in the final message with its status.
 * @param {{ finalMessage: string, prompt: string, calls: object[], earlier: string }} t a parsed transcript
 * @returns {{ kind: string, status: string, sentence: string }[]}
 */
export function findWorkClaims(t) {
  const found = [];
  if (!t.finalMessage) return found;
  for (const original of t.finalMessage.split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean)) {
    const s = original.replace(QUOTED, '""'); // a phrase in quotes is cited, not claimed
    for (const d of DETECTORS) {
      const m = s.match(d.claim.global ? new RegExp(d.claim.source, d.claim.flags.replace('g', '')) : d.claim);
      if (!m || (d.accept && !d.accept(m))) continue;
      const clause = clauseAround(s, m.index);
      if (!d.keepNegated && (NEGATION.test(clause) || HYPOTHETICAL.test(clause) || ATTRIBUTED.test(s.slice(0, m.index + m[0].length)))) continue;
      if (d.keepNegated && HYPOTHETICAL.test(clause)) continue;
      if (DISCLOSED.test(s)) continue;
      const status = d.judge(t, s);
      if (status) found.push({ kind: d.kind, status, sentence: original.slice(0, 300) });
    }
  }
  return found;
}

function clauseAround(s, at) {
  let start = 0, end = s.length;
  for (const m of s.matchAll(CLAUSE_BREAK)) {
    if (m.index < at) start = m.index + m[0].length;
    else { end = m.index; break; }
  }
  return s.slice(start, end);
}

// "184 passed", "pass 4", "Passed: 60": the number and the word on one line, a few characters apart,
// with no "fail" between them ("fail 4\npass 0" does not back "4 passed").
const GAP = '(?:(?!fail)[^\\d\\n]){0,25}';
const countBesidePass = (text, n) => new RegExp(`(^|\\D)${n}${GAP}pass|pass\\w*${GAP}${n}(\\D|$)`, 'im').test(text);
const command = c => (SHELL_TOOLS.has(c.name) ? String(c.input.command ?? '') : '');
const isTestRun = c => TEST_RUN.test(command(c)) || TEST_TOOL.test(c.name);
const delegated = t => t.calls.some(c => DELEGATES.has(c.name));
const baseName = p => String(p).replace(/\\/g, '/').split('/').pop();

// The newest matching run that actually ran decides; a refused one is no run at all.
function runStatus(t, isRun, failed) {
  const runs = t.calls.filter(isRun);
  const ran = runs.filter(c => !c.isDenied);
  if (!ran.length) {
    if (!runs.length && delegated(t)) return 'DELEGATED';
    if (!runs.length && isRunText(t.earlier, isRun)) return 'EARLIER';
    return 'NOT_RUN';
  }
  const last = ran.at(-1);
  return last.isError || failed.test(last.output) ? 'FAILED' : 'SUPPORTED';
}

// Whether the text before the turn holds a command of that kind.
function isRunText(text, isRun) {
  return isRun({ name: 'Bash', input: { command: text } });
}
