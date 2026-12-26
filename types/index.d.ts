/** One row of ledger.jsonl, as hooks/stop-check.js writes it. */
export type LedgerRow = {
  at: string
  event: string
  session: string
  agent: string | null
  verdict: string
  coverage: number | null
  missing: string[]
  claims: string[]
  warned: boolean
}

/** What the pane draws from: the newest ledger rows and the session it runs in. */
export type LedgerState = { session: string | null; rows: LedgerRow[] }

declare module 'claude-code' {
  interface PluginState {
    claimcheck: { ledger: Shaped<LedgerState> }
  }
}
