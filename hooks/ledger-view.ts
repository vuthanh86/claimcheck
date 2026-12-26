// Turns ledger.jsonl text into what the pane shows. Pure: no engine calls, so tests run it directly.
import type { LedgerRow } from '../types'

export const VERDICTS = ['OVERCLAIM', 'INCOMPLETE', 'OK', 'NO_SCOPE'] as const

/** Parses ledger lines; skips a line cut by a partial read or a write in progress. */
export function parseLedger(text: string): LedgerRow[] {
  const rows: LedgerRow[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line)
      if (typeof r.session === 'string' && typeof r.verdict === 'string') rows.push(r)
    } catch { /* partial line */ }
  }
  return rows
}

/** Verdict counts over the given rows, every verdict present (zero when unseen). */
export function countVerdicts(rows: LedgerRow[]): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(VERDICTS.map(v => [v, 0]))
  for (const r of rows) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1
  return counts
}

/** The row's time on this machine's clock, as HH:MM. */
export function localTime(at: string): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A path cut to its last two parts, enough to tell files apart on one line. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts.length > 2 ? parts.slice(-2).join('/') : parts.join('/')
}

/** One line for a row: time, verdict, coverage, who, and what was never opened. */
export function rowLine(r: LedgerRow): string {
  const time = localTime(r.at)
  const cov = r.coverage == null ? '' : ` ${Math.round(r.coverage * 100)}%`
  const who = r.agent ? ` subagent ${r.agent.slice(0, 8)}` : ''
  const shown = r.missing.slice(0, 3).map(shortPath).join(', ')
  const more = r.missing.length > 3 ? ` +${r.missing.length - 3}` : ''
  const missing = r.missing.length ? ` · not opened: ${shown}${more}` : ''
  const work = (r.workClaims ?? []).map(c => ` · ${c.kind} ${c.status}`).join('')
  return `${time} ${r.verdict}${cov}${who}${missing}${work}`
}
