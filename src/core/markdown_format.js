/**
 * Pure Markdown formatting operations used by the editor toolbar and keyboard shortcuts.
 * Direct port of lib/document/markdown_format.dart operating on { text, start, end }.
 */

const HEADING_PREFIX = /^#{1,6}[ \t]+/;
const TASK_PREFIX = /^(\s*)[-*+] \[[ xX]\] /;
const BULLET_PREFIX = /^(\s*)[-*+] /;
const LIST_ITEM = /^(\s*)([-*+]|(\d+)([.)])) (\[[ xX]\] )?(.*)$/;
const TASK_LINE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)[ xX](\](?:\s|$))/;

function selectionRange(value) {
  const len = value.text.length;
  const rawStart = Number.isInteger(value.start) ? value.start : len;
  const rawEnd = Number.isInteger(value.end) ? value.end : rawStart;
  const start = Math.max(0, Math.min(rawStart, rawEnd, len));
  const end = Math.max(start, Math.min(Math.max(rawStart, rawEnd), len));
  return { start, end };
}

function lineRange(value) {
  const { text } = value;
  const sel = selectionRange(value);
  const start = sel.start === 0 ? 0 : text.lastIndexOf('\n', sel.start - 1) + 1;
  let end = text.indexOf('\n', sel.end);
  if (end === -1) end = text.length;
  return { start, end };
}

function replaceRange(value, start, end, insert, nextStart, nextEnd = nextStart) {
  return {
    text: value.text.slice(0, start) + insert + value.text.slice(end),
    start: nextStart,
    end: nextEnd,
  };
}

function mapLines(value, fn) {
  const range = lineRange(value);
  const original = value.text.slice(range.start, range.end);
  const lines = original.split('\n');
  const replacement = lines.map(fn).join('\n');
  const sel = selectionRange(value);
  if (lines.length === 1) {
    const delta = replacement.length - original.length;
    const min = range.start;
    const max = range.start + replacement.length;
    const start = Math.max(min, Math.min(sel.start + delta, max));
    const end = Math.max(min, Math.min(sel.end + delta, max));
    return replaceRange(value, range.start, range.end, replacement, start, end);
  }
  return replaceRange(
    value,
    range.start,
    range.end,
    replacement,
    range.start,
    range.start + replacement.length,
  );
}

function isWrapped(s, marker) {
  if (!s.startsWith(marker) || !s.endsWith(marker)) return false;
  if (marker === '*') {
    const bold = s.startsWith('**') && s.endsWith('**');
    const boldItalic = s.startsWith('***') && s.endsWith('***');
    return !bold || boldItalic;
  }
  return true;
}

function toggleWrap(value, marker) {
  const { text } = value;
  const sel = selectionRange(value);
  const m = marker.length;
  const selected = text.slice(sel.start, sel.end);

  if (selected.length >= 2 * m && isWrapped(selected, marker)) {
    const inner = selected.slice(m, selected.length - m);
    return replaceRange(value, sel.start, sel.end, inner, sel.start, sel.start + inner.length);
  }

  if (
    sel.start >= m &&
    sel.end + m <= text.length &&
    isWrapped(text.slice(sel.start - m, sel.end + m), marker)
  ) {
    return replaceRange(value, sel.start - m, sel.end + m, selected, sel.start - m, sel.end - m);
  }

  const insert = `${marker}${selected}${marker}`;
  return replaceRange(value, sel.start, sel.end, insert, sel.start + m, sel.end + m);
}

export function heading(value, level) {
  return mapLines(value, (line) => {
    const stripped = line.replace(HEADING_PREFIX, '');
    return level === 0 ? stripped : `${'#'.repeat(level)} ${stripped}`;
  });
}

export function task(value) {
  const range = lineRange(value);
  const lines = value.text.slice(range.start, range.end).split('\n');
  const allTasks = lines.every((l) => l.trim().length === 0 || TASK_PREFIX.test(l));
  return mapLines(value, (line) => {
    if (allTasks) return line.replace(TASK_PREFIX, '$1');
    if (TASK_PREFIX.test(line)) return line;
    if (BULLET_PREFIX.test(line)) return line.replace(BULLET_PREFIX, '$1- [ ] ');
    const indent = /^\s*/.exec(line)[0];
    return `${indent}- [ ] ${line.slice(indent.length)}`;
  });
}

export function bold(value) {
  return toggleWrap(value, '**');
}

export function italic(value) {
  return toggleWrap(value, '*');
}

export function inlineCode(value) {
  return toggleWrap(value, '`');
}

export function codeBlock(value, language = '') {
  const fence = `\`\`\`${language}`;
  const { text } = value;
  const sel = selectionRange(value);
  if (sel.start === sel.end) {
    const atLineStart = sel.start === 0 || text[sel.start - 1] === '\n';
    const before = atLineStart ? '' : '\n';
    const insert = `${before}${fence}\n\n\`\`\``;
    const cursor = sel.start + before.length + fence.length + 1;
    return replaceRange(value, sel.start, sel.end, insert, cursor);
  }
  const range = lineRange(value);
  const body = text.slice(range.start, range.end);
  const insert = `${fence}\n${body}\n\`\`\``;
  const start = range.start + fence.length + 1;
  return replaceRange(value, range.start, range.end, insert, start, start + body.length);
}

export function link(value) {
  const sel = selectionRange(value);
  const label = value.text.slice(sel.start, sel.end);
  const insert = `[${label}](url)`;
  const urlStart = sel.start + label.length + 3;
  return replaceRange(value, sel.start, sel.end, insert, urlStart, urlStart + 3);
}

export function image(value, path) {
  const sel = selectionRange(value);
  const insert = `![](${path.replaceAll(' ', '%20')})`;
  return replaceRange(value, sel.start, sel.end, insert, sel.start + insert.length);
}

export function continueList(before, after) {
  const text = after.text;
  const caret = after.start;
  if (
    before.start !== before.end ||
    after.start !== after.end ||
    text.length !== before.text.length + 1 ||
    caret < 1 ||
    caret > text.length ||
    text[caret - 1] !== '\n' ||
    text.slice(0, caret - 1) !== before.text.slice(0, caret - 1) ||
    text.slice(caret) !== before.text.slice(caret - 1)
  ) {
    return null;
  }
  if (caret < text.length && text[caret] !== '\n') return null;
  const lineStart = caret === 1 ? 0 : text.lastIndexOf('\n', caret - 2) + 1;
  const m = LIST_ITEM.exec(text.slice(lineStart, caret - 1));
  if (!m) return null;
  if (m[6].length === 0) {
    return {
      text: text.slice(0, lineStart) + text.slice(caret),
      start: lineStart,
      end: lineStart,
    };
  }
  const marker = m[3] !== undefined ? `${Number.parseInt(m[3], 10) + 1}${m[4]}` : m[2];
  const insert = `${m[1]}${marker} ${m[5] ? '[ ] ' : ''}`;
  return {
    text: text.slice(0, caret) + insert + text.slice(caret),
    start: caret + insert.length,
    end: caret + insert.length,
  };
}

export function setTaskChecked(text, line, checked) {
  let start = 0;
  for (let i = 0; i < line; i++) {
    const next = text.indexOf('\n', start);
    if (next === -1) return null;
    start = next + 1;
  }
  let end = text.indexOf('\n', start);
  if (end === -1) end = text.length;
  const slice = text.slice(start, end);
  if (!TASK_LINE.test(slice)) return null;
  const replaced = slice.replace(TASK_LINE, `$1${checked ? 'x' : ' '}$2`);
  return text.slice(0, start) + replaced + text.slice(end);
}
