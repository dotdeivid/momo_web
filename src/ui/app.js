/**
 * Main Momo Web application shell: coordinates document tabs, workspace, preview,
 * editor, sidebar, appearance, keyboard shortcuts and inline DocumentViewers.
 */

import { appearanceCssVars, clampTextScale, fontById, styleById, themeById } from '../config/themes.js';
import { createDocumentTabs } from '../core/document_tabs.js';
import {
  addRecentEntry,
  clearExternalFileHandle,
  clearExternalFileSnapshot,
  clearWorkspaceHandle,
  clearWorkspaceSnapshot,
  loadExternalFileHandle,
  loadExternalFileSnapshot,
  loadRecentSnapshot,
  loadRecents,
  loadWorkspaceHandle,
  loadWorkspaceSnapshot,
  removeRecentEntry,
  saveExternalFileHandle,
  saveExternalFileSnapshot,
  saveExternalFileSnapshotRef,
  saveWorkspaceHandle,
  saveWorkspaceSnapshot,
  saveWorkspaceSnapshotRef,
} from '../core/handle_store.js';
import * as MarkdownFormat from '../core/markdown_format.js';
import { createSettingsStore } from '../core/storage.js';
import { createWorkspace, extensionOf } from '../core/workspace.js';
import { findViewerForExtension } from '../features/document_viewer.js';
import { createLaserPointer } from '../preview/laser_pointer.js';
import { createPreviewEngine } from '../preview/preview_engine.js';
import {
  askFileName,
  askRecoverDraft,
  askUnsavedChanges,
  confirmClear,
  confirmDelete,
  openPopupMenu,
  showAboutDialog,
  showFindFileDialog,
  showRecentDialog,
  showThemeDialog,
} from './dialogs.js';
import { createEditorView } from './editor_view.js';
import { createFindBar } from './find_bar.js';
import { createFormatToolbar } from './format_toolbar.js';
import { iconSvg } from './icons.js';
import { createSidebar } from './sidebar.js';
import { showToast } from './toast.js';
import { createTopBar } from './top_bar.js';

const AUTOSAVE_DELAY_MS = 1500;
const SAVED_VISIBLE_MS = 2000;
const MOBILE_BREAKPOINT = 768;
const IMAGE_RESOLVE_CONCURRENCY = 4;

