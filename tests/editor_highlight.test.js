import test from 'node:test';
import assert from 'node:assert/strict';

import { markdownRuns, renderHighlightedHtml } from '../src/core/editor_highlight.js';

test('markdownRuns marks headings, fences, blockquotes, lists and inline markers', () => {
  const src = '# Title\n> quote\n- item *em*\n```\n# inside fence\n```';
  const runs = markdownRuns(src);

  assert.ok(runs.some((r) => r.kind === 'heading-mark' && src.slice(r.start, r.end) === '#'));
  assert.ok(runs.some((r) => r.kind === 'heading' && src.slice(r.start, r.end) === ' Title'));
  assert.ok(runs.some((r) => r.kind === 'mark' && src.slice(r.start, r.end) === '>'));
  assert.ok(runs.some((r) => r.kind === 'mark' && src.slice(r.start, r.end) === '-'));
  assert.ok(runs.some((r) => r.kind === 'mark' && src.slice(r.start, r.end) === '*'));
  // Heading inside fenced code block must not be treated as heading.
  assert.ok(!runs.some((r) => r.kind === 'heading' && src.slice(r.start, r.end).includes('inside fence')));
});

test('renderHighlightedHtml escapes HTML and merges search hits cleanly', () => {
  const src = 'Check <tag> & **bold**';
  const html = renderHighlightedHtml(src, [{ start: 16, end: 20 }], 0);
  assert.ok(html.includes('&lt;tag&gt; &amp;'));
  assert.ok(html.includes('<mark class="momo-hit active">bold</mark>'));
  assert.ok(html.includes('<span class="md-mark">**</span>'));
});

test('renderHighlightedHtml keeps trailing empty line marker', () => {
  assert.ok(renderHighlightedHtml('line\n').endsWith('\u200b'));
  assert.equal(renderHighlightedHtml(''), '\u200b');
});
