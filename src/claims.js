// Detects claims of complete file coverage ("I reviewed all files", "đã xem toàn bộ file") in an
// agent's final message. A bare "all done" or "all tests pass" is not one, and neither is a
// sentence about what the code does ("the whole file is refused"): a claim needs a reading verb.

const QUANTIFIER = /\b(all|every|each|entire|whole|both)\b|tất cả|toàn bộ|mọi|hết/i;
// Not inside a compound such as "cross-module".
const FILE_NOUN = /(?<![-\w])(files?|sources?|source code|codebase|modules?|documents?|docs)\b|tệp|tập tin/i;
const READING_VERB = /\b(read|reviewed|review|reviewing|checked|covered|inspected|examined|went (through|over)|gone through|looked (at|over|through)|scanned|audited|analy[sz]ed|opened|finished)\b|đã (đọc|xem|kiểm tra|rà)|rà soát|đọc hết/i;
const NOTHING_MISSED = /\bnothing (was )?(missed|skipped)\b|\bno (files?|modules?) (were |was )?(missed|skipped)\b|không sót/i;

/** Returns the sentences that claim complete coverage of files, or an empty list. */
export function findUniversalClaims(text) {
  if (!text) return [];
  const hits = [];
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    const q = sentence.match(QUANTIFIER);
    const n = sentence.match(FILE_NOUN);
    // Quantifier and noun close together ("all three files", "every module"), said of reading them.
    if (q && n && Math.abs(n.index - q.index) <= 40 && READING_VERB.test(sentence)) hits.push(`${q[0]} ${n[0]}`);
    else if (NOTHING_MISSED.test(sentence)) hits.push(sentence.match(NOTHING_MISSED)[0]);
  }
  return hits;
}