export function createApp({ mountEl, viewers = [] }) {
  const store = createSettingsStore();
  const extraExtensions = new Set();
  for (const v of viewers) {
    for (const ext of v.extensions || []) extraExtensions.add(ext);
  }
  const workspace = createWorkspace({ extraExtensions });
  const tabs = createDocumentTabs({ store });

  const activeTab = () => tabs.active;
  const activeSession = () => tabs.active.session;
  const hasActiveDoc = () => Boolean(tabs.active.hasDoc);
  const isViewing = () => Boolean(tabs.active.viewer);
  const activeHistory = () => tabs.active.history;

  const savedApp = store.loadAppearance();
  let appearance = {
    theme: themeById(savedApp.themeId),
    font: fontById(savedApp.fontId),
    style: styleById(savedApp.styleId),
    textScale: clampTextScale(savedApp.textScale ?? 1.0),
  };

  const savedSession = store.loadSession();

  let booting = true;
  let sidebarOpen =
    savedSession.sidebarOpen !== null
      ? savedSession.sidebarOpen
      : window.innerWidth >= MOBILE_BREAKPOINT;
  let currentFolder = savedSession.currentFolder || '';
  let entries = null;
  let recentEntries = [];
  let activeBacklinks = [];
  let findOpen = false;
  let laserOn = false;
  let barsHidden = false;
  let leftTab = false;
  let justSaved = false;
  /** Workspace or file copies being written (shows "Saving…", guards leaving). */
  let savingCount = 0;
  let savingToastDismiss = null;
  let autosaving = false;
  let draftTimer = null;
  let autosaveTimer = null;
  let savedTimer = null;
  let docGeneration = 0;
  let folderToastShown = false;

  // Inline viewer state for the active tab
  let activeViewerClose = null;
  let activeViewerRefresh = null;
  let mountedViewerTabKey = null;
  let mountedViewerFileId = null;
  let suppressViewerOnClose = false;

  const resolvedImages = new Map();
  let previewSearchStatus = { current: 0, total: 0 };
  let editorHits = [];
  let editorActiveHit = -1;

  // Serialized queue so rapid taps on tabs, links or files never interleave state transitions.
  let openChain = Promise.resolve();
  function runOpenSerial(fn) {
    const next = openChain.then(fn, fn);
    openChain = next.catch(() => {});
    return next;
  }

  // ---- Appearance ----------------------------------------------------------------------------

  function applyAppearance(next, { persist = false } = {}) {
    const prevDark = appearance.theme.isDark;
    const resolved = {
      ...next,
      textScale: clampTextScale(next.textScale ?? appearance.textScale ?? 1.0),
    };
    appearance = resolved;
    const root = document.documentElement;
    const vars = appearanceCssVars(resolved.theme, resolved.font, resolved.style, resolved.textScale);
    for (const [k, v] of Object.entries(vars)) {
      root.style.setProperty(k, v);
    }
    root.setAttribute('data-dark', resolved.theme.isDark ? 'true' : 'false');
    if (persist) {
      store.saveAppearance({
        themeId: resolved.theme.id,
        fontId: resolved.font.id,
        styleId: resolved.style.id,
        textScale: resolved.textScale,
      });
    }
    preview?.refreshMermaidForTheme(prevDark !== resolved.theme.isDark);
    activeViewerRefresh?.();
  }

  // ---- Shell DOM -----------------------------------------------------------------------------

  const shell = document.createElement('div');
  shell.className = 'app-shell';

  const mainCol = document.createElement('div');
  mainCol.className = 'main-column';

  const barsWrap = document.createElement('div');
  barsWrap.className = 'bars-wrap';

  const bodyStage = document.createElement('div');
  bodyStage.className = 'body-stage';

  // Welcome screen
  const welcomeView = document.createElement('section');
  welcomeView.className = 'welcome-view';
  welcomeView.innerHTML = `
    <div class="welcome-inner">
      <h1 class="welcome-title">Momo</h1>
      <p class="welcome-sub">A quiet Markdown reader and editor in your browser. Open a local folder or file to read with KaTeX math, Mermaid diagrams and VS Code styling.</p>
      <div class="welcome-actions">
        <button type="button" class="btn-primary" data-welcome="open">Open folder or file</button>
        <button type="button" class="btn-text" data-welcome="new">New document</button>
      </div>
      <div class="welcome-recents">
        <h2 class="welcome-recents-title">Recents</h2>
        <div class="welcome-recents-list"></div>
      </div>
      <p class="welcome-note">Local-only: files are read in your browser memory and are never uploaded to any server. Drop a folder or .md file anywhere.</p>
    </div>
  `;

  // Preview scroll + content
  const previewScroll = document.createElement('div');
  previewScroll.className = 'preview-scroll';
  previewScroll.hidden = true;
  const previewContent = document.createElement('main');
  previewContent.className = 'preview-content';
  previewScroll.appendChild(previewContent);

  // Inline viewer stage (covers active tab's editor/preview while keeping top bar & sidebar)
  const viewerStage = document.createElement('div');
  viewerStage.className = 'viewer-stage';
  viewerStage.hidden = true;

  // Drop overlay
  const dropOverlay = document.createElement('div');
  dropOverlay.className = 'drop-overlay';
  dropOverlay.textContent = 'Drop folder or Markdown file to open';
  dropOverlay.hidden = true;

  // Read-only Save a copy FAB
  const saveCopyFab = document.createElement('button');
  saveCopyFab.type = 'button';
  saveCopyFab.className = 'save-copy-fab';
  saveCopyFab.title = 'Save a copy';
  saveCopyFab.setAttribute('aria-label', 'Save a copy');
  saveCopyFab.innerHTML = iconSvg('save', 22);
  saveCopyFab.hidden = true;
  saveCopyFab.addEventListener('click', () => void saveCopy());

  // ---- Subcomponents -------------------------------------------------------------------------

  const editorView = createEditorView({
    onTyping(val) {
      const sess = activeSession();
      sess.recordTyping(val);
      scheduleDraft();
      scheduleAutosave();
      if (findOpen && sess.mode === 'edit') searchEditor(findBar.query, { keepActive: true });
    },
    onAtomicValue(val) {
      const sess = activeSession();
      sess.applyAtomic(val);
      scheduleDraft();
      scheduleAutosave();
      if (findOpen && sess.mode === 'edit') searchEditor(findBar.query, { keepActive: true });
    },
  });
  editorView.el.hidden = true;

  const laser = createLaserPointer({ scrollContainer: previewScroll });

  const preview = createPreviewEngine({
    container: previewContent,
    scrollContainer: previewScroll,
    callbacks: {
      onSearchStatus(status) {
        previewSearchStatus = status;
        if (findOpen && activeSession().mode === 'preview') findBar.setStatus(status);
      },
      onLink(href) {
        void handleLink(href);
      },
      onImageRequests(srcs) {
        void handleImageRequests(srcs);
      },
      async onCopy(text) {
        try {
          await navigator.clipboard.writeText(text);
          showToast('Copied');
        } catch {
          showToast('Could not copy.');
        }
      },
      onTask({ line, checked }) {
        const sess = activeSession();
        const nextText = MarkdownFormat.setTaskChecked(sess.text, line, checked);
        if (nextText !== null) {
          sess.applyAtomic({
            text: nextText,
            start: sess.selectionStart,
            end: sess.selectionEnd,
          });
          preview.render(sess.text);
          scheduleDraft();
          scheduleAutosave();
        }
      },
      onScrollDir(dir) {
        if (!hasActiveDoc() || isViewing() || activeSession().mode !== 'preview') return;
        const nextHidden = dir === 'down';
        if (nextHidden !== barsHidden) {
          barsHidden = nextHidden;
          renderChrome();
        }
      },
      onBacklink(index) {
        if (index < 0 || index >= activeBacklinks.length) return;
        void openById(activeBacklinks[index].id, { fromLink: true });
      },
    },
  });

  const topBar = createTopBar({
    onFiles() {
      sidebarOpen = !sidebarOpen;
      store.saveSession({ sidebarOpen });
      if (sidebarOpen) void refreshWorkspace();
      renderChrome();
    },
    onBack() {
      void goBack();
    },
    onSelectTab(index) {
      void switchTab(index);
    },
    onCloseTab(index) {
      void closeTabAt(index);
    },
    onAddTab() {
      void addNewTab();
    },
    onUndo() {
      const sess = activeSession();
      if (sess.undo()) {
        editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd);
        if (sess.mode === 'preview') preview.render(sess.text);
        scheduleDraft();
        scheduleAutosave();
      }
    },
    onRedo() {
      const sess = activeSession();
      if (sess.redo()) {
        editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd);
        if (sess.mode === 'preview') preview.render(sess.text);
        scheduleDraft();
        scheduleAutosave();
      }
    },
    onLaser() {
      laserOn = !laserOn;
      renderChrome();
    },
    onSearch() {
      openSearch();
    },
    onToggleMode() {
      void toggleMode();
    },
    onMenuAction(action) {
      void handleMenuAction(action);
    },
  });

  const formatHandlers = {
    getRecentLanguages: () => store.getRecentLanguages(),
    onHeading: (level) => applyFormat((v) => MarkdownFormat.heading(v, level)),
    onBold: () => applyFormat(MarkdownFormat.bold),
    onItalic: () => applyFormat(MarkdownFormat.italic),
    onInlineCode: () => applyFormat(MarkdownFormat.inlineCode),
    onCodeBlock: (lang) => {
      applyFormat((v) => MarkdownFormat.codeBlock(v, lang));
      store.addRecentLanguage(lang);
    },
    onLink: () => applyFormat(MarkdownFormat.link),
    onImage: () => void insertImage(),
    onTask: () => applyFormat(MarkdownFormat.task),
  };

  const formatTop = createFormatToolbar({ extraClass: 'format-toolbar-top', ...formatHandlers });
  const formatBottom = createFormatToolbar({
    extraClass: 'format-toolbar-bottom',
    ...formatHandlers,
  });
  formatTop.setVisible(false);
  formatBottom.setVisible(false);

  const findBar = createFindBar({
    onChanged(q) {
      runSearch(q);
    },
    onStep(delta) {
      stepSearch(delta);
    },
    onClose() {
      closeFind();
    },
  });

  const sidebar = createSidebar({
    onFolderChange(nextFolder) {
      currentFolder = nextFolder;
      store.saveSession({ currentFolder });
      renderChrome();
    },
    onOpenEntry(entry, query) {
      void openFromSidebar(entry, query);
    },
    onManageEntry(entry, action) {
      void manageFromSidebar(entry, action);
    },
    onAdd(asFolder) {
      void addToWorkspace(asFolder);
    },
    onOpenFolder() {
      if (window.innerWidth < MOBILE_BREAKPOINT) {
        sidebarOpen = false;
        renderChrome();
      }
      void chooseFolder();
    },
    onOpenFile() {
      if (window.innerWidth < MOBILE_BREAKPOINT) {
        sidebarOpen = false;
        renderChrome();
      }
      void openSingleFile();
    },
    onRefresh() {
      void refreshWorkspace({ notify: true });
    },
    searchContent: (q) => workspace.searchContent(q),
  });

  sidebar.scrimEl.addEventListener('click', () => {
    sidebarOpen = false;
    renderChrome();
  });

  welcomeView.addEventListener('click', (ev) => {
    const recentBtn = ev.target.closest('[data-recent-id]');
    if (recentBtn) {
      void openRecent(recentBtn.getAttribute('data-recent-id'));
      return;
    }
    const btn = ev.target.closest('[data-welcome]');
    if (!btn) return;
    const action = btn.getAttribute('data-welcome');
    if (action === 'open') {
      openPopupMenu({
        anchor: btn,
        groups: [
          [
            { id: 'folder', label: 'Folder…' },
            { id: 'file', label: 'File…' },
          ],
        ],
        onSelect: (id) => {
          if (id === 'folder') void chooseFolder();
          else if (id === 'file') void openSingleFile();
        },
      });
    } else if (action === 'new') void startNewDocument();
  });

  const recentsWrap = welcomeView.querySelector('.welcome-recents');
  const recentsList = welcomeView.querySelector('.welcome-recents-list');

  function renderWelcomeRecents() {
    if (!recentsWrap || !recentsList) return;
    recentsList.textContent = '';
    if (!recentEntries.length) {
      const emptyEl = document.createElement('p');
      emptyEl.className = 'welcome-recents-empty';
      emptyEl.textContent = 'No recent workspaces yet.';
      recentsList.appendChild(emptyEl);
      return;
    }
    for (const item of recentEntries) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'welcome-recent-item';
      btn.setAttribute('data-recent-id', item.id);
      btn.innerHTML = iconSvg(item.kind === 'folder' ? 'folder' : 'description', 16);

      const nameEl = document.createElement('span');
      nameEl.className = 'welcome-recent-name';
      nameEl.textContent = item.name;

      const kindEl = document.createElement('span');
      kindEl.className = 'welcome-recent-kind';
      kindEl.textContent = item.kind === 'folder' ? 'Folder' : 'File';

      btn.append(nameEl, kindEl);
      recentsList.appendChild(btn);
    }
  }

  barsWrap.append(topBar.el, formatTop.el, findBar.el);
  bodyStage.append(welcomeView, editorView.el, previewScroll, viewerStage);
  mainCol.append(barsWrap, bodyStage, formatBottom.el);
  shell.append(sidebar.scrimEl, sidebar.el, mainCol, saveCopyFab, dropOverlay);

  applyAppearance(appearance, { persist: false });
  mountEl.innerHTML = '';
  mountEl.appendChild(shell);

  // ---- State rendering -----------------------------------------------------------------------

  function renderChrome() {
    const tab = activeTab();
    const sess = tab.session;
    const hasDoc = Boolean(tab.hasDoc);
    const viewing = Boolean(tab.viewer);
    const previewing = sess.mode === 'preview';
    const editing = hasDoc && !viewing && !previewing;
    const hasWorkspace = workspace.hasWorkspace;

    welcomeView.hidden = booting || hasDoc || viewing;
    editorView.el.hidden = !editing;
    previewScroll.hidden = !(hasDoc && !viewing && previewing);
    viewerStage.hidden = !viewing;
    sidebar.el.hidden = !hasWorkspace;
    sidebar.scrimEl.hidden = !hasWorkspace;

    formatTop.setVisible(editing);
    formatBottom.setVisible(editing);
    laser.setEnabled(laserOn && hasDoc && !viewing && previewing);

    const hideBars = barsHidden && hasDoc && !viewing && previewing;
    topBar.update({
      tabs: tabs.tabs.map((t) => ({
        name: t.label,
        dirty: t.isDirty,
      })),
      currentTab: tabs.activeIndex,
      showTabs: !booting && tabs.showTabs,
      viewing,
      hasDoc,
      canShowSidebar: hasWorkspace,
      canFindFiles: hasWorkspace,
      hasHistory: tab.history.length > 0,
      dirty: sess.isDirty,
      saved: justSaved,
      saving: savingCount > 0,
      readOnly: sess.readOnly,
      canUndo: sess.canUndo,
      canRedo: sess.canRedo,
      laserOn,
      previewing,
      hidden: hideBars,
    });
    findBar.setHidden(hideBars);

    saveCopyFab.hidden = !(hasDoc && !viewing && sess.readOnly && sess.isDirty);
    saveCopyFab.classList.toggle('edit-phone', editing);

    const currentSidebarId = viewing ? tab.viewer.id : hasDoc ? sess.id : null;
    sidebar.update({
      workspaceName: workspace.workspaceName,
      entries,
      folder: currentFolder,
      currentId: currentSidebarId,
      outsideWorkspace:
        Boolean(currentSidebarId) &&
        workspace.hasWorkspace &&
        !workspace.isInWorkspace(currentSidebarId),
      canManage: workspace.canManageFiles(),
      canRefresh: workspace.hasWritableFolder,
      open: hasWorkspace && sidebarOpen,
    });
  }

  tabs.subscribe(() => {
    renderChrome();
  });

  // ---- Inline Viewer Management --------------------------------------------------------------

  function unmountViewerDOM({ notifyModel = false } = {}) {
    if (activeViewerClose) {
      const prevSuppress = suppressViewerOnClose;
      suppressViewerOnClose = !notifyModel;
      try {
        activeViewerClose();
      } finally {
        suppressViewerOnClose = prevSuppress;
      }
    }
    activeViewerClose = null;
    activeViewerRefresh = null;
    mountedViewerTabKey = null;
    mountedViewerFileId = null;
    viewerStage.textContent = '';
  }

  async function syncActiveViewer() {
    const tab = activeTab();
    const v = tab.viewer;
    if (!v) {
      unmountViewerDOM({ notifyModel: false });
      return;
    }
    if (mountedViewerTabKey === tab.key && mountedViewerFileId === v.id) {
      return;
    }
    unmountViewerDOM({ notifyModel: false });
    const ext = v.ext ? v.ext.replace(/^\./, '') : extensionOf(v.name);
    const viewerPlugin = findViewerForExtension(viewers, ext);
    if (!viewerPlugin) {
      tabs.closeViewer();
      return;
    }
    mountedViewerTabKey = tab.key;
    mountedViewerFileId = v.id;
    await viewerPlugin.open({
      container: viewerStage,
      entry: v,
      readBytes: (id) => workspace.readBytes(id),
      getAppearance: () => appearance,
      isOriginal: (id) => store.isPdfOriginal(id),
      setOriginal: (id, val) => store.setPdfOriginal(id, val),
      onToast: (msg) => showToast(msg),
      registerClose: (fn) => {
        activeViewerClose = fn;
      },
      registerRefresh: (fn) => {
        activeViewerRefresh = fn;
      },
      onClose: () => {
        activeViewerClose = null;
        activeViewerRefresh = null;
        mountedViewerTabKey = null;
        mountedViewerFileId = null;
        if (!suppressViewerOnClose) {
          tabs.closeViewer();
          enterActiveTabContent();
        }
      },
    });
    renderChrome();
  }

  // ---- Document, Tabs & Workspace Workflows --------------------------------------------------

  function confirmSaved() {
    if (savedTimer !== null) clearTimeout(savedTimer);
    justSaved = true;
    renderChrome();
    savedTimer = setTimeout(() => {
      justSaved = false;
      renderChrome();
    }, SAVED_VISIBLE_MS);
  }

  function writeDraftForTab(tab) {
    if (!tab || !tab.hasDoc) return;
    const key = tab.draftKey;
    if (tab.session.isDirty) {
      store.saveDraft({
        key,
        name: tab.session.name,
        text: tab.session.text,
      });
    } else {
      store.clearDraft(key);
    }
  }

  function writeDraftNow() {
    if (draftTimer !== null) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    writeDraftForTab(activeTab());
  }

  function flushAllTabs() {
    if (draftTimer !== null) {
      clearTimeout(draftTimer);
      draftTimer = null;
    }
    rememberPosition();
    for (const t of tabs.tabs) {
      writeDraftForTab(t);
    }
    persistSessionNow();
    tabs.persist();
  }

  function scheduleDraft() {
    if (draftTimer !== null) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      draftTimer = null;
      writeDraftForTab(activeTab());
    }, 800);
  }

  function persistSessionNow() {
    const tab = activeTab();
    const sess = tab.session;
    store.saveSession({
      lastFileId: tab.hasDoc ? sess.id : null,
      lastMode: tab.hasDoc ? sess.mode : 'preview',
      currentFolder,
      sidebarOpen,
    });
    tabs.persist();
  }

  function rememberPosition() {
    const tab = activeTab();
    if (!tab.hasDoc || tab.viewer) return;
    const sess = tab.session;
    const line = sess.mode === 'preview' ? preview.topLine() : editorView.topLine();
    tab.line = line;
    if (sess.id) {
      store.setPosition(sess.id, line);
    }
  }

  function resetImages() {
    docGeneration++;
    folderToastShown = false;
    resolvedImages.clear();
    workspace.revokeBlobUrls();
    preview.resetImages();
    activeBacklinks = [];
    preview.setBacklinks([]);
  }

  async function updateBacklinks() {
    const id = hasActiveDoc() && !isViewing() ? activeSession().id : null;
    if (!id || !workspace.hasWorkspace || !workspace.isInWorkspace(id)) {
      activeBacklinks = [];
      preview.setBacklinks([]);
      return;
    }
    const gen = docGeneration;
    try {
      const found = await workspace.backlinksTo(id);
      if (gen !== docGeneration) return;
      activeBacklinks = found;
      preview.setBacklinks(found.map((e) => ({ name: e.name, folder: e.folder })));
    } catch {
      // Leave backlinks hidden on error.
    }
  }

  async function flushPendingAutosaveForTab(tab) {
    if (!tab?.hasDoc) return;
    const sess = tab.session;
    if (sess.readOnly || sess.isUntitled || !sess.isDirty || !sess.id) return;
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    const targetId = sess.id;
    const targetName = sess.name;
    const snapshot = sess.text;
    try {
      await workspace.writeDocument(targetId, sess.textForSave);
      if (sess.id === targetId) {
        sess.markSaved({ id: targetId, name: targetName, savedText: snapshot });
        if (!sess.isDirty) store.clearDraft(targetId);
      }
    } catch {
      if (sess.id === targetId) sess.markReadOnly();
    }
  }

  function leaveActiveTab({ skipDraft = false } = {}) {
    rememberPosition();
    if (!skipDraft) writeDraftNow();
    void flushPendingAutosaveForTab(activeTab());
    if (autosaveTimer !== null) {
      clearTimeout(autosaveTimer);
      autosaveTimer = null;
    }
    justSaved = false;
    unmountViewerDOM({ notifyModel: false });
    resetImages();
    laser.clear();
    barsHidden = false;
    closeFind();
  }

  function enterActiveTabContent({ anchor = '' } = {}) {
    const tab = activeTab();
    const sess = tab.session;

    if (tab.viewer) {
      showInSidebar(tab.viewer.id);
      renderChrome();
      void syncActiveViewer();
      return;
    }

    unmountViewerDOM({ notifyModel: false });

    if (!tab.hasDoc) {
      editorView.setValue('', 0, 0, { preserveScroll: false });
      renderChrome();
      return;
    }

    editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd, {
      preserveScroll: false,
    });
    if (sess.id) showInSidebar(sess.id);
    const savedLine = sess.id ? store.getPosition(sess.id) || tab.line : tab.line;
    persistSessionNow();
    renderChrome();

    if (sess.mode === 'preview') {
      preview.render(sess.text, { force: true });
      requestAnimationFrame(() => {
        if (!anchor || !preview.scrollToAnchor(anchor)) {
          preview.scrollToLine(savedLine);
        }
      });
      void updateBacklinks();
    } else {
      requestAnimationFrame(() => {
        editorView.scrollToLine(savedLine);
        editorView.focus();
      });
    }
  }

  async function _activateTab(index) {
    if (index < 0 || index >= tabs.count || index === tabs.activeIndex) return;
    leaveActiveTab();
    tabs.select(index);
    enterActiveTabContent();
  }

  function switchTab(index) {
    return runOpenSerial(() => _activateTab(index));
  }

  function addNewTab() {
    return runOpenSerial(async () => {
      leaveActiveTab();
      tabs.addTab();
      enterActiveTabContent();
    });
  }

  function closeTabAt(index) {
    return runOpenSerial(async () => {
      if (index < 0 || index >= tabs.count) return;
      if (index !== tabs.activeIndex) {
        await _activateTab(index);
      }
      if (!(await confirmDiscard())) return;
      leaveActiveTab({ skipDraft: true });
      tabs.closeAt(tabs.activeIndex);
      enterActiveTabContent();
    });
  }

  async function confirmDiscard() {
    const tab = activeTab();
    const sess = tab.session;
    if (!tab.hasDoc || !sess.isDirty) return true;
    const choice = await askUnsavedChanges(sess.name);
    if (choice === 'save') return saveDocument();
    if (choice === 'discard') {
      store.clearDraft(tab.draftKey);
      return true;
    }
    return false;
  }

  async function confirmDiscardAllTabs() {
    for (let i = 0; i < tabs.count; i++) {
      const t = tabs.tabs[i];
      if (t.hasDoc && t.session.isDirty) {
        await _activateTab(i);
        if (!(await confirmDiscard())) return false;
      }
    }
    return true;
  }

  async function offerDraftRecoveryForActiveTab() {
    const tab = activeTab();
    const sess = tab.session;
    const expectedKey = tab.draftKey;
    const draft = store.getDraft(expectedKey);
    if (!draft) return;
    if (tab.hasDoc && draft.text === sess.text) {
      store.clearDraft(expectedKey);
      return;
    }
    const recover = await askRecoverDraft(draft.name);
    if (!recover) {
      store.clearDraft(expectedKey);
      return;
    }
    if (!tab.hasDoc) {
      tabs.setHasDoc(true, tab);
      sess.newDocument();
    }
    sess.setMode('edit');
    sess.applyAtomic({ text: draft.text, start: draft.text.length, end: draft.text.length });
    editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd, {
      preserveScroll: false,
    });
    persistSessionNow();
    renderChrome();
  }

  async function loadDocumentIntoActiveTab(file, { initialMode = 'preview', anchor = '' } = {}) {
    const tab = activeTab();
    const sess = tab.session;
    rememberPosition();
    unmountViewerDOM({ notifyModel: false });
    tabs.closeViewer();
    resetImages();
    laser.clear();
    barsHidden = false;
    tab.restoreFileId = null;
    tabs.setHasDoc(true, tab);
    sess.load(file);
    if (initialMode === 'edit') sess.setMode('edit');
    closeFind();
    enterActiveTabContent({ anchor });
  }

  async function _openById(
    id,
    { fromLink = false, fromBack = false, initialMode = 'preview', anchor = '' } = {},
  ) {
    const existingIdx = tabs.indexOfFileId(id);
    if (existingIdx !== -1 && existingIdx !== tabs.activeIndex) {
      await _activateTab(existingIdx);
      if (activeTab().viewer && activeTab().viewer.id !== id) {
        tabs.closeViewer();
        enterActiveTabContent({ anchor });
      } else if (anchor && activeSession().mode === 'preview') {
        preview.scrollToAnchor(anchor);
      }
      return true;
    }
    if (existingIdx === tabs.activeIndex && activeTab().viewer && activeTab().fileId === id) {
      tabs.closeViewer();
      enterActiveTabContent({ anchor });
      return true;
    }

    if (!(await confirmDiscard())) return false;
    const tab = activeTab();
    const previousId = tab.hasDoc ? tab.session.id : null;
    try {
      const file = await workspace.readDocument(id);
      await loadDocumentIntoActiveTab(file, { initialMode, anchor });
      if (fromLink && previousId && previousId !== id) {
        tab.history.push({ id: previousId });
        renderChrome();
      } else if (!fromBack && !fromLink) {
        tab.history.length = 0;
        renderChrome();
      }
      return true;
    } catch (err) {
      showToast(err?.message || 'Could not open the file.');
      return false;
    }
  }

  function openById(id, opts) {
    return runOpenSerial(() => _openById(id, opts));
  }

  function goBack() {
    return runOpenSerial(async () => {
      if (isViewing()) {
        unmountViewerDOM({ notifyModel: false });
        tabs.closeViewer();
        enterActiveTabContent();
        return;
      }
      const hist = activeHistory();
      if (!hist.length) return;
      const prev = hist[hist.length - 1];
      const prevId = typeof prev === 'string' ? prev : prev.id;
      const ok = await _openById(prevId, { fromBack: true });
      if (ok) {
        hist.pop();
        renderChrome();
      }
    });
  }

  function startNewDocument() {
    return runOpenSerial(async () => {
      if (isViewing()) {
        unmountViewerDOM({ notifyModel: false });
        tabs.closeViewer();
      }
      if (!(await confirmDiscard())) return;
      const tab = activeTab();
      rememberPosition();
      resetImages();
      laser.clear();
      tab.history.length = 0;
      tab.line = 0;
      tab.restoreFileId = null;
      barsHidden = false;
      tabs.setHasDoc(true, tab);
      tab.session.newDocument();
      editorView.setValue('', 0, 0, { preserveScroll: false });
      closeFind();
      persistSessionNow();
      renderChrome();
      requestAnimationFrame(() => editorView.focus());
    });
  }

  /** Runs [work] while the top bar shows "Saving…" and a visible toast guards leaving. */
  async function whileSaving(work) {
    savingCount += 1;
    if (savingCount === 1) {
      savingToastDismiss = showToast('Saving project', {
        subtitle: 'Do not close the tab until saving finishes',
        spinner: true,
        duration: 0,
      });
      renderChrome();
    }
    try {
      return await work();
    } finally {
      savingCount -= 1;
      if (savingCount === 0) {
        savingToastDismiss?.();
        savingToastDismiss = null;
        renderChrome();
      }
    }
  }

  /**
   * Remembers the open folder for the next visit. With a File System Access handle that is
   * a small reference. Without one (Android) the folder's files are copied, which takes a
   * few seconds: the recent entry is written first, the copy once, and [reuseSnapshot]
   * (the folder was just restored from its own copy) skips copying it again.
   */
  function persistWorkspaceStorage({ reuseSnapshot = false } = {}) {
    return whileSaving(async () => {
      const rootHandle = workspace.getRootHandle();
      if (rootHandle) {
        await Promise.all([saveWorkspaceHandle(rootHandle), clearWorkspaceSnapshot()]);
        recentEntries = await addRecentEntry({
          kind: 'folder',
          name: workspace.workspaceName || rootHandle.name,
          handle: rootHandle,
        });
        renderWelcomeRecents();
        return;
      }
      await clearWorkspaceHandle();
      if (!workspace.hasWorkspace) {
        await clearWorkspaceSnapshot();
        return;
      }
      const name = workspace.workspaceName;
      recentEntries = await addRecentEntry({ kind: 'folder', name, hasSnapshot: true });
      renderWelcomeRecents();
      if (reuseSnapshot) {
        await saveWorkspaceSnapshotRef(name);
        return;
      }
      const snapshot = await workspace.exportSnapshot();
      if (snapshot) await saveWorkspaceSnapshot(snapshot);
    });
  }

  /**
   * Incrementally appends newly added workspace items to the existing Android/fallback
   * snapshot so "Add to workspace" does not re-read every untouched file in the folder.
   */
  function appendWorkspaceSnapshotItems(addedIds) {
    if (!Array.isArray(addedIds) || !addedIds.length) return Promise.resolve();
    return whileSaving(async () => {
      const name = workspace.workspaceName;
      if (!name) return;
      const existing = await loadWorkspaceSnapshot();
      if (!existing || existing.name !== name || !Array.isArray(existing.items)) {
        recentEntries = await addRecentEntry({ kind: 'folder', name, hasSnapshot: true });
        renderWelcomeRecents();
        const full = await workspace.exportSnapshot();
        if (full) await saveWorkspaceSnapshot(full);
        return;
      }
      const delta = await workspace.exportSnapshotItems(addedIds);
      if (!delta.length) return;
      const deltaById = new Map(delta.map((d) => [d.id, d]));
      const merged = existing.items.filter((item) => item && !deltaById.has(item.id));
      let totalBytes = merged.reduce(
        (sum, item) => sum + (item.bytes?.byteLength ?? item.blob?.size ?? 0),
        0,
      );
      const MAX_TOTAL = 100 * 1024 * 1024;
      for (const item of delta) {
        const sz = item.bytes?.byteLength ?? 0;
        if (totalBytes + sz > MAX_TOTAL) break;
        totalBytes += sz;
        merged.push(item);
      }
      recentEntries = await addRecentEntry({ kind: 'folder', name, hasSnapshot: true });
      renderWelcomeRecents();
      await saveWorkspaceSnapshot({ name, items: merged });
    });
  }

  /**
   * Same as [persistWorkspaceStorage], for a single file opened outside a folder. [reuseName]
   * (the file was just restored from its own copy) only points to that copy again.
   */
  function persistExternalStorage(fileId, { reuseName = null } = {}) {
    return whileSaving(async () => {
      const handle = workspace.getExternalHandle(fileId);
      if (handle) {
        await Promise.all([saveExternalFileHandle(handle), clearExternalFileSnapshot()]);
        recentEntries = await addRecentEntry({
          kind: 'file',
          name: handle.name,
          handle,
        });
        renderWelcomeRecents();
        return;
      }
      await clearExternalFileHandle();
      if (reuseName) {
        recentEntries = await addRecentEntry({ kind: 'file', name: reuseName, hasSnapshot: true });
        renderWelcomeRecents();
        await saveExternalFileSnapshotRef(reuseName);
        return;
      }
      const snapshot = await workspace.exportExternalSnapshot(fileId);
      if (!snapshot) return;
      recentEntries = await addRecentEntry({ kind: 'file', name: snapshot.name, hasSnapshot: true });
      renderWelcomeRecents();
      await saveExternalFileSnapshot(snapshot);
    });
  }

  async function chooseFolder() {
    if (!(await confirmDiscardAllTabs())) return;
    const picked = await workspace.openFolder();
    if (!picked) return;
    leaveActiveTab({ skipDraft: true });
    tabs.resetAll();
    const persistPromise = Promise.all([
      persistWorkspaceStorage(),
      clearExternalFileHandle(),
      clearExternalFileSnapshot(),
    ]);
    entries = workspace.listEntries();
    currentFolder = '';
    sidebarOpen = true;
    persistSessionNow();
    if (entries && entries.length) {
      const firstMd = entries.find((e) => !findViewerForExtension(viewers, e.ext));
      if (firstMd) {
        await _openById(firstMd.id);
        if (window.innerWidth < MOBILE_BREAKPOINT) sidebarOpen = false;
        persistSessionNow();
        renderChrome();
        await persistPromise;
        return;
      }
    }
    renderChrome();
    await persistPromise;
  }

  async function addToWorkspace(asFolder) {
    if (!workspace.hasWorkspace) return;
    try {
      const added = await workspace.addToWorkspace({
        folderPath: currentFolder,
        asFolder,
      });
      if (!added) return;
      entries = workspace.listEntries();
      renderChrome();
      if (hasActiveDoc() && !isViewing()) void updateBacklinks();
      if (!workspace.getRootHandle()) void appendWorkspaceSnapshotItems(added.ids);
      const filesLabel = added.files === 1 ? '1 file' : `${added.files} files`;
      showToast(
        asFolder
          ? `Added ${added.names[0]} (${filesLabel}).`
          : added.names.length === 1
            ? `Added ${added.names[0]}.`
            : `Added ${filesLabel}.`,
      );
    } catch {
      showToast('Could not add everything. Check the folder and try again.');
      entries = workspace.listEntries();
      renderChrome();
    }
  }

  async function refreshWorkspace({ notify = false } = {}) {
    if (!workspace.hasWritableFolder) return;
    try {
      await workspace.refreshFromHandle();
      entries = workspace.listEntries();
      const folderGone =
        currentFolder &&
        !(entries || []).some(
          (e) => e.folder === currentFolder || e.folder.startsWith(`${currentFolder}/`),
        );
      if (folderGone) currentFolder = '';
      renderChrome();
      if (hasActiveDoc() && !isViewing()) void updateBacklinks();
      if (notify) showToast('Folder refreshed');
    } catch {
      if (notify) showToast('Could not refresh the folder.');
    }
  }

  function openSingleFile() {
    return runOpenSerial(async () => {
      if (!(await confirmDiscard())) return;
      try {
        const file = await workspace.openSingleFile();
        if (!file) return;
        const persistPromise = persistExternalStorage(file.id);
        activeTab().history.length = 0;
        await loadDocumentIntoActiveTab(file);
        if (window.innerWidth < MOBILE_BREAKPOINT) sidebarOpen = false;
        persistSessionNow();
        renderChrome();
        await persistPromise;
      } catch (err) {
        showToast(err?.message || 'Could not open the file.');
      }
    });
  }

  function withMarkdownExt(entered) {
    const lower = entered.toLowerCase();
    return lower.endsWith('.md') || lower.endsWith('.markdown') ? entered : `${entered}.md`;
  }

  function renamedName(original, entered) {
    const ext = extensionOf(original);
    if (ext === 'md' || ext === 'markdown' || !ext) return withMarkdownExt(entered);
    return extensionOf(entered) === ext ? entered : `${entered}.${ext}`;
  }

  async function saveDocument() {
    const tab = activeTab();
    const sess = tab.session;
    if (!tab.hasDoc) return false;
    if (sess.readOnly) return saveCopy();
    if (sess.isUntitled) {
      return workspace.hasWritableFolder ? saveInWorkspace() : saveAs();
    }
    try {
      const snapshot = sess.text;
      await workspace.writeDocument(sess.id, sess.textForSave);
      sess.markSaved({ id: sess.id, name: sess.name, savedText: snapshot });
      if (!sess.isDirty) store.clearDraft(tab.draftKey);
      confirmSaved();
      return true;
    } catch {
      sess.markReadOnly();
      return saveCopy();
    }
  }

  async function saveCopy() {
    if (workspace.hasWritableFolder) {
      return saveInWorkspace({
        title: 'Save a copy',
        message: "This file can't be modified. Save a copy to your folder?",
      });
    }
    return saveAs();
  }

  async function saveInWorkspace({ title = 'Save document', message = null } = {}) {
    const tab = activeTab();
    const sess = tab.session;
    const prevDraftKey = tab.draftKey;
    const entered = await askFileName({
      title,
      message,
      initial: sess.suggestedFileName,
      actionLabel: 'Save',
    });
    if (!entered) return false;
    const fileName = withMarkdownExt(entered);
    try {
      const snapshot = sess.text;
      const ref = await workspace.createInWorkspace(fileName, sess.textForSave);
      entries = workspace.listEntries();
      sess.markSaved({ id: ref.id, name: ref.name, savedText: snapshot });
      store.clearDraft(prevDraftKey);
      store.clearDraft(ref.id);
      persistSessionNow();
      confirmSaved();
      renderChrome();
      return true;
    } catch {
      showToast('Could not save in folder.', {
        actionLabel: 'Save as',
        onAction: () => void saveAs(),
      });
      return false;
    }
  }

  async function saveAs() {
    const tab = activeTab();
    const sess = tab.session;
    const prevDraftKey = tab.draftKey;
    try {
      const snapshot = sess.text;
      const res = await workspace.saveAsFile(sess.suggestedFileName, sess.textForSave);
      if (!res) return false;
      if (res.downloaded) {
        showToast(`Downloaded ${res.name}`);
        confirmSaved();
        return true;
      }
      sess.markSaved({ id: res.id, name: res.name, savedText: snapshot });
      store.clearDraft(prevDraftKey);
      store.clearDraft(res.id);
      persistSessionNow();
      confirmSaved();
      return true;
    } catch {
      showToast('Could not save the file.');
      return false;
    }
  }

  function scheduleAutosave() {
    if (autosaveTimer !== null) clearTimeout(autosaveTimer);
    const sess = activeSession();
    if (!hasActiveDoc() || sess.readOnly || sess.isUntitled || !sess.isDirty) return;
    autosaveTimer = setTimeout(() => void runAutosave(), AUTOSAVE_DELAY_MS);
  }

  async function runAutosave() {
    const tab = activeTab();
    const sess = tab.session;
    if (autosaving || !tab.hasDoc || sess.readOnly || sess.isUntitled || !sess.isDirty) {
      return;
    }
    autosaving = true;
    const targetId = sess.id;
    const targetName = sess.name;
    const snapshot = sess.text;
    try {
      await workspace.writeDocument(targetId, sess.textForSave);
      if (sess.id === targetId) {
        sess.markSaved({ id: targetId, name: targetName, savedText: snapshot });
        if (!sess.isDirty) {
          store.clearDraft(targetId);
          if (tab === activeTab()) confirmSaved();
        }
      }
    } catch {
      if (sess.id === targetId) sess.markReadOnly();
    } finally {
      autosaving = false;
      if (tab === activeTab() && sess.id === targetId && !sess.readOnly && sess.isDirty) {
        scheduleAutosave();
      }
    }
  }

  async function toggleMode() {
    if (!hasActiveDoc() || isViewing()) return;
    const sess = activeSession();
    barsHidden = false;
    if (sess.mode === 'preview') {
      const line = preview.topLine();
      sess.setMode('edit');
      editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd, {
        preserveScroll: false,
      });
      renderChrome();
      requestAnimationFrame(() => {
        editorView.scrollToLine(line);
        editorView.focus();
      });
    } else {
      const line = editorView.topLine();
      editorView.blur();
      sess.setMode('preview');
      renderChrome();
      preview.render(sess.text);
      requestAnimationFrame(() => preview.scrollToLine(line));
      void updateBacklinks();
    }
    persistSessionNow();
    if (findOpen) runSearch(findBar.query);
  }

  function applyFormat(op) {
    const sess = activeSession();
    if (!hasActiveDoc() || isViewing() || sess.mode !== 'edit') return;
    const current = editorView.getValue();
    const next = op(current);
    sess.applyAtomic(next);
    editorView.setValue(next.text, next.start, next.end);
    editorView.focus();
    scheduleDraft();
    scheduleAutosave();
    if (findOpen) searchEditor(findBar.query, { keepActive: true });
  }

  async function insertImage() {
    const sess = activeSession();
    if (!hasActiveDoc() || isViewing() || sess.mode !== 'edit') return;
    try {
      const path = await workspace.importImage(sess.id);
      if (!path) return;
      if (workspace.hasWorkspace) entries = workspace.listEntries();
      applyFormat((v) => MarkdownFormat.image(v, path));
    } catch {
      showToast('Could not add the image.');
    }
  }

  async function handleImageRequests(srcs) {
    const gen = docGeneration;
    const baseId = activeSession().id;
    const pending = [];
    const seen = new Set();
    for (const s of srcs) {
      if (!resolvedImages.has(s) && !seen.has(s)) {
        seen.add(s);
        pending.push(s);
      }
    }
    if (!pending.length) return;
    const batch = {};
    let hasUnresolved = false;
    for (let i = 0; i < pending.length; i += IMAGE_RESOLVE_CONCURRENCY) {
      if (gen !== docGeneration) return;
      const slice = pending.slice(i, i + IMAGE_RESOLVE_CONCURRENCY);
      const results = await Promise.all(
        slice.map(async (src) => {
          try {
            const url = await workspace.resolveImageUrl(baseId, src);
            return { src, url };
          } catch {
            return { src, url: null };
          }
        }),
      );
      for (const { src, url } of results) {
        if (url) {
          resolvedImages.set(src, url);
          batch[src] = url;
        } else {
          hasUnresolved = true;
        }
      }
    }
    if (gen !== docGeneration) return;
    if (Object.keys(batch).length) preview.setImages(batch);
    if (hasUnresolved && !folderToastShown && !workspace.hasWorkspace) {
      folderToastShown = true;
      showToast('Some images could not be loaded. Open the folder to grant access.', {
        actionLabel: 'Open folder',
        onAction: () => void chooseFolder(),
      });
    }
  }

  async function _openViewerEntry(entry) {
    const existingIdx = tabs.indexOfFileId(entry.id);
    if (existingIdx !== -1 && tabs.tabs[existingIdx].viewer?.id === entry.id) {
      if (existingIdx !== tabs.activeIndex) {
        await _activateTab(existingIdx);
      }
      return;
    }
    rememberPosition();
    writeDraftNow();
    closeFind();
    barsHidden = false;
    laser.clear();
    const ext = entry.ext || extensionOf(entry.name);
    tabs.showViewer({ id: entry.id, name: entry.name, ext });
    showInSidebar(entry.id);
    renderChrome();
    await syncActiveViewer();
  }

  function handleLink(href) {
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return Promise.resolve();
    }
    return runOpenSerial(async () => {
      const hashIdx = href.indexOf('#');
      const anchor = hashIdx >= 0 ? href.slice(hashIdx + 1) : '';
      const target = href.split('#')[0].split('?')[0];
      const entry = workspace.resolveWorkspaceEntry(activeSession().id, target);
      if (!entry) {
        showToast(`Could not find "${target}".`);
        return;
      }
      const viewer = findViewerForExtension(viewers, entry.ext);
      if (viewer) {
        await _openViewerEntry(entry);
        return;
      }
      if (!entry.isMarkdown) {
        showToast(`Could not open "${entry.name}".`);
        return;
      }
      await _openById(entry.id, { fromLink: true, anchor });
    });
  }

  function showInSidebar(id) {
    if (!entries || !id) return;
    const found = entries.find((e) => e.id === id);
    if (found && found.folder !== currentFolder) {
      currentFolder = found.folder;
    }
  }

  function openFromSidebar(entry, query) {
    return runOpenSerial(async () => {
      if (window.innerWidth < MOBILE_BREAKPOINT) sidebarOpen = false;
      const ext = entry.ext || extensionOf(entry.name);
      const viewer = findViewerForExtension(viewers, ext);
      if (viewer) {
        await _openViewerEntry(entry);
        return;
      }
      const ok = await _openById(entry.id);
      if (ok && query) openSearch(query);
    });
  }

  async function manageFromSidebar(entry, action) {
    if (action === 'rename') {
      const entered = await askFileName({
        title: 'Rename',
        initial: entry.name,
        actionLabel: 'Save',
      });
      if (!entered) return;
      try {
        const ref = await workspace.renameDocument(entry.id, renamedName(entry.name, entered));
        entries = workspace.listEntries();
        const prevDraft = store.getDraft(entry.id);
        if (prevDraft) {
          store.clearDraft(entry.id);
          store.saveDraft({ key: ref.id, name: ref.name, text: prevDraft.text });
        }
        tabs.handleFileRenamed(entry.id, ref.id, ref.name);
        if (activeTab().viewer?.id === ref.id) {
          mountedViewerFileId = null;
          void syncActiveViewer();
        }
        persistSessionNow();
        renderChrome();
        if (hasActiveDoc() && !isViewing()) void updateBacklinks();
      } catch {
        showToast('Could not rename the file.');
      }
    } else if (action === 'delete') {
      if (!(await confirmDelete(entry.name))) return;
      try {
        await workspace.deleteDocument(entry.id);
        entries = workspace.listEntries();
        const { activeAffected } = tabs.handleFileDeleted(entry.id);
        if (activeAffected) {
          const act = activeTab();
          if (act.fileId === entry.id) {
            leaveActiveTab({ skipDraft: true });
            tabs.closeAt(tabs.activeIndex);
            enterActiveTabContent();
          } else {
            // Only the active tab's inline viewer was deleted; reveal its underlying doc.
            unmountViewerDOM({ notifyModel: false });
            enterActiveTabContent();
          }
        } else if (hasActiveDoc() && !isViewing()) {
          void updateBacklinks();
        }
        renderChrome();
      } catch {
        showToast('Could not delete the file.');
      }
    }
  }

  // ---- Search --------------------------------------------------------------------------------

  function openSearch(query = null) {
    if (!hasActiveDoc() || isViewing()) return;
    barsHidden = false;
    findOpen = true;
    findBar.setOpen(true, { query, focus: true });
    renderChrome();
    if (findBar.query) runSearch(findBar.query);
  }

  function closeFind() {
    if (!findOpen) return;
    findOpen = false;
    findBar.setOpen(false);
    editorHits = [];
    editorActiveHit = -1;
    editorView.clearHits();
    preview.clearSearch();
    renderChrome();
  }

  function runSearch(query) {
    if (activeSession().mode === 'preview') {
      editorView.clearHits();
      if (!query) preview.clearSearch();
      else preview.search(query);
    } else {
      preview.clearSearch();
      searchEditor(query);
    }
  }

  function searchEditor(query, { keepActive = false } = {}) {
    if (!query) {
      editorHits = [];
      editorActiveHit = -1;
      editorView.clearHits();
      findBar.setStatus({ current: 0, total: 0 });
      return;
    }
    const hay = activeSession().text.toLowerCase();
    const needle = query.toLowerCase();
    const found = [];
    for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) {
      found.push({ start: i, end: i + needle.length });
    }
    const prev = keepActive ? editorActiveHit : 0;
    editorHits = found;
    editorActiveHit = found.length ? Math.max(0, Math.min(prev, found.length - 1)) : -1;
    editorView.setHits(editorHits, editorActiveHit);
    findBar.setStatus({ current: editorActiveHit + 1, total: found.length });
  }

  function stepSearch(delta) {
    if (activeSession().mode === 'preview') {
      preview.searchStep(delta);
      return;
    }
    if (!editorHits.length) return;
    editorActiveHit = (editorActiveHit + delta + editorHits.length) % editorHits.length;
    editorView.setHits(editorHits, editorActiveHit);
    findBar.setStatus({ current: editorActiveHit + 1, total: editorHits.length });
  }

  // ---- Menu & Theme --------------------------------------------------------------------------

  async function handleMenuAction(action) {
    barsHidden = false;
    const sess = activeSession();
    switch (action) {
      case 'new':
        await startNewDocument();
        break;
      case 'open_file':
        await openSingleFile();
        break;
      case 'open_folder':
        await chooseFolder();
        break;
      case 'recent': {
        const chosen = await showRecentDialog(recentEntries);
        if (chosen) await openRecent(chosen);
        break;
      }
      case 'find_file':
        await findWorkspaceFile();
        break;
      case 'save_as':
        if (!hasActiveDoc() || isViewing()) break;
        if (sess.readOnly) await saveCopy();
        else if (sess.isUntitled) await saveDocument();
        else await saveAs();
        break;
      case 'print':
        if (hasActiveDoc() && !isViewing() && sess.mode === 'preview') window.print();
        break;
      case 'theme': {
        const before = appearance;
        const chosen = await showThemeDialog({
          current: appearance,
          onPreview: (choice) => applyAppearance(choice),
        });
        if (chosen) applyAppearance(chosen, { persist: true });
        else applyAppearance(before, { persist: false });
        break;
      }
      case 'about':
        await showAboutDialog();
        break;
      case 'clear':
        if (hasActiveDoc() && !isViewing() && (await confirmClear(sess.name))) {
          sess.applyAtomic({ text: '', start: 0, end: 0 });
          editorView.setValue('', 0, 0);
          if (sess.mode === 'preview') preview.render('');
          scheduleDraft();
          scheduleAutosave();
        }
        break;
      default:
        break;
    }
  }

  // ---- Drag & Drop + Keyboard shortcuts + Unload guard ---------------------------------------

  let dragDepth = 0;

  shell.addEventListener('dragenter', (ev) => {
    if (!ev.dataTransfer?.types?.includes('Files')) return;
    ev.preventDefault();
    dragDepth++;
    dropOverlay.hidden = false;
  });

  shell.addEventListener('dragover', (ev) => {
    if (!ev.dataTransfer?.types?.includes('Files')) return;
    ev.preventDefault();
  });

  shell.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });

  shell.addEventListener('drop', async (ev) => {
    ev.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    if (!ev.dataTransfer) return;
    try {
      const res = await workspace.importDataTransfer(ev.dataTransfer);
      if (res.kind === 'folder') {
        if (!(await confirmDiscardAllTabs())) return;
        leaveActiveTab({ skipDraft: true });
        tabs.resetAll();
        entries = res.entries;
        currentFolder = '';
        sidebarOpen = true;
        const persistPromise = Promise.all([
          persistWorkspaceStorage(),
          clearExternalFileHandle(),
          clearExternalFileSnapshot(),
        ]);
        const firstMd = entries?.find((e) => !findViewerForExtension(viewers, e.ext));
        if (firstMd) await _openById(firstMd.id);
        persistSessionNow();
        renderChrome();
        await persistPromise;
      } else if (res.ids.length > 0) {
        if (!(await confirmDiscard())) return;
        activeTab().history.length = 0;
        const persistPromise = persistExternalStorage(res.ids[0]);
        await _openById(res.ids[0]);
        persistSessionNow();
        await persistPromise;
      }
    } catch {
      showToast('Could not read the dropped files.');
    }
  });

  async function findWorkspaceFile() {
    barsHidden = false;
    renderChrome();
    if (!workspace.hasWorkspace) return;
    const picked = await showFindFileDialog(entries || []);
    if (picked) await openFromSidebar(picked, null);
  }

  document.addEventListener('keydown', (ev) => {
    if (
      ev.key === 'Escape' &&
      findOpen &&
      !ev.defaultPrevented &&
      !document.querySelector('.momo-scrim, .momo-menu')
    ) {
      ev.preventDefault();
      closeFind();
      return;
    }
    if (ev.altKey && ev.key === 'ArrowLeft') {
      if (findOpen) {
        ev.preventDefault();
        closeFind();
        return;
      }
      if (isViewing() || activeHistory().length) {
        ev.preventDefault();
        void goBack();
        return;
      }
    }
    const mod = ev.ctrlKey || ev.metaKey;
    if (!mod) return;
    const key = ev.key.toLowerCase();
    const docActive = hasActiveDoc() && !isViewing();
    const sess = activeSession();
    if (key === 'o' && workspace.hasWorkspace) {
      ev.preventDefault();
      void findWorkspaceFile();
    } else if (key === 'f' && docActive) {
      ev.preventDefault();
      openSearch();
    } else if (key === 'p' && docActive) {
      ev.preventDefault();
      void toggleMode();
    } else if (key === 's' && docActive) {
      ev.preventDefault();
      void saveDocument();
    } else if (key === 'b' && docActive && sess.mode === 'edit') {
      ev.preventDefault();
      applyFormat(MarkdownFormat.bold);
    } else if (key === 'i' && docActive && sess.mode === 'edit') {
      ev.preventDefault();
      applyFormat(MarkdownFormat.italic);
    } else if (key === 'k' && docActive && sess.mode === 'edit') {
      ev.preventDefault();
      applyFormat(MarkdownFormat.link);
    } else if (/^[0-6]$/.test(key) && docActive && sess.mode === 'edit') {
      ev.preventDefault();
      const lvl = Number.parseInt(key, 10);
      applyFormat((v) => MarkdownFormat.heading(v, lvl));
    } else if (key === 'z' && docActive && sess.mode === 'edit') {
      if (document.activeElement?.tagName === 'INPUT') return;
      ev.preventDefault();
      if (ev.shiftKey) {
        if (sess.redo()) editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd);
      } else if (sess.undo()) {
        editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd);
      }
      scheduleDraft();
      scheduleAutosave();
    } else if (key === 'y' && docActive && sess.mode === 'edit') {
      ev.preventDefault();
      if (sess.redo()) editorView.setValue(sess.text, sess.selectionStart, sess.selectionEnd);
      scheduleDraft();
      scheduleAutosave();
    }
  });

  async function restoreBackgroundTabs() {
    const active = activeTab();
    for (const tab of [...tabs.tabs]) {
      if (tab === active) continue;
      if (tab.viewer) {
        const viewerExists = (entries || []).some((e) => e.id === tab.viewer.id);
        if (!viewerExists) tab.viewer = null;
      }
      const targetId = tab.restoreFileId;
      if (targetId) {
        tab.restoreFileId = null;
        const entry = (entries || []).find((e) => e.id === targetId);
        if (entry && !findViewerForExtension(viewers, entry.ext)) {
          try {
            const file = await workspace.readDocument(entry.id);
            tab.session.load(file);
            if (tab.restoreMode === 'edit') tab.session.setMode('edit');
            tab.hasDoc = true;
            const bgDraft = store.getDraft(file.id);
            if (bgDraft && bgDraft.text !== tab.session.text) {
              tab.session.setMode('edit');
              tab.session.applyAtomic({
                text: bgDraft.text,
                start: bgDraft.text.length,
                end: bgDraft.text.length,
              });
            }
            continue;
          } catch {
            // Fall through to drop unreadable background tab if no viewer.
          }
        }
        tab.hasDoc = false;
        if (!tab.viewer) tabs.dropTab(tab);
        continue;
      }

      const bgDraft = store.getDraft(tab.untitledDraftKey);
      if (bgDraft || tab.hasDoc) {
        tab.session.newDocument();
        tab.hasDoc = true;
        if (bgDraft) {
          tab.session.applyAtomic({
            text: bgDraft.text,
            start: bgDraft.text.length,
            end: bgDraft.text.length,
          });
        } else if (tab.restoreMode === 'preview') {
          tab.session.setMode('preview');
        }
      } else if (!tab.viewer) {
        tabs.dropTab(tab);
      }
    }
    tabs.persist();
  }

  async function restoreRestoredWorkspace({ preserveTabs = true } = {}) {
    entries = workspace.listEntries();
    const savedFolderValid =
      currentFolder &&
      (entries || []).some(
        (e) => e.folder === currentFolder || e.folder.startsWith(`${currentFolder}/`),
      );
    if (!savedFolderValid) currentFolder = '';
    renderChrome();

    if (!preserveTabs) {
      tabs.resetAll();
      const firstMd = (entries || []).find((e) => !findViewerForExtension(viewers, e.ext));
      if (firstMd) await _openById(firstMd.id);
      return;
    }

    const act = activeTab();
    const savedViewer =
      act.viewer && (entries || []).some((e) => e.id === act.viewer.id) ? act.viewer : null;
    act.viewer = null;

    const targetId = act.restoreFileId || savedSession.lastFileId;
    const targetMode = act.restoreFileId ? act.restoreMode : savedSession.lastMode;
    act.restoreFileId = null;

    let openedDoc = false;
    if (targetId && targetId.startsWith('__external_')) {
      const extSnap = await loadExternalFileSnapshot();
      if (extSnap) {
        const res = await workspace.restoreFileFromSnapshot(extSnap);
        if (res.status === 'restored' && res.doc) {
          await loadDocumentIntoActiveTab(res.doc, { initialMode: targetMode });
          openedDoc = true;
        }
      }
    } else if (targetId) {
      const targetEntry = (entries || []).find((e) => e.id === targetId);
      if (targetEntry && !findViewerForExtension(viewers, targetEntry.ext)) {
        openedDoc = await _openById(targetEntry.id, { initialMode: targetMode });
      }
    }

    if (!openedDoc) {
      const untitledDraft = store.getDraft(act.untitledDraftKey);
      if (untitledDraft || act.hasDoc) {
        act.hasDoc = Boolean(act.hasDoc && !untitledDraft);
        if (act.hasDoc) {
          act.session.newDocument();
          enterActiveTabContent();
        }
      } else if (!savedViewer && tabs.count === 1) {
        const firstMd = (entries || []).find((e) => !findViewerForExtension(viewers, e.ext));
        if (firstMd) {
          openedDoc = await _openById(firstMd.id);
        }
      }
    }

    await restoreBackgroundTabs();

    if (savedViewer) {
      tabs.showViewer(savedViewer);
      showInSidebar(savedViewer.id);
      renderChrome();
      await syncActiveViewer();
    } else {
      await offerDraftRecoveryForActiveTab();
    }
  }

  async function openRecent(id) {
    const item = recentEntries.find((entry) => entry && entry.id === id);
    if (!item) return;
    if (item.kind === 'folder') {
      if (!(await confirmDiscardAllTabs())) return;
      if (item.handle) {
        const status = await workspace.restoreFolderFromHandle(item.handle, { request: true });
        if (status === 'restored') {
          leaveActiveTab({ skipDraft: true });
          await clearExternalFileHandle();
          await clearExternalFileSnapshot();
          await persistWorkspaceStorage();
          sidebarOpen = window.innerWidth >= MOBILE_BREAKPOINT;
          await restoreRestoredWorkspace({ preserveTabs: false });
          renderChrome();
          return;
        }
        recentEntries = await removeRecentEntry(id);
        renderWelcomeRecents();
        showToast('Folder permission was not granted.');
        return;
      }
      const folderSnapshot =
        item.snapshot || (item.hasSnapshot ? await loadRecentSnapshot(item.id) : null);
      if (folderSnapshot) {
        const status = workspace.restoreFolderFromSnapshot(folderSnapshot);
        if (status === 'restored') {
          leaveActiveTab({ skipDraft: true });
          await clearExternalFileHandle();
          await clearExternalFileSnapshot();
          await persistWorkspaceStorage({ reuseSnapshot: true });
          sidebarOpen = window.innerWidth >= MOBILE_BREAKPOINT;
          await restoreRestoredWorkspace({ preserveTabs: false });
          renderChrome();
          return;
        }
      }
      recentEntries = await removeRecentEntry(id);
      renderWelcomeRecents();
      showToast('Could not reopen the folder.');
    } else if (item.kind === 'file') {
      if (!(await confirmDiscard())) return;
      if (item.handle) {
        const res = await workspace.restoreFileFromHandle(item.handle, { request: true });
        if (res.status === 'restored' && res.doc) {
          await persistExternalStorage(res.doc.id);
          activeTab().history.length = 0;
          await loadDocumentIntoActiveTab(res.doc, { initialMode: 'preview' });
          if (window.innerWidth < MOBILE_BREAKPOINT) {
            sidebarOpen = false;
            renderChrome();
          }
          await offerDraftRecoveryForActiveTab();
          return;
        }
        recentEntries = await removeRecentEntry(id);
        renderWelcomeRecents();
        showToast('File permission was not granted.');
        return;
      }
      const fileSnapshot =
        item.snapshot || (item.hasSnapshot ? await loadRecentSnapshot(item.id) : null);
      if (fileSnapshot) {
        const res = await workspace.restoreFileFromSnapshot(fileSnapshot);
        if (res.status === 'restored' && res.doc) {
          await persistExternalStorage(res.doc.id, { reuseName: fileSnapshot.name });
          activeTab().history.length = 0;
          await loadDocumentIntoActiveTab(res.doc, { initialMode: 'preview' });
          if (window.innerWidth < MOBILE_BREAKPOINT) {
            sidebarOpen = false;
            renderChrome();
          }
          await offerDraftRecoveryForActiveTab();
          return;
        }
      }
      recentEntries = await removeRecentEntry(id);
      renderWelcomeRecents();
      showToast('Could not reopen the file.');
    }
  }

  async function bootSession() {
    recentEntries = await loadRecents();
    renderWelcomeRecents();

    const dirHandle = await loadWorkspaceHandle();
    if (dirHandle) {
      const status = await workspace.restoreFolderFromHandle(dirHandle, { request: false });
      if (status === 'restored') {
        recentEntries = await addRecentEntry({
          kind: 'folder',
          name: dirHandle.name,
          handle: dirHandle,
        });
        renderWelcomeRecents();
        await restoreRestoredWorkspace({ preserveTabs: true });
        return;
      }
      if (status === 'needs-permission') {
        tabs.resetAll();
        recentEntries = await addRecentEntry({
          kind: 'folder',
          name: dirHandle.name,
          handle: dirHandle,
        });
        renderWelcomeRecents();
        return;
      }
      void clearWorkspaceHandle();
    }

    const workspaceSnapshot = await loadWorkspaceSnapshot();
    if (workspaceSnapshot) {
      const status = workspace.restoreFolderFromSnapshot(workspaceSnapshot);
      if (status === 'restored') {
        // Already stored: only move it to the top of the recents (no 27 MB rewrite).
        recentEntries = await addRecentEntry({
          kind: 'folder',
          name: workspaceSnapshot.name,
          hasSnapshot: true,
        });
        renderWelcomeRecents();
        await restoreRestoredWorkspace({ preserveTabs: true });
        return;
      }
      void clearWorkspaceSnapshot();
    }

    const fileHandle = await loadExternalFileHandle();
    if (fileHandle) {
      const res = await workspace.restoreFileFromHandle(fileHandle, { request: false });
      if (res.status === 'restored' && res.doc) {
        recentEntries = await addRecentEntry({
          kind: 'file',
          name: fileHandle.name,
          handle: fileHandle,
        });
        renderWelcomeRecents();
        const act = activeTab();
        const mode = act.restoreFileId ? act.restoreMode : savedSession.lastMode;
        act.restoreFileId = null;
        await loadDocumentIntoActiveTab(res.doc, { initialMode: mode });
        await restoreBackgroundTabs();
        await offerDraftRecoveryForActiveTab();
        return;
      }
      if (res.status === 'needs-permission') {
        tabs.resetAll();
        recentEntries = await addRecentEntry({
          kind: 'file',
          name: fileHandle.name,
          handle: fileHandle,
        });
        renderWelcomeRecents();
        return;
      }
      void clearExternalFileHandle();
    }

    const fileSnapshot = await loadExternalFileSnapshot();
    if (fileSnapshot) {
      const res = await workspace.restoreFileFromSnapshot(fileSnapshot);
      if (res.status === 'restored' && res.doc) {
        recentEntries = await addRecentEntry({
          kind: 'file',
          name: fileSnapshot.name,
          hasSnapshot: true,
        });
        renderWelcomeRecents();
        const act = activeTab();
        const mode = act.restoreFileId ? act.restoreMode : savedSession.lastMode;
        act.restoreFileId = null;
        await loadDocumentIntoActiveTab(res.doc, { initialMode: mode });
        await restoreBackgroundTabs();
        await offerDraftRecoveryForActiveTab();
        return;
      }
      void clearExternalFileSnapshot();
    }

    // No folder or external file restored: drop stale file-backed tabs and recover untitled drafts.
    const act = activeTab();
    if (act.restoreFileId) {
      act.restoreFileId = null;
      act.hasDoc = false;
    }
    act.viewer = null;
    await restoreBackgroundTabs();
    if (act.hasDoc) {
      act.session.newDocument();
      enterActiveTabContent();
    }
    await offerDraftRecoveryForActiveTab();
  }

  window.addEventListener('beforeunload', (ev) => {
    flushAllTabs();
    const anyDirty = tabs.tabs.some((t) => t.hasDoc && t.session.isDirty);
    if (anyDirty || savingCount > 0) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });

  window.addEventListener('pagehide', () => {
    flushAllTabs();
  });

  let wasDesktop = window.innerWidth >= MOBILE_BREAKPOINT;
  window.addEventListener('resize', () => {
    const isDesktop = window.innerWidth >= MOBILE_BREAKPOINT;
    if (isDesktop === wasDesktop) return;
    wasDesktop = isDesktop;
    if (isDesktop && !sidebarOpen && !hasActiveDoc() && !isViewing()) {
      sidebarOpen = true;
      renderChrome();
    } else if (!isDesktop && sidebarOpen && (hasActiveDoc() || isViewing())) {
      sidebarOpen = false;
      renderChrome();
    }
  });

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      leftTab = true;
      flushAllTabs();
    } else if (document.visibilityState === 'visible' && leftTab) {
      leftTab = false;
      void refreshWorkspace();
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange);

  renderWelcomeRecents();
  renderChrome();
  void bootSession().finally(() => {
    booting = false;
    renderChrome();
  });

  return {
    destroy() {
      if (draftTimer !== null) clearTimeout(draftTimer);
      if (autosaveTimer !== null) clearTimeout(autosaveTimer);
      if (savedTimer !== null) clearTimeout(savedTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unmountViewerDOM({ notifyModel: false });
      laser.destroy();
      editorView.destroy();
      preview.destroy();
      workspace.clearWorkspace();
      store.clearSessionState();
    },
  };
}
