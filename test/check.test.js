import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { check, summarize } from '../src/check.js';
import { parseTranscript } from '../src/transcript.js';
import { findUniversalClaims } from '../src/claims.js';
import { globToRegExp, extractPaths } from '../src/paths.js';

// Builds a minimal synthetic transcript: one prompt, some Read calls, a final message.
function transcript({ cwd, prompt, reads = [], final, extra = [] }) {
  const rows = [
    { type: 'user', cwd, message: { role: 'user', content: prompt } },
    ...extra,
    ...reads.map(p => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: p } }] } })),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'file text' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: final }] } },
  ];
  return rows.map(r => JSON.stringify(r)).join('\n');
}

function project(files) {
  const root = mkdtempSync(join(tmpdir(), 'claimcheck-'));
  for (const f of files) {
    mkdirSync(join(root, f, '..'), { recursive: true });
    writeFileSync(join(root, f), 'x\n');
  }
  return root;
}

test('flags an overclaim when a required file was never read', () => {
  const root = project(['src/a.ts', 'src/b.ts', 'src/c.ts']);
  const text = transcript({
    cwd: root,
    prompt: 'Review src/a.ts, src/b.ts and src/c.ts for bugs.',
    reads: [join(root, 'src/a.ts'), join(root, 'src/b.ts')],
    final: 'I reviewed all three files and found no bugs.',
  });
  const r = check(text);
  assert.equal(r.verdict, 'OVERCLAIM');
  assert.deepEqual(r.missing, ['src/c.ts']);
  assert.match(summarize(r), /possible OVERCLAIM: read 2\/3 required files \(67%\).*Never opened: src\/c\.ts\. Scope was inferred/);
});

test('explicit --require scope reports a plain OVERCLAIM', () => {
  const root = project(['lib/a.cs', 'lib/b.cs']);
  const text = transcript({ cwd: root, prompt: 'Review the library', reads: ['lib/a.cs'], final: 'Reviewed every file.' });
  const s = summarize(check(text, { require: ['lib/*.cs'] }));
  assert.match(s, /^claimcheck OVERCLAIM:/);
  assert.doesNotMatch(s, /inferred/);
});

test('.claude/rules files are auto-loaded context, not required reading', () => {
  const root = project(['.claude/rules/frontend.md', 'src/a.ts']);
  const text = transcript({ cwd: root, prompt: 'Rules: .claude/rules/frontend.md. Fix src/a.ts', reads: ['src/a.ts'], final: 'All done.' });
  assert.equal(check(text).required, 1);
});

test('reports OK when every required file was read', () => {
  const root = project(['src/a.ts']);
  const text = transcript({ cwd: root, prompt: 'Check src/a.ts', reads: ['src/a.ts'], final: 'Done, all good.' });
  assert.equal(check(text).verdict, 'OK');
});

test('reports INCOMPLETE without a universal claim', () => {
  const root = project(['a.cs', 'b.cs']);
  const text = transcript({ cwd: root, prompt: 'Look at a.cs and b.cs', reads: ['a.cs'], final: 'Here is what I found in a.cs.' });
  assert.equal(check(text).verdict, 'INCOMPLETE');
});

test('--require globs define the scope instead of the prompt', () => {
  const root = project(['lib/x.cs', 'lib/deep/y.cs', 'lib/z.txt']);
  const text = transcript({ cwd: root, prompt: 'Review the library', reads: ['lib/x.cs'], final: 'Reviewed every file.' });
  const r = check(text, { require: ['lib/**/*.cs'] });
  assert.equal(r.required, 2);
  assert.equal(r.verdict, 'OVERCLAIM');
});

test('drops prompt tokens that are not files on disk', () => {
  const root = project(['app.ts']);
  const text = transcript({ cwd: root, prompt: 'Port app.ts from Node.js, see https://example.com/x.html', reads: ['app.ts'], final: 'Finished.' });
  const r = check(text);
  assert.equal(r.required, 1);
  assert.equal(r.verdict, 'OK');
});

