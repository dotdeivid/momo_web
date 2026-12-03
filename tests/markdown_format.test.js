import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bold,
  codeBlock,
  continueList,
  heading,
  image,
  inlineCode,
  italic,
  link,
  setTaskChecked,
  task,
} from '../src/core/markdown_format.js';

test('heading applies, replaces and removes heading prefix', () => {
  const v1 = heading({ text: 'Hello world', start: 5, end: 5 }, 2);
  assert.equal(v1.text, '## Hello world');
  assert.equal(v1.start, 8);

  const v2 = heading(v1, 0);
  assert.equal(v2.text, 'Hello world');
  assert.equal(v2.start, 5);
});

test('bold wraps and unwraps selection', () => {
  const wrapped = bold({ text: 'hello world', start: 6, end: 11 });
  assert.equal(wrapped.text, 'hello **world**');
  assert.equal(wrapped.start, 8);
  assert.equal(wrapped.end, 13);

  const unwrapped = bold(wrapped);
  assert.equal(unwrapped.text, 'hello world');
  assert.equal(unwrapped.start, 6);
  assert.equal(unwrapped.end, 11);
});

test('italic does not strip bold markers unless triple-wrapped', () => {
  const boldText = { text: '**hello**', start: 0, end: 9 };
  const withItalic = italic(boldText);
  assert.equal(withItalic.text, '***hello***');
  assert.equal(withItalic.start, 1);
  assert.equal(withItalic.end, 10);

  const backToBold = italic({ text: withItalic.text, start: 0, end: withItalic.text.length });
  assert.equal(backToBold.text, '**hello**');
});

test('inlineCode wraps and unwraps backticks', () => {
  const a = inlineCode({ text: 'foo', start: 0, end: 3 });
  assert.equal(a.text, '`foo`');
  const b = inlineCode(a);
  assert.equal(b.text, 'foo');
});

test('codeBlock inserts fenced block with language tag', () => {
  const empty = codeBlock({ text: 'hi', start: 2, end: 2 }, 'python');
  assert.equal(empty.text, 'hi\n```python\n\n```');

  const selected = codeBlock({ text: 'let x = 1;', start: 0, end: 10 }, 'js');
  assert.equal(selected.text, '```js\nlet x = 1;\n```');
});

test('link inserts markdown link and selects url', () => {
  const res = link({ text: 'click docs here', start: 6, end: 10 });
  assert.equal(res.text, 'click [docs](url) here');
  assert.equal(res.text.slice(res.start, res.end), 'url');
});

test('image encodes spaces in path', () => {
  const res = image({ text: '', start: 0, end: 0 }, 'assets/my pic.png');
  assert.equal(res.text, '![](assets/my%20pic.png)');
});

test('task toggles bullet and plain lines', () => {
  const res = task({ text: '- one\ntwo', start: 0, end: 9 });
  assert.equal(res.text, '- [ ] one\n- [ ] two');

  const cleared = task({ text: res.text, start: 0, end: res.text.length });
  assert.equal(cleared.text, 'one\ntwo');
});

test('continueList continues bullets, ordered items and tasks, and ends empty item', () => {
  const bullet = continueList(
    { text: '- alpha', start: 7, end: 7 },
    { text: '- alpha\n', start: 8, end: 8 },
  );
  assert.equal(bullet.text, '- alpha\n- ');

  const ordered = continueList(
    { text: '2. item', start: 7, end: 7 },
    { text: '2. item\n', start: 8, end: 8 },
  );
  assert.equal(ordered.text, '2. item\n3. ');

  const taskItem = continueList(
    { text: '- [x] done', start: 10, end: 10 },
    { text: '- [x] done\n', start: 11, end: 11 },
  );
  assert.equal(taskItem.text, '- [x] done\n- [ ] ');

  const endEmpty = continueList(
    { text: '- first\n- ', start: 10, end: 10 },
    { text: '- first\n- \n', start: 11, end: 11 },
  );
  assert.equal(endEmpty.text, '- first\n');
});

test('setTaskChecked toggles task checkboxes including inside blockquotes', () => {
  const src = '# Todo\n- [ ] buy milk\n> 1. [x] quoted task';
  const next1 = setTaskChecked(src, 1, true);
  assert.equal(next1, '# Todo\n- [x] buy milk\n> 1. [x] quoted task');

  const next2 = setTaskChecked(next1, 2, false);
  assert.equal(next2, '# Todo\n- [x] buy milk\n> 1. [ ] quoted task');

  assert.equal(setTaskChecked(src, 0, true), null);
});
