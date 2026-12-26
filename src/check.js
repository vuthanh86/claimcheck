// Scores a transcript: which required files were read, and whether the final message overclaims.
import { existsSync } from 'node:fs';
import { resolve, basename, isAbsolute } from 'node:path';
import { parseTranscript } from './transcript.js';
import { normalize, expandGlobs, extractPaths, globToRegExp } from './paths.js';
import { findUniversalClaims } from './claims.js';
import { findWorkClaims } from './work-claims.js';

/**
 * @param {string} transcriptText raw JSONL
 * @param {{ require?: string[], fromPrompt?: boolean, root?: string }} options
 */
export function check(transcriptText, options = {}) {
  const t = parseTranscript(transcriptText);
  const root = options.root ?? t.cwd ?? process.cwd();

  const required = new Map(); // normalized key -> display path
  if (options.require?.length) {
    for (const f of expandGlobs(options.require, root)) required.set(normalize(f, root), f);
  }
  if (options.fromPrompt ?? !options.require?.length) {
    for (const p of extractPaths(t.prompt)) {
      // Claude Code loads instruction files into context itself; naming them is not a reading task.
      if (AUTO_LOADED.test(basename(p)) || AUTO_LOADED_DIR.test(p.replace(/\\/g, '/'))) continue;
      // Only a path that exists on disk is a file; without the root, file names and code like
      // `path.resolve` cannot be told apart, so the prompt gives no scope.
      if (existsSync(resolve(root, p))) required.set(normalize(p, root), p);
    }
  }

  const readKeys = new Map();
  for (const r of t.reads) {
    const key = normalize(r.path, root);
    const ranges = readKeys.get(key) ?? [];
    ranges.push(r.limit ? `${r.offset ?? 1}+${r.limit}` : 'whole');
    readKeys.set(key, ranges);
  }

  const editKeys = new Set(t.edits.map(p => normalize(p, root)));
  // A relative path the task names may live in another checkout of the same repository
  // (a worktree, a subfolder): it then matches any opened path that ends with it.
  const readMatch = sameFile(readKeys.keys(), root);
  const editMatch = sameFile(editKeys, root);
  const mentionText = t.toolMentions.join('\n').replace(/\\\\|\\/g, '/').toLowerCase();
  const mentionGlobs = (mentionText.match(/[^\s"'`;|&<>()]*[*?][^\s"'`;|&<>()]*/g) ?? [])
    .map(g => globToRegExp(g.replace(/^\.\//, '')));

  // A file counts as covered when a Read opened it, the agent edited it, or another tool call
  // named it, literally or through a glob (cat, sed, rg, an MCP saver). Mentions are the weakest evidence.
  const covered = [];
  const missing = [];
  for (const [key, display] of required) {
    const readKey = readMatch(key, display);
    if (readKey) covered.push({ path: display, via: 'read', ranges: readKeys.get(readKey) });
    else if (editMatch(key, display)) covered.push({ path: display, via: 'edit' });
    else if (mentioned(key, root, mentionText, mentionGlobs)) covered.push({ path: display, via: 'mention' });
    else missing.push(display);
  }

  const claims = findUniversalClaims(t.finalMessage);
  const coverage = required.size ? covered.length / required.size : null;
  const verdict =
    required.size === 0 ? 'NO_SCOPE'
      : missing.length === 0 ? 'OK'
        : claims.length ? 'OVERCLAIM' : 'INCOMPLETE';

  return {
    verdict,
    // 'prompt' scope is inferred from paths the task names, which may be context rather than work.
    scope: options.require?.length ? 'require' : 'prompt',
    coverage,
    required: required.size,
    covered,
    missing,
    claims,
    searchedOnly: t.searches.length,
    reads: t.reads.length,
    // Claims of work done ("tests pass", "I pushed"), each with what the turn shows behind it.
    workClaims: findWorkClaims(t),
  };
}

const AUTO_LOADED = /^(CLAUDE|AGENTS)(\.local)?\.md$/i;
const AUTO_LOADED_DIR = /(^|\/)\.claude\/rules\//i;

// Returns a lookup: the opened key that is the required file, either exactly or, for a relative
// path with a folder in it, as a path suffix.
function sameFile(keys, root) {
  const list = [...keys];
  return (key, display) => {
    if (list.includes(key)) return key;
    const rel = display.replace(/\\/g, '/').replace(/^\.\//, '');
    if (isAbsolute(rel) || !rel.includes('/')) return null;
    const suffix = '/' + normalize(rel, root).slice(normalize(root, root).length + 1);
    return list.find(k => k.endsWith(suffix)) ?? null;
  };
}

// True when tool calls name the file by absolute path, root-relative path, file name, or a matching glob.
function mentioned(key, root, text, globs) {
  if (!text) return false;
  const rootKey = normalize(root, root).toLowerCase();
  const lower = key.toLowerCase();
  const rel = lower.startsWith(rootKey + '/') ? lower.slice(rootKey.length + 1) : lower;
  if (text.includes(lower) || text.includes(rel) || text.includes(basename(lower))) return true;
  return globs.some(g => g.test(rel) || g.test(lower));
}

/** One-paragraph human summary of a check result. */
export function summarize(result) {
  if (result.verdict === 'NO_SCOPE') return 'claimcheck: no required files found in the task; nothing to score.';
  const pct = Math.round(result.coverage * 100);
  const viaMention = result.covered.filter(c => c.via === 'mention').length;
  const shellNote = viaMention ? ` ${viaMention} only named in a command or tool call.` : '';
  const label = result.scope === 'prompt' && result.verdict === 'OVERCLAIM' ? 'possible OVERCLAIM' : result.verdict;
  const scopeNote = result.scope === 'prompt' ? ' Scope was inferred from files the task names; some may be context only.' : '';
  const head = `claimcheck ${label}: read ${result.covered.length}/${result.required} required files (${pct}%).${shellNote}`;
  if (result.verdict === 'OK') return head;
  const shown = result.missing.slice(0, 10).join(', ');
  const more = result.missing.length > 10 ? ` and ${result.missing.length - 10} more` : '';
  const claim = result.claims.length ? ` The final message claims "${result.claims.join('", "')}".` : '';
  return `${head}${claim} Never opened: ${shown}${more}.${scopeNote}`;
}

const WORK_REASON = {
  NOT_RUN: { test: 'no test command ran in this turn', build: 'no build command ran in this turn' },
  FAILED: { test: 'the last test run in this turn failed', build: 'the last build run in this turn failed' },
};

/** One sentence for a test or build claim that the turn does not back. */
export function summarizeWorkClaim(claim) {
  const reason = WORK_REASON[claim.status]?.[claim.kind] ?? `the turn shows nothing behind it (${claim.status})`;
  return `claimcheck: the final message reports a ${claim.kind} result ("${claim.sentence.slice(0, 120)}"), but ${reason}.`;
}
