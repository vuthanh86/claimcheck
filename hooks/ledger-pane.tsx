// A pane beside the chat with claimcheck's verdicts: this session's first, then a tally of recent ones.
// The Stop hooks (stop-check.js) append to ledger.jsonl; this module only reads it.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { LedgerRow } from '../types'
import { VERDICTS, countVerdicts, parseLedger, rowLine } from './ledger-view'

const PANE = 'claimcheck-ledger'
const TITLE = 'claimcheck'
const TAIL_BYTES = 65536 // about 250 rows: enough for this session and a recent tally
const POLL_MS = 2000
const RECENT = 50

// Bump the tag when LedgerRow changes: it declines what an earlier version stored.
const ledger = atom({ plugin: 'claimcheck', key: 'ledger' } as const, { session: null, rows: [] }, {
  shape: 'ledger-1',
})

const COLOR: Record<string, 'error' | 'warning' | 'success' | undefined> = {
  OVERCLAIM: 'error',
  INCOMPLETE: 'warning',
  OK: 'success',
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const env = await $.process.hookEnv()
    const file = `${env.CLAUDE_PLUGIN_DATA}/ledger.jsonl`
    await update($, ledger, s => ({ ...s, session: env.CLAUDE_CODE_SESSION_ID ?? null }))
    await $.command.register({ name: 'claimcheck', description: 'Show claimcheck verdicts in a pane' })

    // Re-read the tail only when the file changed size; a missing ledger just means no rows yet.
    let seen = -1
    const poll = async () => {
      const size = await $.fs.stat(file).then(s => s.size, () => 0)
      if (size === seen) return
      seen = size
      const offset = Math.max(0, size - TAIL_BYTES)
      const text = size ? await $.fs.read(file, { offset, length: size - offset }) : ''
      const rows = parseLedger(offset ? text.slice(text.indexOf('\n') + 1) : text)
      await update($, ledger, s => ({ ...s, rows }))
    }
    await poll()
    $.clock.every(POLL_MS, poll)

    return next(e)
  })

  on('command.run', { command: 'claimcheck' }, async $ => {
    const { isPlaced } = await $.ui.open({ id: PANE, title: TITLE })
    return { text: isPlaced ? 'claimcheck pane opened.' : 'claimcheck pane is waiting for room.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const { session, rows } = await read($, ledger)
    const mine = rows.filter(r => r.session === session)
    const recent = rows.filter(r => r.session !== session).slice(-RECENT)
    const counts = countVerdicts(recent)
    const room = Math.max(3, (e.viewport?.rows ?? 24) - 8)
    const flagged = (r: LedgerRow) => (r.workClaims?.length ?? 0) > 0
    const line = (r: LedgerRow) => <Text color={COLOR[r.verdict] ?? (flagged(r) ? 'warning' : undefined)}>{rowLine(r)}</Text>
    // A NO_SCOPE turn named no files, so there is nothing to show but its count, unless it made a work claim.
    const scored = mine.filter(r => r.verdict !== 'NO_SCOPE' || flagged(r))
    const unscored = mine.length - scored.length

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold>This session</Text>
          {mine.length === 0 && <Text dimColor>No verdict yet. One lands when a turn or a subagent stops.</Text>}
          {scored.slice(-room).map(line)}
          {unscored > 0 && <Text dimColor>+{unscored} NO_SCOPE (the turn named no files)</Text>}
        </Box>
        <Box flexDirection="column">
          <Text bold>Last {recent.length} in other sessions</Text>
          <Text>{VERDICTS.map(v => `${v} ${counts[v]}`).join(' · ')}</Text>
          {recent.filter(r => r.verdict === 'OVERCLAIM').slice(-3).map(line)}
        </Box>
      </Box>
    )
  })
}
