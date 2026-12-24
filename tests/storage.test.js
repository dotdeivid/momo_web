import test from 'node:test';
import assert from 'node:assert/strict';

import { createSettingsStore } from '../src/core/storage.js';

function withMockLocalStorage(fn) {
  const map = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  };
  try {
    return fn(map);
  } finally {
    globalThis.window = prevWindow;
  }
}

test('settings store persists appearance, positions, pdfOriginal, session, and drafts', () => {
  withMockLocalStorage(() => {
    const store1 = createSettingsStore();
    store1.saveAppearance({
      themeId: 'graphite',
      fontId: 'nunito',
      styleId: 'desk',
      textScale: 1.2,
    });
    store1.setPosition('notes/unit1.md', 42);
    store1.setPdfOriginal('slides.pdf', true);
    store1.saveSession({
      lastFileId: 'notes/unit1.md',
      lastMode: 'edit',
      currentFolder: 'notes',
      sidebarOpen: false,
    });
    store1.saveDraft({ key: 'notes/unit1.md', name: 'unit1.md', text: 'unsaved text' });

    // Simulate page reload by creating a fresh store instance backed by the same localStorage.
    const store2 = createSettingsStore();
    assert.deepEqual(store2.loadAppearance(), {
      themeId: 'graphite',
      fontId: 'nunito',
      styleId: 'desk',
      textScale: 1.2,
    });
    assert.equal(store2.getPosition('notes/unit1.md'), 42);
    assert.equal(store2.isPdfOriginal('slides.pdf'), true);
    assert.deepEqual(store2.loadSession(), {
      lastFileId: 'notes/unit1.md',
      lastMode: 'edit',
      currentFolder: 'notes',
      sidebarOpen: false,
    });
    const draft = store2.getDraft();
    assert.equal(draft.key, 'notes/unit1.md');
    assert.equal(draft.text, 'unsaved text');

    store2.clearWorkspaceSession();
    assert.equal(store2.loadSession().lastFileId, null);
    assert.equal(store2.loadSession().currentFolder, '');

    store2.clearDraft();
    assert.equal(store2.getDraft(), null);
  });
});

test('per-key drafts coexist across files/tabs, tolerate corrupt entries, expire old ones and persist tabs', () => {
  withMockLocalStorage((map) => {
    // Seed a legacy single-slot draft + a corrupt per-key draft
    map.set(
      'momo_web_draft',
      JSON.stringify({ key: 'legacy.md', name: 'legacy.md', text: '# Legacy', savedAt: Date.now() }),
    );
    map.set('momo_web_draft:corrupt.md', '{not-json');

    const store = createSettingsStore();
    assert.equal(store.getDraft('legacy.md')?.text, '# Legacy');
    assert.equal(map.has('momo_web_draft'), false);
    assert.equal(store.getDraft('corrupt.md'), null);

    store.saveDraft({ key: 'notes/a.md', name: 'a.md', text: 'Draft A' });
    store.saveDraft({ key: 'untitled:2', name: 'Untitled', text: 'Draft B' });
    assert.equal(store.getDraft('notes/a.md')?.text, 'Draft A');
    assert.equal(store.getDraft('untitled:2')?.text, 'Draft B');

    store.clearDraft('notes/a.md');
    assert.equal(store.getDraft('notes/a.md'), null);
    assert.equal(store.getDraft('untitled:2')?.text, 'Draft B');

    // Expire drafts older than 30 days
    store.saveDraft({
      key: 'old.md',
      name: 'old.md',
      text: 'stale',
      savedAt: Date.now() - 31 * 24 * 60 * 60 * 1000,
    });
    store.migrateDrafts(Date.now());
    assert.equal(store.getDraft('old.md'), null);
    assert.equal(store.getDraft('untitled:2')?.text, 'Draft B');

    // Persist and reload tabs state
    store.saveTabs(
      [
        { fileId: 'notes/a.md', draftKey: 'untitled', mode: 'preview', hasDoc: true, viewer: null },
        {
          fileId: null,
          draftKey: 'untitled:2',
          mode: 'edit',
          hasDoc: true,
          viewer: { id: 'docs/guide.pdf', name: 'guide.pdf', ext: 'pdf' },
        },
      ],
      1,
    );
    const loadedTabs = createSettingsStore().loadTabs();
    assert.equal(loadedTabs.activeIndex, 1);
    assert.equal(loadedTabs.tabs.length, 2);
    assert.equal(loadedTabs.tabs[0].fileId, 'notes/a.md');
    assert.equal(loadedTabs.tabs[1].viewer?.id, 'docs/guide.pdf');
  });
});