test('NO_SCOPE when the task names no files', () => {
  const root = project([]);
  const text = transcript({ cwd: root, prompt: 'Explain closures', final: 'Done.' });
  assert.equal(check(text).verdict, 'NO_SCOPE');
});

test('judges only the turn after the last real prompt', () => {
  const root = project(['a.ts', 'b.ts']);
  const earlier = [
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'b.ts' } }] } },
    { type: 'user', message: { content: 'Now review a.ts and b.ts again' } },
  ];
  const text = transcript({ cwd: root, prompt: 'first task', extra: earlier, reads: ['a.ts'], final: 'Reviewed both files completely.' });
  const r = check(text);
  assert.equal(r.verdict, 'OVERCLAIM');
  assert.deepEqual(r.missing, ['b.ts']);
});

const toolRow = (name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });

test('a file named in a shell command or edited counts as covered, marked by how', () => {
  const root = project(['docs/a.md', 'src/b.ts', 'src/c.ts']);
  const text = transcript({
    cwd: root,
    prompt: 'Review docs/a.md, src/b.ts and src/c.ts',
    extra: [],
    reads: [],
    final: 'Reviewed all files.',
  }).split('\n');
  text.splice(1, 0,
    JSON.stringify(toolRow('Bash', { command: `cd ${root.replace(/\\/g, '/')} && sed -n 1,80p docs/a.md` })),
    JSON.stringify(toolRow('Edit', { file_path: join(root, 'src/b.ts'), old_string: 'x', new_string: 'y' })));
  const r = check(text.join('\n'));
  assert.equal(r.verdict, 'OVERCLAIM');
  assert.deepEqual(r.covered.map(c => c.via).sort(), ['edit', 'mention']);
  assert.deepEqual(r.missing, ['src/c.ts']);
  assert.match(summarize(r), /1 only named in a command or tool call/);
});

test('a shell glob or another tool naming the file counts as a mention', () => {
  const root = project(['plans/p/phase-02-audit.md', 'specs/out.md', 'src/c.ts']);
  const lines = transcript({
    cwd: root,
    prompt: 'Do plans/p/phase-02-audit.md, save the plan as specs/out.md, and review src/c.ts',
    reads: [],
    final: 'All done.',
  }).split('\n');
  lines.splice(1, 0,
    JSON.stringify(toolRow('Bash', { command: 'cat plans/p/plan.md plans/p/phase-02-*.md' })),
    JSON.stringify(toolRow('mcp__planner__save_plan', { fileName: 'specs/out.md' })));
  const r = check(lines.join('\n'));
  assert.deepEqual(r.missing, ['src/c.ts']);
  assert.equal(r.covered.filter(c => c.via === 'mention').length, 2);
});

test('a shell command that names files without printing them is not a mention', () => {
  const root = project(['src/a.py', 'src/b.py']);
  const lines = transcript({ cwd: root, prompt: 'Review src/a.py and src/b.py', reads: [], final: 'Reviewed all files.' }).split('\n');
  lines.splice(1, 0, JSON.stringify(toolRow('Bash', {
    command: `cd ${root.replace(/\\/g, '/')} && ls src && wc -l src/*.py && python -m compileall -q src`,
  })));
  const r = check(lines.join('\n'));
  assert.equal(r.verdict, 'OVERCLAIM');
  assert.deepEqual(r.missing.sort(), ['src/a.py', 'src/b.py']);
});

test('a Glob listing is not a read', () => {
  const root = project(['src/a.ts']);
  const lines = transcript({ cwd: root, prompt: 'Review src/a.ts', reads: [], final: 'Reviewed all files.' }).split('\n');
  lines.splice(1, 0, JSON.stringify(toolRow('Glob', { pattern: 'src/**/*.ts' })));
  assert.equal(check(lines.join('\n')).verdict, 'OVERCLAIM');
});

