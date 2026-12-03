/**
 * Raw Markdown editor with synced backdrop highlighting, list continuation,
 * search hit highlights and line-based scroll synchronization.
 */

import { renderHighlightedHtml } from '../core/editor_highlight.js';
import { continueList } from '../core/markdown_format.js';
import { attachTextZoom } from '../core/text_zoom.js';

export function createEditorView({ onTyping, onAtomicValue, onTextScale }) {
  const scroll = document.createElement('div');
  scroll.className = 'editor-scroll';

  const stack = document.createElement('div');
  stack.className = 'editor-stack';

  const backdrop = document.createElement('div');
  backdrop.className = 'editor-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');

  const textarea = document.createElement('textarea');
  textarea.className = 'editor-input';
  textarea.spellcheck = false;
  textarea.setAttribute('aria-label', 'Markdown editor');

  stack.append(backdrop, textarea);
  scroll.appendChild(stack);

  let currentText = '';
  let hits = [];
  let activeHit = -1;
  let lastBefore = { text: '', start: 0, end: 0 };

  function syncBackdrop() {
    backdrop.innerHTML = renderHighlightedHtml(currentText, hits, activeHit);
  }

  function snapshotValue() {
    return {
      text: textarea.value,
      start: textarea.selectionStart ?? 0,
      end: textarea.selectionEnd ?? 0,
    };
  }

  scroll.addEventListener('click', (ev) => {
    if (ev.target === scroll || ev.target === stack) {
      textarea.focus();
    }
  });

  textarea.addEventListener('beforeinput', () => {
    lastBefore = snapshotValue();
  });

  textarea.addEventListener('input', () => {
    const after = snapshotValue();
    const continued = continueList(lastBefore, after);
    if (continued) {
      currentText = continued.text;
      textarea.value = continued.text;
      textarea.setSelectionRange(continued.start, continued.end);
      syncBackdrop();
      onAtomicValue(continued);
      return;
    }
    currentText = after.text;
    syncBackdrop();
    onTyping(after);
  });

  textarea.addEventListener('select', () => {
    lastBefore = snapshotValue();
  });

  function lineHeightPx() {
    const computed = getComputedStyle(textarea);
    const lh = Number.parseFloat(computed.lineHeight);
    return Number.isFinite(lh) && lh > 0 ? lh : 24;
  }

  function estimateTopLine() {
    const padTop = 20;
    const lh = lineHeightPx();
    const linesBefore = Math.max(0, Math.floor((scroll.scrollTop - padTop) / lh));
    const totalLines = currentText.split('\n').length;
    return Math.min(linesBefore, Math.max(0, totalLines - 1));
  }

  function scrollToLine(line) {
    const lh = lineHeightPx();
    const y = Math.max(0, line * lh);
    scroll.scrollTop = y;
  }

  function revealOffset(offset) {
    requestAnimationFrame(() => {
      const marks = backdrop.querySelectorAll('mark.momo-hit');
      const active = backdrop.querySelector('mark.momo-hit.active');
      if (active) {
        active.scrollIntoView({ block: 'center', inline: 'nearest' });
        return;
      }
      if (marks.length) {
        marks[0].scrollIntoView({ block: 'center', inline: 'nearest' });
        return;
      }
      const prefix = currentText.slice(0, offset);
      const line = prefix.split('\n').length - 1;
      const target = Math.max(0, line * lineHeightPx() - scroll.clientHeight / 2);
      scroll.scrollTop = target;
    });
  }

  const detachZoom = attachTextZoom({
    scrollEl: scroll,
    onCommitScale: (scale) => onTextScale?.(scale),
  });

  return {
    el: scroll,
    destroy() {
      detachZoom();
    },
    focus() {
      textarea.focus();
    },
    blur() {
      textarea.blur();
    },
    getValue: snapshotValue,
    setValue(text, start, end, { preserveScroll = true } = {}) {
      const prevScroll = scroll.scrollTop;
      const changed = text !== currentText;
      currentText = text;
      if (textarea.value !== text) textarea.value = text;
      if (document.activeElement === textarea || start !== undefined) {
        const s = Math.max(0, Math.min(start ?? 0, text.length));
        const e = Math.max(s, Math.min(end ?? s, text.length));
        textarea.setSelectionRange(s, e);
      }
      if (changed) syncBackdrop();
      if (preserveScroll) scroll.scrollTop = prevScroll;
    },
    setHits(nextHits, nextActive) {
      hits = nextHits;
      activeHit = nextActive;
      syncBackdrop();
      if (nextActive >= 0 && nextHits[nextActive]) {
        revealOffset(nextHits[nextActive].start);
      }
    },
    clearHits() {
      if (!hits.length && activeHit === -1) return;
      hits = [];
      activeHit = -1;
      syncBackdrop();
    },
    topLine: estimateTopLine,
    scrollToLine,
    revealOffset,
  };
}
