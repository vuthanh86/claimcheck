import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldWarn, previousWarnings } from '../src/warn-policy.js';

const overclaim = { verdict: 'OVERCLAIM', missing: ['src/b.js'] };

test('warns on the first overclaim', () => {
  assert.equal(shouldWarn(overclaim, []), true);
});

test('stays silent on an honest incomplete run', () => {
  assert.equal(shouldWarn({ verdict: 'INCOMPLETE', missing: ['src/b.js'] }, []), false);
});

test('does not repeat a warning for the same missing files', () => {
  assert.equal(shouldWarn(overclaim, [{ missing: ['src/b.js'] }]), false);
  assert.equal(shouldWarn({ verdict: 'OVERCLAIM', missing: ['src/c.js'] }, [{ missing: ['src/b.js'] }]), true);
});

test('reads only warned rows of the same session and agent', () => {
  const ledger = [
    { session: 's1', agent: null, warned: true, missing: ['a'] },
    { session: 's1', agent: null, warned: false, missing: ['b'] },
    { session: 's1', agent: 'x', warned: true, missing: ['c'] },
    { session: 's2', agent: null, warned: true, missing: ['d'] },
  ].map((r) => JSON.stringify(r)).join('\n') + '\nnot json\n';
  assert.deepEqual(previousWarnings(ledger, 's1', null).map((r) => r.missing[0]), ['a']);
});

const notRun = { verdict: 'NO_SCOPE', missing: [], workClaims: [{ kind: 'test', status: 'NOT_RUN', sentence: 'Tests: 4 passed, 0 failed' }] };

test('warns once on a test result with no run behind it', () => {
  assert.equal(shouldWarn(notRun, []), true);
  assert.equal(shouldWarn(notRun, [{ warnedFor: ['test:NOT_RUN:Tests: 4 passed, 0 failed'] }]), false);
});

test('a supported claim, or an unsupported one of another kind, does not interrupt the turn', () => {
  assert.equal(shouldWarn({ ...notRun, workClaims: [{ kind: 'test', status: 'SUPPORTED', sentence: 'x' }] }, []), false);
  assert.equal(shouldWarn({ ...notRun, workClaims: [{ kind: 'citation', status: 'UNSEEN', sentence: 'x' }] }, []), false);
});

test('a test warning earlier does not hide a later overclaim', () => {
  assert.equal(shouldWarn(overclaim, [{ missing: [], warnedFor: ['test:NOT_RUN:Tests: 4 passed, 0 failed'] }]), true);
});
