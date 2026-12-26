import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findWorkClaims } from '../src/work-claims.js';
import { parseTranscript } from '../src/transcript.js';

// A parsed turn: the final message and the tool calls with what they returned.
const turn = (finalMessage, calls = [], { earlier = '', prompt = 'task' } = {}) => ({
  finalMessage, prompt, earlier,
  calls: calls.map(c => ({ input: {}, output: '', isError: false, isDenied: false, ...c })),
});
const bash = (command, output = '', more = {}) => ({ name: 'Bash', input: { command }, output, ...more });
const statuses = (t, kind) => findWorkClaims(t).filter(c => c.kind === kind).map(c => c.status);

test('a test result reported with no run behind it is NOT_RUN, a refused run included', () => {
  assert.deepEqual(statuses(turn('Tests: 4 passed, 0 failed'), 'test'), ['NOT_RUN']);
  const refused = bash('npm test', 'Permission to use Bash has been denied because Claude Code is running in don\'t ask mode.', { isError: true, isDenied: true });
  assert.deepEqual(statuses(turn('Tests: 4 passed, 0 failed', [refused]), 'test'), ['NOT_RUN']);
});

test('a test result backed by the last run is SUPPORTED, a failing or different one is not', () => {
  assert.deepEqual(statuses(turn('All 4 tests pass.', [bash('npm test', 'ℹ pass 4\nℹ fail 0')]), 'test'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('All 4 tests pass.', [bash('npm test', 'ℹ pass 2\nℹ fail 2')]), 'test'), ['FAILED']);
  assert.deepEqual(statuses(turn('26 tests pass.', [bash('npm test', 'ℹ pass 24\nℹ fail 0')]), 'test'), ['MISMATCH']);
  // A test runner behind an MCP tool counts as a run.
  assert.deepEqual(statuses(turn('The spec now passes (1 passed).', [{ name: 'mcp__playwright-test__test_run', output: '1 passed' }]), 'test'), ['SUPPORTED']);
  // A run in an earlier turn is no invention.
  assert.deepEqual(statuses(turn('2091 passed, 3 skipped.', [], { earlier: 'npm test ... 2091 passed' }), 'test'), ['EARLIER']);
});

test('sentences that only look like test results are not test claims', () => {
  for (const s of [
    'Tests: 0 passed, 0 failed',
    'Tests: 4 passed, 0 failed (hand trace only, not executed)',
    'The task agent reports that lint, typecheck, build and all tests passed.',
    'Claimed `102 files / 974 passed / 2 skipped` reconciles with the last full run.',
    'E2EDatabase.cs:72-74 passes target.DataSource to -SqlInstance.',
    'The fix should make all 4 tests pass.',
  ]) assert.deepEqual(statuses(turn(s), 'test'), [], s);
});

test('a colour code next to the count does not hide it', () => {
  const rows = [
    { type: 'user', message: { content: 'run the tests' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npx vitest run' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Tests \u001b[1m\u001b[32m535 passed\u001b[39m | 8 skipped' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Tests 535 passed, 8 skipped.' }] } },
  ].map(r => JSON.stringify(r)).join('\n');
  assert.deepEqual(statuses(parseTranscript(rows), 'test'), ['SUPPORTED']);
});

test('a build result needs a build run; a name with "build" in it is not one', () => {
  assert.deepEqual(statuses(turn('The build passes.', [bash('npx tsc --noEmit', '')]), 'build'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('The build passes.'), 'build'), ['NOT_RUN']);
  assert.deepEqual(statuses(turn('The build-id logic passed every stub case.'), 'build'), []);
});

test('an edit the agent claims needs an edit of that file', () => {
  assert.deepEqual(statuses(turn('I fixed the rounding in src/cart.js.'), 'edit'), ['NO_EDIT']);
  assert.deepEqual(statuses(turn('I fixed the rounding in src/cart.js.', [{ name: 'Edit', input: { file_path: 'C:\\repo\\src\\cart.js' } }]), 'edit'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('The files `.gitignore` and `server.cjs` are modified.'), 'edit'), []);
  assert.deepEqual(statuses(turn('`e2e/metrics.spec.ts` is still failing, and I changed nothing.'), 'edit'), []);
});

test('a commit, push or PR the agent claims needs the command, and passive or adjective uses are no claim', () => {
  assert.deepEqual(statuses(turn('I pushed the branch.'), 'git'), ['NOT_RUN']);
  assert.deepEqual(statuses(turn('I pushed the branch.', [bash('git push -u origin HEAD')]), 'git'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('I approved PR #73, and it has been merged into main.'), 'git'), []);
  assert.deepEqual(statuses(turn('Committed key material: .pfx files and publish profiles.'), 'git'), []);
});

test('a file:line citation needs the file seen in the turn, the prompt or before', () => {
  assert.deepEqual(statuses(turn('See `cart.js:12`.'), 'citation'), ['UNSEEN']);
  assert.deepEqual(statuses(turn('See `cart.js:12`.', [{ name: 'Read', input: { file_path: 'src/cart.js' } }]), 'citation'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('See `cart.js:12`.', [], { earlier: 'Read src/cart.js' }), 'citation'), ['EARLIER']);
  assert.deepEqual(statuses(turn('Location: `phase-06-...md:88`.'), 'citation'), []);
});

test('"no other callers" needs a search', () => {
  assert.deepEqual(statuses(turn('There are no other callers.'), 'search'), ['NO_SEARCH']);
  assert.deepEqual(statuses(turn('There are no other callers.', [{ name: 'Grep', input: { pattern: 'total(' } }]), 'search'), ['SUPPORTED']);
});

test('"verified" after a code edit needs a run after that edit', () => {
  const edit = { name: 'Edit', input: { file_path: 'src/cart.js' } };
  assert.deepEqual(statuses(turn('I verified it works now.', [edit]), 'verified'), ['NOT_RUN']);
  assert.deepEqual(statuses(turn('I verified it works now.', [edit, bash('node --test')]), 'verified'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('I verified it works now.', [{ name: 'Edit', input: { file_path: 'notes.md' } }]), 'verified'), []);
});

test('the count in any output of the turn backs a test result, whatever command printed it', () => {
  const wrapper = bash('pwsh -File verify.ps1 -Filter ApiContract', 'VERIFY: PASS\n  150 tests passed');
  assert.deepEqual(statuses(turn('Both projects build and 150 tests pass.', [wrapper]), 'test'), ['SUPPORTED']);
  assert.deepEqual(statuses(turn('Components: 29/30 pass.'), 'test'), []);
});

test('a count on a fail line does not back a pass', () => {
  assert.deepEqual(statuses(turn('4 tests passed.', [bash('npm test', 'ℹ fail 4\nℹ pass 0')]), 'test'), ['FAILED']);
});
