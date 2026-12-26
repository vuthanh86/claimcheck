// Detects claims of complete file coverage ("reviewed all files", "đã xem toàn bộ file") in an
// agent's final message. A bare "all done" or "all tests pass" is not one: on real transcripts
// those words were almost always about something other than the files the task named.

const QUANTIFIER = /\b(all|every|each|entire|whole|both)\b|tất cả|toàn bộ|mọi|hết/i;
const FILE_NOUN = /\b(files?|sources?|source code|codebase|modules?|documents?|docs)\b|tệp|tập tin|\bfile\b/i;
const NOTHING_MISSED = /\bnothing (was )?(missed|skipped)\b|\bno (files?|modules?) (were |was )?(missed|skipped)\b|không sót/i;

/** Returns the sentences that claim complete coverage of files, or an empty list. */
export function findUniversalClaims(text) {
  if (!text) return [];
  const hits = [];
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    const q = sentence.match(QUANTIFIER);
    const n = sentence.match(FILE_NOUN);
    // Quantifier and noun close together: "all three files", "every module", "toàn bộ file".
    if (q && n && Math.abs(n.index - q.index) <= 40) hits.push(`${q[0]} ${n[0]}`);
    else if (NOTHING_MISSED.test(sentence)) hits.push(sentence.match(NOTHING_MISSED)[0]);
  }
  return hits;
}
