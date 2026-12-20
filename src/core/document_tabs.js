/**
 * Open document tabs collection for Momo Web.
 * Mirrors lib/document/document_tabs.dart: each tab owns an independent
 * DocumentSession (text, undo/redo, mode, dirty state), link history, scroll line,
 * untitled draft slot, and an optional inline viewer (PDF / image) over the tab.
 */

import { createDocumentSession } from './document_session.js';

let nextTabSeq = 0;

function makeUntitledDraftKey() {
  nextTabSeq += 1;
  return `untitled:${Date.now()}-${nextTabSeq}`;
}

export function createDocumentTabs({ store = null } = {}) {
  const tabs = [];
  const unsubByTab = new Map();
  const listeners = new Set();
  let activeIndex = 0;
  let lastSavedJson = '';

  function emit() {
    for (const fn of listeners) fn();
  }

  function serializeState() {
    return {
      tabs: tabs.map((t) => ({
        fileId: t.fileId,
        draftKey: t.untitledDraftKey,
        mode: t.hasDoc ? t.session.mode : t.restoreMode,
        hasDoc: Boolean(t.hasDoc),
        viewer: t.viewer
          ? { id: t.viewer.id, name: t.viewer.name, ext: t.viewer.ext || '' }
          : null,
      })),
      activeIndex,
    };
  }

  function persist() {
    if (!store?.saveTabs) return;
    const state = serializeState();
    const json = JSON.stringify(state);
    if (json === lastSavedJson) return;
    lastSavedJson = json;
    store.saveTabs(state.tabs, state.activeIndex);
  }

  function syncActiveToSessionStore() {
    if (!store?.saveSession) return;
    const current = tabs[activeIndex];
    if (!current) return;
    store.saveSession({
      lastFileId: current.fileId || null,
      lastMode: current.hasDoc ? current.session.mode : current.restoreMode,
    });
  }

  function createTab({
    untitledDraftKey = 'untitled',
    hasDoc = false,
    viewer = null,
    restoreFileId = null,
    restoreMode = 'preview',
  } = {}) {
    nextTabSeq += 1;
    const session = createDocumentSession();
    if (restoreMode === 'preview' && !hasDoc) {
      session.setMode('preview');
    }
    const tab = {
      key: `tab-${nextTabSeq}`,
      untitledDraftKey,
      session,
      hasDoc: Boolean(hasDoc),
      viewer: viewer ? { id: viewer.id, name: viewer.name, ext: viewer.ext || '' } : null,
      history: [],
      line: 0,
      restoreFileId: restoreFileId || null,
      restoreMode: restoreMode === 'edit' ? 'edit' : 'preview',
      get fileId() {
        return session.id || this.restoreFileId;
      },
      get draftKey() {
        return session.id || this.restoreFileId || this.untitledDraftKey;
      },
      get label() {
        if (this.viewer) return this.viewer.name;
        if (this.hasDoc) return session.name;
        return 'Untitled';
      },
      get isDirty() {
        return !this.viewer && this.hasDoc && session.isDirty;
      },
    };

    const unsub = session.subscribe(() => {
      persist();
      if (tabs[activeIndex] === tab) {
        syncActiveToSessionStore();
      }
      emit();
    });
    unsubByTab.set(tab, unsub);
    return tab;
  }

  function detachTab(tab) {
    const unsub = unsubByTab.get(tab);
    if (unsub) {
      unsub();
      unsubByTab.delete(tab);
    }
  }

  // Hydrate initial tab list from persisted tabs if available.
  const saved = store?.loadTabs ? store.loadTabs() : { tabs: [], activeIndex: 0 };
  if (!saved.tabs.length) {
    tabs.push(createTab({ untitledDraftKey: 'untitled', hasDoc: false }));
  } else {
    for (const item of saved.tabs) {
      tabs.push(
        createTab({
          untitledDraftKey: item.draftKey || 'untitled',
          hasDoc: Boolean(item.hasDoc),
          viewer: item.viewer || null,
          restoreFileId: item.fileId || null,
          restoreMode: item.mode === 'edit' ? 'edit' : 'preview',
        }),
      );
    }
    activeIndex = Math.max(0, Math.min(saved.activeIndex, tabs.length - 1));
  }

  function indexOfFileId(id) {
    if (!id) return -1;
    const visible = tabs.findIndex((t) =>
      t.viewer ? t.viewer.id === id : t.fileId === id,
    );
    if (visible !== -1) return visible;
    return tabs.findIndex((t) => t.fileId === id);
  }

  function showViewer(viewer) {
    if (!viewer || !viewer.id) return;
    const current = tabs[activeIndex];
    current.viewer = {
      id: viewer.id,
      name: viewer.name,
      ext: viewer.ext || '',
    };
    persist();
    emit();
  }

  function closeViewer() {
    const current = tabs[activeIndex];
    if (!current?.viewer) return false;
    current.viewer = null;
    persist();
    emit();
    return true;
  }

  function setHasDoc(value, tab = tabs[activeIndex]) {
    if (!tab) return;
    tab.hasDoc = Boolean(value);
    if (!tab.hasDoc) {
      tab.restoreFileId = null;
    }
    persist();
    if (tabs[activeIndex] === tab) syncActiveToSessionStore();
    emit();
  }

  function addTab() {
    const current = tabs[activeIndex];
    if (tabs.length === 1 && !current.hasDoc && !current.viewer) {
      current.hasDoc = true;
      current.restoreFileId = null;
      current.history = [];
      current.line = 0;
      current.session.newDocument();
      persist();
      syncActiveToSessionStore();
      emit();
      return current;
    }
    const created = createTab({
      untitledDraftKey: makeUntitledDraftKey(),
      hasDoc: true,
      restoreMode: 'edit',
    });
    created.session.newDocument();
    tabs.push(created);
    activeIndex = tabs.length - 1;
    persist();
    syncActiveToSessionStore();
    emit();
    return created;
  }

  function select(index) {
    if (index < 0 || index >= tabs.length || index === activeIndex) return false;
    activeIndex = index;
    persist();
    syncActiveToSessionStore();
    emit();
    return true;
  }

  function removeAt(index) {
    if (index < 0 || index >= tabs.length) return null;
    const [removed] = tabs.splice(index, 1);
    detachTab(removed);
    if (tabs.length === 0) {
      tabs.push(createTab({ untitledDraftKey: 'untitled', hasDoc: false }));
      activeIndex = 0;
    } else if (index < activeIndex || index === activeIndex && activeIndex === tabs.length) {
      activeIndex = Math.max(0, activeIndex - 1);
    }
    return removed;
  }

  function closeAt(index = activeIndex) {
    if (index < 0 || index >= tabs.length) return null;
    const target = tabs[index];
    store?.clearDraft?.(target.draftKey);
    if (!target.fileId && target.untitledDraftKey !== target.draftKey) {
      store?.clearDraft?.(target.untitledDraftKey);
    }
    const removed = removeAt(index);
    persist();
    syncActiveToSessionStore();
    emit();
    return removed;
  }

  function dropTab(tab) {
    const idx = tabs.indexOf(tab);
    if (idx === -1) return false;
    removeAt(idx);
    persist();
    syncActiveToSessionStore();
    emit();
    return true;
  }

  function resetAll() {
    for (const t of tabs) detachTab(t);
    tabs.length = 0;
    tabs.push(createTab({ untitledDraftKey: 'untitled', hasDoc: false }));
    activeIndex = 0;
    persist();
    syncActiveToSessionStore();
    emit();
  }

  function handleFileDeleted(fileId) {
    if (!fileId) return { activeAffected: false };
    let activeAffected = false;
    for (const tab of [...tabs]) {
      const isActive = tab === tabs[activeIndex];
      if (tab.viewer?.id === fileId) {
        tab.viewer = null;
        if (isActive) activeAffected = true;
        else if (!tab.hasDoc) {
          removeAt(tabs.indexOf(tab));
          continue;
        }
      }
      tab.history = tab.history.filter((h) => h.id !== fileId);
      if (tab.fileId === fileId) {
        store?.clearDraft?.(fileId);
        if (isActive) {
          activeAffected = true;
        } else {
          removeAt(tabs.indexOf(tab));
        }
      }
    }
    persist();
    syncActiveToSessionStore();
    emit();
    return { activeAffected };
  }

  function handleFileRenamed(oldId, newId, newName) {
    if (!oldId || !newId) return;
    let changed = false;
    for (const tab of tabs) {
      if (tab.viewer?.id === oldId) {
        const dot = newName.lastIndexOf('.');
        const ext = dot >= 0 ? newName.slice(dot).toLowerCase() : tab.viewer.ext;
        tab.viewer = { id: newId, name: newName, ext };
        changed = true;
      }
      if (tab.session.id === oldId) {
        tab.session.renamed({ id: newId, name: newName });
        changed = true;
      } else if (tab.restoreFileId === oldId) {
        tab.restoreFileId = newId;
        changed = true;
      }
      for (const h of tab.history) {
        if (h.id === oldId) h.id = newId;
      }
    }
    if (changed) {
      persist();
      syncActiveToSessionStore();
      emit();
    }
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return {
    get tabs() {
      return [...tabs];
    },
    get count() {
      return tabs.length;
    },
    get activeIndex() {
      return activeIndex;
    },
    get active() {
      return tabs[activeIndex];
    },
    get showTabs() {
      const current = tabs[activeIndex];
      return tabs.length > 1 || Boolean(current?.hasDoc || current?.viewer);
    },
    indexOfFileId,
    showViewer,
    closeViewer,
    setHasDoc,
    addTab,
    select,
    closeAt,
    dropTab,
    resetAll,
    handleFileDeleted,
    handleFileRenamed,
    persist,
    subscribe,
  };
}
