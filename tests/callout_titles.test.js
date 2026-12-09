import test from 'node:test';
import assert from 'node:assert/strict';

import { alertKind, parseAlertHeader } from '../src/preview/preview_engine.js';

test('alertKind maps GitHub alerts and Obsidian callout aliases to the five styles', () => {
  assert.equal(alertKind('NOTE'), 'note');
  assert.equal(alertKind('info'), 'note');
  assert.equal(alertKind('tldr'), 'note');
  assert.equal(alertKind('todo'), 'note');
  assert.equal(alertKind('example'), 'note');
  assert.equal(alertKind('quote'), 'note');
  assert.equal(alertKind('success'), 'tip');
  assert.equal(alertKind('hint'), 'tip');
  assert.equal(alertKind('question'), 'important');
  assert.equal(alertKind('faq'), 'important');
  assert.equal(alertKind('attention'), 'warning');
  assert.equal(alertKind('danger'), 'caution');
  assert.equal(alertKind('bug'), 'caution');
  assert.equal(alertKind('unknown'), null);
});

test('parseAlertHeader supports custom titles, fold markers, HTML escaping and unknown markers', () => {
  const plain = parseAlertHeader('[!NOTE]\nBody text');
  assert.equal(plain.kind, 'note');
  assert.equal(plain.titleHtml, 'Note');
  assert.equal('[!NOTE]\nBody text'.slice(plain.consumedLength), 'Body text');

  const custom = parseAlertHeader('[!danger]- Watch <out> & "careful"\nDetails');
  assert.equal(custom.kind, 'caution');
  assert.equal(custom.titleHtml, 'Watch &lt;out&gt; &amp; &quot;careful&quot;');
  assert.equal('[!danger]- Watch <out> & "careful"\nDetails'.slice(custom.consumedLength), 'Details');

  const foldedOpen = parseAlertHeader('[!faq]+ Frequently asked');
  assert.equal(foldedOpen.kind, 'important');
  assert.equal(foldedOpen.titleHtml, 'Frequently asked');

  assert.equal(parseAlertHeader('[!madeup] Not a callout\nBody'), null);
  assert.equal(parseAlertHeader('Regular blockquote'), null);
});