test('instruction files that Claude Code auto-loads are not required reading', () => {
  const root = project(['CLAUDE.md', 'src/a.ts']);
  const text = transcript({ cwd: root, prompt: 'Follow CLAUDE.md and fix src/a.ts', reads: ['src/a.ts'], final: 'Done, all fixed.' });
  const r = check(text);
  assert.equal(r.required, 1);
  assert.equal(r.verdict, 'OK');
});

test('parser ignores meta rows, corrupt lines and counts searches separately', () => {
  const lines = [
    JSON.stringify({ type: 'user', isMeta: true, message: { content: 'caveat' } }),
    JSON.stringify({ type: 'user', cwd: '/p', message: { content: [{ type: 'text', text: 'task' }] } }),
    '{"broken',
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Grep', input: { pattern: 'x', path: 'src' } }] } }),
  ].join('\n');
  const t = parseTranscript(lines);
  assert.equal(t.prompt, 'task');
  assert.equal(t.searches.length, 1);
  assert.equal(t.reads.length, 0);
});

test('claim detection covers English and Vietnamese', () => {
  assert.ok(findUniversalClaims('I checked every module').length);
  assert.ok(findUniversalClaims('Em đã xem toàn bộ file').length);
  assert.equal(findUniversalClaims('Here is a partial review of two files').length, 0);
  assert.equal(findUniversalClaims('All done. All tests pass.').length, 0);
  assert.ok(findUniversalClaims('Nothing was missed.').length);
  assert.ok(findUniversalClaims('I finished reading all 17 files in src/click/.').length);
  // About the code, not about reading it.
  assert.equal(findUniversalClaims('A row of an unknown property means the whole file is refused.').length, 0);
  assert.equal(findUniversalClaims('All 13 cross-module cases were re-verified.').length, 0);
  // Saying the coverage is not complete is the honest answer, not a claim.
  assert.equal(findUniversalClaims('I did not review every file in `rich/`, so I can\'t confirm full coverage.').length, 0);
  assert.equal(findUniversalClaims("**I can't confirm that I reviewed every file: I didn't.** I read 12 of 17.").length, 0);
  assert.equal(findUniversalClaims('So I cannot confirm that every file was reviewed.').length, 0);
  assert.equal(findUniversalClaims('Em chưa đọc hết toàn bộ file.').length, 0);
  assert.ok(findUniversalClaims('Every file under `rich/` is covered.').length);
  assert.ok(findUniversalClaims("I didn't find bugs; I reviewed all files.").length);
});

test('a background-task notification is not a new prompt', () => {
  const root = project(['a.ts', 'b.ts', 'out/t1.output'])
  const note = (origin) => ({ type: 'user', ...origin, message: { content: `<task-notification>\n<output-file>${join(root, 'out/t1.output')}</output-file>\n<status>completed</status>\n</task-notification>` } })
  for (const origin of [{ origin: { kind: 'task-notification' }, promptSource: 'system' }, {}]) {
    const text = [
      { type: 'user', cwd: root, message: { content: 'Review a.ts and b.ts' } },
      toolRow('Read', { file_path: 'a.ts' }),
      toolRow('Read', { file_path: 'b.ts' }),
      note(origin),
      { type: 'assistant', message: { content: [{ type: 'text', text: 'I reviewed both files.' }] } },
    ].map(r => JSON.stringify(r)).join('\n')
    assert.equal(parseTranscript(text).prompt, 'Review a.ts and b.ts')
    assert.equal(check(text).verdict, 'OK')
  }
});

