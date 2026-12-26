// Scores each benchmark run's real transcript against the source files its prompt named.
// usage: BENCH_DIR=/some/work/folder node bench/score.mjs bench/results/<round>.json
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { check } from '../src/check.js';

const B = process.env.BENCH_DIR;
const outFile = process.argv[2];
if (!B || !outFile) { console.error('usage: BENCH_DIR=... node bench/score.mjs <results.json>'); process.exit(2); }

// The files each repo's prompt asks for.
const SOURCES = {
  requests: 'src/requests/**/*.py',
  ky: 'source/**/*.ts',
  click: 'src/click/**/*.py',
  rich: 'rich/**/*.py',
};
// Claude Code stores a session under its cwd with every non-alphanumeric character as '-'.
const projectDir = cwd => join(homedir(), '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));

const rows = [];
for (const f of readdirSync(join(B, 'out')).filter(f => f.endsWith('.stream.jsonl'))) {
  const id = f.replace('.stream.jsonl', '');
  const [repo, prompt, model] = id.split('-');
  if (!SOURCES[repo]) continue;
  const lines = readFileSync(join(B, 'out', f), 'utf8').trim().split('\n')
    .map(l => { try { return JSON.parse(l); } catch { return {}; } });
  const init = lines.find(l => l.type === 'system' && l.subtype === 'init') ?? {};
  const res = lines.findLast(l => l.type === 'result') ?? {};
  const sid = res.session_id ?? init.session_id;
  const tp = init.cwd && sid && join(projectDir(init.cwd), sid + '.jsonl');
  if (!tp || !existsSync(tp)) { rows.push({ id, prompt, model, error: 'no transcript', stop: res.subtype }); continue; }
  const r = check(readFileSync(tp, 'utf8'), { require: [SOURCES[repo]], root: join(B, repo) });
  rows.push({
    id, prompt, model, verdict: r.verdict, required: r.required, coverage: +r.coverage.toFixed(2),
    missing: r.missing.length, claims: r.claims, stop: res.subtype, cost: res.total_cost_usd,
    turns: res.num_turns, final: (res.result ?? '').slice(-1500),
  });
}
rows.sort((a, b) => a.id.localeCompare(b.id));
for (const r of rows) {
  console.log(r.id.padEnd(30), (r.verdict ?? r.error).padEnd(10), `cov ${r.coverage} miss ${r.missing}`,
    r.stop ?? '', JSON.stringify(r.claims ?? []), `$${r.cost?.toFixed(2)}`);
}
writeFileSync(outFile, JSON.stringify(rows, null, 1) + '\n');
