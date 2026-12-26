// Parses a Claude Code transcript (JSONL) into the facts claimcheck needs:
// the task prompt, the files the agent read, what it only searched, and its final message.
import { readFileSync } from 'node:fs';

const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
// Messages Claude Code relays into the conversation on someone else's behalf.
const RELAYED = /^<(task-notification|teammate-message)\b/;

/** @param {string} text raw JSONL */
export function parseTranscript(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* skip partial or corrupt lines */ }
  }

  let cwd = null;
  let lastPromptIndex = -1;
  let lastPrompt = '';
  const assistantRows = [];

  rows.forEach((row, i) => {
    if (!cwd && typeof row.cwd === 'string') cwd = row.cwd;
    // A compaction summary continues the turn. So does a message relayed to the agent (a background-task
    // notification, a teammate's message) once a prompt came before it; with none before, it is the task.
    if (row.type === 'user' && !row.isMeta && !row.isCompactSummary) {
      const prompt = userText(row.message?.content);
      const relayed = row.origin?.kind === 'task-notification' || RELAYED.test(prompt);
      if (prompt && (!relayed || lastPromptIndex < 0)) { lastPrompt = prompt; lastPromptIndex = i; }
    }
    if (row.type === 'assistant') assistantRows.push({ row, i });
  });

  // The turn being judged: everything after the last real user prompt.
  const turn = assistantRows.filter(a => a.i > lastPromptIndex);
  const reads = [];
  const searches = [];
  const edits = [];
  const toolMentions = [];
  let finalMessage = '';

  for (const { row } of turn) {
    for (const block of row.message?.content ?? []) {
      if (block.type === 'text' && block.text?.trim()) finalMessage = block.text;
      if (block.type !== 'tool_use') continue;
      const input = block.input ?? {};
      if (block.name === 'Read' && input.file_path) {
        reads.push({ path: input.file_path, offset: input.offset, limit: input.limit });
      } else if ((block.name === 'Grep' || block.name === 'Glob') && (input.path || input.pattern)) {
        searches.push({ tool: block.name, path: input.path ?? null, pattern: input.pattern ?? null });
      } else if (EDIT_TOOLS.has(block.name) && (input.file_path || input.notebook_path)) {
        edits.push(input.file_path ?? input.notebook_path);
      } else if (SHELL_TOOLS.has(block.name) && typeof input.command === 'string') {
        const printing = contentSegments(input.command);
        if (printing) toolMentions.push(printing);
      } else {
        // Any other tool (MCP savers, SendMessage ...) may still name a file it read or wrote.
        toolMentions.push(JSON.stringify(input));
      }
    }
  }

  return { cwd, prompt: lastPrompt, reads, searches, edits, toolMentions, finalMessage };
}

// Commands that print a file's content. `wc -l src/*.py`, `ls` or a compile step name every
// file without showing any of it, so only these parts of a shell command count as seeing a file.
const CONTENT_READERS = /^(cat|type|head|tail|less|more|sed|awk|nl|bat|diff|get-content|gc)$/i;

function contentSegments(command) {
  return command.split(/&&|\|\||[;|\n]/)
    .map(s => s.trim())
    .filter(s => CONTENT_READERS.test((s.split(/\s+/)[0] ?? '').replace(/^.*[\\/]/, '')))
    .join('\n');
}

export function parseTranscriptFile(path) {
  return parseTranscript(readFileSync(path, 'utf8'));
}

// A user row is a real prompt when it carries text, not only tool results.
function userText(content) {
  if (typeof content === 'string') return content.trim();
  if (!Array.isArray(content)) return '';
  if (content.some(b => b.type === 'tool_result')) return '';
  return content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
}
