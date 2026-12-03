/**
 * Subtle syntax highlighting for the raw Markdown editor backdrop.
 * Direct port of lib/document/editor_highlight.dart, plus safe HTML merging with search hits.
 */

const MAX_HIGHLIGHTED_LENGTH = 400000;

function styleLine(text, from, end, emit) {
  let i = from;
  let isHeading = false;
  const c = text.charCodeAt(i);

  if (c === 0x23 /* # */) {
    let j = i;
    while (j < end && text.charCodeAt(j) === 0x23) j++;
    if (j - i <= 6 && j < end && text.charCodeAt(j) === 32) {
      isHeading = true;
      emit(i, j, 'heading-mark');
      emit(j, end, 'heading');
      i = j;
    }
  } else if (c === 0x3e /* > */) {
    let j = i;
    while (j < end && (text.charCodeAt(j) === 0x3e || text.charCodeAt(j) === 32)) {
      if (text.charCodeAt(j) === 0x3e) emit(j, j + 1, 'mark');
      j++;
    }
    i = j;
  } else if (
    (c === 0x2d || c === 0x2b || c === 0x2a) &&
    i + 1 < end &&
    text.charCodeAt(i + 1) === 32
  ) {
    emit(i, i + 1, 'mark');
    i += 2;
  } else if (c >= 0x30 && c <= 0x39) {
    let j = i;
    while (j < end && text.charCodeAt(j) >= 0x30 && text.charCodeAt(j) <= 0x39) j++;
    if (
      j < end - 1 &&
      (text.charCodeAt(j) === 0x2e || text.charCodeAt(j) === 0x29) &&
      text.charCodeAt(j + 1) === 32
    ) {
      emit(i, j + 1, 'mark');
      i = j + 2;
    }
  }

  for (; i < end; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 0x2a /* * */ || ch === 0x60 /* ` */) {
      let j = i + 1;
      while (j < end && text.charCodeAt(j) === ch) j++;
      if (!isHeading) emit(i, j, 'mark');
      i = j - 1;
    }
  }
}

export function markdownRuns(text) {
  if (text.length > MAX_HIGHLIGHTED_LENGTH) {
    return [{ start: 0, end: text.length, kind: null }];
  }
  const runs = [];
  let emitted = 0;

  function emit(start, end, kind) {
    if (end <= start) return;
    if (start > emitted) runs.push({ start: emitted, end: start, kind: null });
    runs.push({ start, end, kind });
    emitted = end;
  }

  let inFence = false;
  let pos = 0;
  while (pos <= text.length) {
    let lineEnd = text.indexOf('\n', pos);
    if (lineEnd === -1) lineEnd = text.length;
    let i = pos;
    while (i < lineEnd && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++;
    const isFence = text.startsWith('```', i) || text.startsWith('~~~', i);
    if (isFence) {
      emit(i, lineEnd, 'mark');
      inFence = !inFence;
    } else if (!inFence && i < lineEnd) {
      styleLine(text, i, lineEnd, emit);
    }
    pos = lineEnd + 1;
  }
  if (emitted < text.length) runs.push({ start: emitted, end: text.length, kind: null });
  return runs;
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function wrapKind(html, kind) {
  if (!kind) return html;
  const cls =
    kind === 'mark' ? 'md-mark' : kind === 'heading' ? 'md-heading' : 'md-heading-mark';
  return `<span class="${cls}">${html}</span>`;
}

export function renderHighlightedHtml(text, hits = [], activeHit = -1) {
  const runs = markdownRuns(text);
  const parts = [];
  let h = 0;

  for (const run of runs) {
    let pos = run.start;
    while (pos < run.end) {
      while (h < hits.length && hits[h].end <= pos) h++;
      const hit = h < hits.length && hits[h].end <= text.length ? hits[h] : null;
      if (!hit || hit.start >= run.end) {
        parts.push(wrapKind(escapeHtml(text.slice(pos, run.end)), run.kind));
        break;
      }
      if (hit.start > pos) {
        parts.push(wrapKind(escapeHtml(text.slice(pos, hit.start)), run.kind));
        pos = hit.start;
      }
      const segEnd = Math.min(hit.end, run.end);
      const activeCls = h === activeHit ? ' active' : '';
      const marked = `<mark class="momo-hit${activeCls}">${escapeHtml(text.slice(pos, segEnd))}</mark>`;
      parts.push(wrapKind(marked, run.kind));
      pos = segEnd;
    }
  }

  // Keep trailing empty line height matched with <textarea>.
  if (text.length === 0 || text.endsWith('\n')) {
    parts.push('\u200b');
  }
  return parts.join('');
}
