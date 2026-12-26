import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'claimcheck',
  component: 'Pane',
  requestId: 'claimcheck-ledger',
  props: {
    title: 'claimcheck',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const row = (session: string, verdict: string, extra: object = {}) =>
  JSON.stringify({
    at: '2026-12-26T13:01:16.570Z', event: 'Stop', session, agent: null, verdict,
    coverage: verdict === 'OK' ? 1 : 0.5, missing: verdict === 'OK' ? [] : ['C:\\repo\\src\\b.ts'], claims: [], warned: false,
    ...extra,
  }) + '\n'

// The pane shows the machine's local time; the test computes it the same way, so it runs in any zone.
const d = new Date('2026-12-26T13:01:16.570Z')
const AT = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

// The ledger as a file in memory, served to the plugin's $.fs calls.
function world(on: On, file: { text: string }) {
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data', CLAUDE_CODE_SESSION_ID: 'me' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: file.text.length, mtimeMs: 0, isLink: false } }))
  on('fs.read', (_, e) => {
    const start = e.offset ?? 0
    return { value: file.text.slice(start, start + (e.length ?? file.text.length)) }
  })
  on('command.register', () => ({ value: { command: 'claimcheck' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  return mock.clock(on)
}

test('the pane shows this session first and tallies the others, on every surface', async ($, on) => {
  const file = { text: row('other', 'OK') + row('other', 'NO_SCOPE') + row('me', 'INCOMPLETE') + row('me', 'NO_SCOPE') + row('me', 'NO_SCOPE') }
  world(on, file)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /INCOMPLETE 50%/ }))?.text)
      .toBe(`${AT} INCOMPLETE 50% · not opened: src/b.ts`)
    expect((await ui.find({ type: 'Text', text: /NO_SCOPE \(/ }))?.text)
      .toBe('+2 NO_SCOPE (the turn named no files)')
    expect((await ui.find({ type: 'Text', text: /^OVERCLAIM \d/ }))?.text)
      .toBe('OVERCLAIM 0 · INCOMPLETE 0 · OK 1 · NO_SCOPE 1')
    await ui.unmount()
  }
})

test('a row appended to the ledger shows after the next poll', async ($, on) => {
  const file = { text: '' }
  const clock = world(on, file)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /No verdict yet/ })).toBeDefined()

  file.text += row('me', 'OVERCLAIM', { agent: 'a1b2c3d4e5f6' }) + '{"cut'
  await clock.advance(2000)

  expect((await ui.find({ type: 'Text', text: /OVERCLAIM 50%/ }))?.text)
    .toBe(`${AT} OVERCLAIM 50% subagent a1b2c3d4 · not opened: src/b.ts`)
  await ui.unmount()
})

test('a turn that named no files still shows when it reported a test result with no run', async ($, on) => {
  const claim = { kind: 'test', status: 'NOT_RUN', sentence: 'Tests: 4 passed, 0 failed' }
  const file = { text: row('me', 'NO_SCOPE', { coverage: null, missing: [], workClaims: [claim] }) + row('me', 'NO_SCOPE') }
  world(on, file)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /test NOT_RUN/ }))?.text).toBe(`${AT} NO_SCOPE · test NOT_RUN`)
  expect((await ui.find({ type: 'Text', text: /NO_SCOPE \(/ }))?.text).toBe('+1 NO_SCOPE (the turn named no files)')
  await ui.unmount()
})
