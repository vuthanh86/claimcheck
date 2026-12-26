// Detects universal completion claims ("reviewed all files", "đã xong toàn bộ") in an agent's final message.

const UNIVERSAL = [
  /\b(all|every|each|entire|whole)\b/i,
  /\b(fully|completely|thoroughly|exhaustively)\b/i,
  /\b(done|finished|complete[d]?)\b/i,
  /\b(nothing (was )?(missed|skipped)|no (files?|modules?) (were )?(missed|skipped))\b/i,
  /(tất cả|toàn bộ|mọi|đầy đủ|xong|hoàn tất|hoàn thành|không sót)/i,
];

/** Returns the phrases that make a universal claim, or an empty list. */
export function findUniversalClaims(text) {
  if (!text) return [];
  const hits = [];
  for (const re of UNIVERSAL) {
    const m = text.match(re);
    if (m) hits.push(m[0]);
  }
  return hits;
}
