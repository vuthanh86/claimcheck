// Decides what a stop hook should say. A Stop hook's output makes Claude continue the turn, so the
// hook speaks only on an overclaim of file coverage, or on a test result reported with no passing
// run behind it, and says each one once per session or subagent.

// The work claim worth interrupting a turn for: a test result a person or a script would act on.
// The other kinds are recorded in the ledger; on real transcripts their flags were mostly checker mistakes.
const WARN_KINDS = new Set(['test']);
const WARN_STATUSES = new Set(['NOT_RUN', 'FAILED']);

/** One key per thing the result could warn about. */
export function warnKeys(result) {
  const keys = [];
  if (result.verdict === 'OVERCLAIM') keys.push(`overclaim:${result.missing.join('\n')}`);
  for (const c of result.workClaims ?? []) {
    if (WARN_KINDS.has(c.kind) && WARN_STATUSES.has(c.status)) keys.push(`${c.kind}:${c.status}:${c.sentence}`);
  }
  return keys;
}

/** The keys of this result not warned about before. */
export function newWarnKeys(result, previousWarnings = []) {
  const said = new Set(previousWarnings.flatMap((w) => w.warnedFor ?? [`overclaim:${(w.missing ?? []).join('\n')}`]));
  return warnKeys(result).filter((k) => !said.has(k));
}

export function shouldWarn(result, previousWarnings = []) {
  return newWarnKeys(result, previousWarnings).length > 0;
}

// Ledger rows of this session and agent that carried a warning.
export function previousWarnings(ledgerText, session, agent) {
  return ledgerText.split('\n').flatMap((line) => {
    try {
      const row = JSON.parse(line);
      return row.warned && row.session === session && row.agent === agent ? [row] : [];
    } catch {
      return [];
    }
  });
}
