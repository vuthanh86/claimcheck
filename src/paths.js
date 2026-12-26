// Path helpers: normalization, glob matching and extracting file paths from prompt text.
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { readdirSync, statSync } from 'node:fs';

const caseInsensitive = process.platform === 'win32';

/** Normalizes a path to an absolute, forward-slash key for comparisons. */
export function normalize(path, root) {
  const abs = isAbsolute(path) ? path : resolve(root ?? '.', path);
  const key = abs.split(sep).join('/').replace(/\/+$/, '');
  return caseInsensitive ? key.toLowerCase() : key;
}

/** Converts a glob (`**`, `*`, `?`) to a RegExp over forward-slash relative paths. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, caseInsensitive ? 'i' : '');
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'bin', 'obj', 'dist', '.nx']);

/** Expands globs relative to root into absolute file paths. */
export function expandGlobs(globs, root) {
  const patterns = globs.map(g => globToRegExp(g.replace(/\\/g, '/')));
  const out = [];
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const full = resolve(dir, name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(full); continue; }
      const rel = relative(root, full).split(sep).join('/');
      if (patterns.some(p => p.test(rel))) out.push(full);
    }
  };
  walk(root);
  return out;
}

const PATH_TOKEN = /(?:[A-Za-z]:[\\/])?(?:[\w.-]+[\\/])*[\w-]+\.[A-Za-z]\w{0,7}/g;
const NOT_FILES = /^(e\.g|i\.e|etc|vs)$/i;

/**
 * Finds tokens in prose that look like file paths with an extension (`src/a.ts`, `C:\x\y.cs`).
 * Noise such as "Node.js" is expected; callers drop tokens that do not exist on disk.
 */
export function extractPaths(text) {
  const found = new Set();
  for (const m of text.matchAll(PATH_TOKEN)) {
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    if (before.endsWith('://') || before.endsWith('@') || NOT_FILES.test(m[0])) continue;
    found.add(m[0]);
  }
  return [...found];
}