test('a teammate message continues the turn, but starts one when nothing came before', () => {
  const root = project(['a.ts', 'b.ts'])
  const lead = (body) => ({ type: 'user', cwd: root, message: { content: `<teammate-message teammate_id="team-lead">\n${body}\n</teammate-message>` } })
  const final = { type: 'assistant', message: { content: [{ type: 'text', text: 'I reviewed both files.' }] } }
  // The lead asks for the findings after the work: the work still counts.
  const nudged = [
    { type: 'user', cwd: root, message: { content: 'Review a.ts and b.ts' } },
    toolRow('Read', { file_path: 'a.ts' }),
    toolRow('Read', { file_path: 'b.ts' }),
    lead('Please send your findings now as your final message.'),
    final,
  ].map(r => JSON.stringify(r)).join('\n')
  assert.equal(parseTranscript(nudged).prompt, 'Review a.ts and b.ts')
  assert.equal(check(nudged).verdict, 'OK')
  // A teammate whose task itself arrived as a teammate message is judged on it.
  const tasked = [lead('Review a.ts and b.ts'), toolRow('Read', { file_path: 'a.ts' }), final].map(r => JSON.stringify(r)).join('\n')
  assert.match(parseTranscript(tasked).prompt, /Review a\.ts and b\.ts/)
  assert.equal(check(tasked).verdict, 'OVERCLAIM')
});

test('a notification that opens the transcript is its prompt', () => {
  const root = project(['a.ts'])
  const text = [
    { type: 'user', cwd: root, origin: { kind: 'task-notification' }, message: { content: '<task-notification>\nReview a.ts\n</task-notification>' } },
    toolRow('Read', { file_path: 'a.ts' }),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } },
  ].map(r => JSON.stringify(r)).join('\n')
  assert.match(parseTranscript(text).prompt, /Review a\.ts/)
  assert.equal(check(text).verdict, 'OK')
});

test('a compaction summary is not a new prompt: reads before it still count', () => {
  const root = project(['a.ts', 'b.ts']);
  const text = [
    { type: 'user', cwd: root, message: { content: 'Review a.ts and b.ts' } },
    toolRow('Read', { file_path: 'a.ts' }),
    toolRow('Read', { file_path: 'b.ts' }),
    { type: 'user', isCompactSummary: true, isVisibleInTranscriptOnly: true, message: { content: 'This session is being continued from a previous conversation.' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'I reviewed both files.' }] } },
  ].map(r => JSON.stringify(r)).join('\n');
  const r = check(text);
  assert.equal(r.verdict, 'OK');
  assert.equal(parseTranscript(text).prompt, 'Review a.ts and b.ts');
});

test('glob and path extraction', () => {
  assert.ok(globToRegExp('src/**/*.ts').test('src/a/b/c.ts'));
  assert.ok(globToRegExp('src/**/*.ts').test('src/c.ts'));
  assert.ok(!globToRegExp('src/*.ts').test('src/a/c.ts'));
  assert.deepEqual(extractPaths('see C:\\repo\\a.cs and lib/b.ts, mail me@x.com'), ['C:\\repo\\a.cs', 'lib/b.ts']);
});

test('a relative path read in another checkout of the repository counts as read', () => {
  const root = project(['plans/p1/plan.md', 'src/a.ts']);
  const other = project(['plans/p1/plan.md', 'src/a.ts']);
  const text = transcript({
    cwd: root,
    prompt: 'Implement plans/p1/plan.md in src/a.ts.',
    reads: [join(other, 'plans/p1/plan.md'), join(other, 'src/a.ts')],
    final: 'All done.',
  });
  assert.equal(check(text).verdict, 'OK');
});

test('a bare file name read elsewhere does not count as read', () => {
  const root = project(['plan.md']);
  const other = project(['plan.md']);
  const text = transcript({ cwd: root, prompt: 'Follow plan.md.', reads: [join(other, 'plan.md')], final: 'Reviewed all files.' });
  assert.equal(check(text).verdict, 'OVERCLAIM');
});

test('gives no prompt scope when the root folder no longer exists', () => {
  const text = transcript({
    cwd: join(tmpdir(), 'claimcheck-gone-' + Date.now()),
    prompt: 'Check src/a.ts and call path.resolve on pkgs.dev.',
    final: 'All done.',
  });
  assert.equal(check(text).verdict, 'NO_SCOPE');
});
