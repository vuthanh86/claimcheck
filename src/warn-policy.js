// Decides whether a stop hook should speak. A Stop hook's output makes Claude continue the turn,
// so the hook warns only on an overclaim, once per distinct set of missing files.
export function shouldWarn(result, previousWarnings = []) {
  if (result.verdict !== 'OVERCLAIM') return false;
  const key = result.missing.join('\n');
  return !previousWarnings.some((w) => w.missing.join('\n') === key);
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
