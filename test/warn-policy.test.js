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
