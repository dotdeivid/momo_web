/**
 * Main Momo Web application shell: coordinates session, workspace, preview,
 * editor, sidebar, appearance, keyboard shortcuts and optional DocumentViewers.
 */

import { appearanceCssVars, clampTextScale, fontById, styleById, themeById } from '../config/themes.js';
import { createDocumentSession } from '../core/document_session.js';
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

export function createApp({ mountEl, viewers = [] }) {
  const store = createSettingsStore();
  const extraExtensions = new Set();
  for (const v of viewers) {
    for (const ext of v.extensions || []) extraExtensions.add(ext);
  }
  const workspace = createWorkspace({ extraExtensions });
  const session = createDocumentSession();

  const savedApp = store.loadAppearance();
  let appearance = {
    theme: themeById(savedApp.themeId),
    font: fontById(savedApp.fontId),
    style: styleById(savedApp.styleId),
    textScale: clampTextScale(savedApp.textScale ?? 1.0),
  };

  const savedSession = store.loadSession();

  let booting = true;
  let hasActiveDoc = false;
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
  let activePdfClose = null;
  const resolvedImages = new Map();
  const history = [];
  let previewSearchStatus = { current: 0, total: 0 };
  let editorHits = [];
  let editorActiveHit = -1;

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
      session.recordTyping(val);
      scheduleDraft();
      scheduleAutosave();
      if (findOpen && session.mode === 'edit') searchEditor(findBar.query, { keepActive: true });
    },
    onAtomicValue(val) {
      session.applyAtomic(val);
      scheduleDraft();
      scheduleAutosave();
      if (findOpen && session.mode === 'edit') searchEditor(findBar.query, { keepActive: true });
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
        if (findOpen && session.mode === 'preview') findBar.setStatus(status);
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
        const nextText = MarkdownFormat.setTaskChecked(session.text, line, checked);
        if (nextText !== null) {
          session.applyAtomic({ text: nextText, start: session.selectionStart, end: session.selectionEnd });
          preview.render(session.text);
          scheduleAutosave();
        }
      },
      onScrollDir(dir) {
        if (!hasActiveDoc || session.mode !== 'preview') return;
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
    onUndo() {
      if (session.undo()) {
        editorView.setValue(session.text, session.selectionStart, session.selectionEnd);
        if (session.mode === 'preview') preview.render(session.text);
        scheduleAutosave();
      }
    },
    onRedo() {
      if (session.redo()) {
        editorView.setValue(session.text, session.selectionStart, session.selectionEnd);
        if (session.mode === 'preview') preview.render(session.text);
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
  bodyStage.append(welcomeView, editorView.el, previewScroll);
  mainCol.append(barsWrap, bodyStage, formatBottom.el);
  shell.append(sidebar.scrimEl, sidebar.el, mainCol, saveCopyFab, dropOverlay);

  applyAppearance(appearance, { persist: false });
  mountEl.innerHTML = '';
  mountEl.appendChild(shell);

  // ---- State rendering -----------------------------------------------------------------------

  function renderChrome() {
    const previewing = session.mode === 'preview';
    const editing = hasActiveDoc && !previewing;
    const hasWorkspace = workspace.hasWorkspace;

    welcomeView.hidden = booting || hasActiveDoc;
    editorView.el.hidden = !editing;
    previewScroll.hidden = !(hasActiveDoc && previewing);
    sidebar.el.hidden = !hasWorkspace;
    sidebar.scrimEl.hidden = !hasWorkspace;

    formatTop.setVisible(editing);
    formatBottom.setVisible(editing);
    laser.setEnabled(laserOn && hasActiveDoc && previewing);

    const hideBars = barsHidden && hasActiveDoc && previewing;
    topBar.update({
      hasDoc: hasActiveDoc,
      canShowSidebar: hasWorkspace,
      canFindFiles: hasWorkspace,
      hasHistory: history.length > 0,
      fileName: session.name,
      dirty: session.isDirty,
      saved: justSaved,
      saving: savingCount > 0,
      readOnly: session.readOnly,
      canUndo: session.canUndo,
      canRedo: session.canRedo,
      laserOn,
      previewing,
      hidden: hideBars,
    });
    findBar.setHidden(hideBars);

    saveCopyFab.hidden = !(hasActiveDoc && session.readOnly && session.isDirty);
    saveCopyFab.classList.toggle('edit-phone', editing);

    sidebar.update({
      workspaceName: workspace.workspaceName,
      entries,
      folder: currentFolder,
      currentId: hasActiveDoc ? session.id : null,
      outsideWorkspace: hasActiveDoc && workspace.hasWorkspace && !workspace.isInWorkspace(session.id),
      canManage: workspace.canManageFiles(),
      canRefresh: workspace.hasWritableFolder,
      open: hasWorkspace && sidebarOpen,
    });
  }

  session.subscribe(() => {
    renderChrome();
  });

  // ---- Document & workspace workflows --------------------------------------------------------

  function confirmSaved() {
    if (savedTimer !== null) clearTimeout(savedTimer);
    justSaved = true;
    renderChrome();
    savedTimer = setTimeout(() => {
      justSaved = false;
      renderChrome();
    }, SAVED_VISIBLE_MS);
  }

  function writeDraftNow() {
    if (!hasActiveDoc) return;
    if (session.isDirty) {
      store.saveDraft({
        key: session.id || 'untitled',
        name: session.name,
        text: session.text,
      });
    } else {
      store.clearDraft();
    }
  }

  function scheduleDraft() {
    if (draftTimer !== null) clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      draftTimer = null;
      writeDraftNow();
    }, 800);
  }

  function persistSessionNow() {
    store.saveSession({
      lastFileId: hasActiveDoc ? session.id : null,
      lastMode: hasActiveDoc ? session.mode : 'preview',
      currentFolder,
      sidebarOpen,
    });
  }

  function rememberPosition() {
    if (!hasActiveDoc || !session.id) return;
    const line = session.mode === 'preview' ? preview.topLine() : editorView.topLine();
    store.setPosition(session.id, line);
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
    const id = hasActiveDoc ? session.id : null;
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

  async function confirmDiscard() {
    if (!hasActiveDoc || !session.isDirty) return true;
    const choice = await askUnsavedChanges(session.name);
    if (choice === 'save') return saveDocument();
    if (choice === 'discard') {
      store.clearDraft();
      return true;
    }
    return false;
  }

  async function offerDraftRecovery() {
    const draft = store.getDraft();
    if (!draft) return;
    const expectedKey = hasActiveDoc ? session.id || 'untitled' : 'untitled';
    if (draft.key !== expectedKey) return;
    if (hasActiveDoc && draft.text === session.text) {
      store.clearDraft();
      return;
    }
    const recover = await askRecoverDraft(draft.name);
    if (!recover) {
      store.clearDraft();
      return;
    }
    if (!hasActiveDoc) {
      hasActiveDoc = true;
      session.newDocument();
    }
    session.setMode('edit');
    session.applyAtomic({ text: draft.text, start: draft.text.length, end: draft.text.length });
    editorView.setValue(session.text, session.selectionStart, session.selectionEnd, {
      preserveScroll: false,
    });
    persistSessionNow();
    renderChrome();
  }

  async function loadDocument(file, { initialMode = 'preview', anchor = '' } = {}) {
    rememberPosition();
    resetImages();
    laser.clear();
    barsHidden = false;
    hasActiveDoc = true;
    session.load(file);
    if (initialMode === 'edit') session.setMode('edit');
    editorView.setValue(session.text, 0, 0, { preserveScroll: false });
    closeFind();
    showInSidebar(file.id);
    persistSessionNow();
    renderChrome();
    if (session.mode === 'preview') {
      preview.render(session.text, { force: true });
      const savedLine = store.getPosition(file.id);
      requestAnimationFrame(() => {
        if (!anchor || !preview.scrollToAnchor(anchor)) {
          preview.scrollToLine(savedLine);
        }
      });
    } else {
      const savedLine = store.getPosition(file.id);
      requestAnimationFrame(() => editorView.scrollToLine(savedLine));
    }
    void updateBacklinks();
  }

  async function openById(
    id,
    { fromLink = false, fromBack = false, initialMode = 'preview', anchor = '' } = {},
  ) {
    if (!(await confirmDiscard())) return false;
    const previousId = hasActiveDoc ? session.id : null;
    try {
      const file = await workspace.readDocument(id);
      await loadDocument(file, { initialMode, anchor });
      if (fromLink && previousId && previousId !== id) {
        history.push(previousId);
        renderChrome();
      } else if (!fromBack && !fromLink) {
        history.length = 0;
        renderChrome();
      }
      return true;
    } catch (err) {
      showToast(err?.message || 'Could not open the file.');
      return false;
    }
  }

  async function goBack() {
    if (!history.length) return;
    const prev = history[history.length - 1];
    const ok = await openById(prev, { fromBack: true });
    if (ok) {
      history.pop();
      renderChrome();
    }
  }

  async function startNewDocument() {
    if (!(await confirmDiscard())) return;
    rememberPosition();
    resetImages();
    laser.clear();
    history.length = 0;
    barsHidden = false;
    hasActiveDoc = true;
    session.newDocument();
    editorView.setValue('', 0, 0, { preserveScroll: false });
    closeFind();
    persistSessionNow();
    renderChrome();
    requestAnimationFrame(() => editorView.focus());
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
    const picked = await workspace.openFolder();
    if (!picked) return;
    const persistPromise = Promise.all([
      persistWorkspaceStorage(),
      clearExternalFileHandle(),
      clearExternalFileSnapshot(),
    ]);
    entries = workspace.listEntries();
    currentFolder = '';
    sidebarOpen = true;
    persistSessionNow();
    if (!hasActiveDoc && entries && entries.length) {
      const firstMd = entries.find((e) => !findViewerForExtension(viewers, e.ext));
      if (firstMd) {
        await openById(firstMd.id);
        if (window.innerWidth < MOBILE_BREAKPOINT) sidebarOpen = false;
        persistSessionNow();
        renderChrome();
        await persistPromise;
        return;
      }
    } else if (hasActiveDoc && session.mode === 'preview') {
      preview.render(session.text, { force: true });
      void updateBacklinks();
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
      if (hasActiveDoc) void updateBacklinks();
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
      if (hasActiveDoc) void updateBacklinks();
      if (notify) showToast('Folder refreshed');
    } catch {
      if (notify) showToast('Could not refresh the folder.');
    }
  }

  async function openSingleFile() {
    if (!(await confirmDiscard())) return;
    try {
      const file = await workspace.openSingleFile();
      if (!file) return;
      const persistPromise = persistExternalStorage(file.id);
      history.length = 0;
      await loadDocument(file);
      if (window.innerWidth < MOBILE_BREAKPOINT) sidebarOpen = false;
      persistSessionNow();
      renderChrome();
      await persistPromise;
    } catch (err) {
      showToast(err?.message || 'Could not open the file.');
    }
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
    if (!hasActiveDoc) return false;
    if (session.readOnly) return saveCopy();
    if (session.isUntitled) {
      return workspace.hasWritableFolder ? saveInWorkspace() : saveAs();
    }
    try {
      const snapshot = session.text;
      await workspace.writeDocument(session.id, session.textForSave);
      session.markSaved({ id: session.id, name: session.name, savedText: snapshot });
      if (!session.isDirty) store.clearDraft();
      confirmSaved();
      return true;
    } catch {
      session.markReadOnly();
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
    const entered = await askFileName({
      title,
      message,
      initial: session.suggestedFileName,
      actionLabel: 'Save',
    });
    if (!entered) return false;
    const fileName = withMarkdownExt(entered);
    try {
      const snapshot = session.text;
      const ref = await workspace.createInWorkspace(fileName, session.textForSave);
      entries = workspace.listEntries();
      session.markSaved({ id: ref.id, name: ref.name, savedText: snapshot });
      store.clearDraft();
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
    try {
      const snapshot = session.text;
      const res = await workspace.saveAsFile(session.suggestedFileName, session.textForSave);
      if (!res) return false;
      if (res.downloaded) {
        showToast(`Downloaded ${res.name}`);
        confirmSaved();
        return true;
      }
      session.markSaved({ id: res.id, name: res.name, savedText: snapshot });
      store.clearDraft();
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
    if (!hasActiveDoc || session.readOnly || session.isUntitled || !session.isDirty) return;
    autosaveTimer = setTimeout(() => void runAutosave(), AUTOSAVE_DELAY_MS);
  }

  async function runAutosave() {
    if (autosaving || !hasActiveDoc || session.readOnly || session.isUntitled || !session.isDirty) {
      return;
    }
    autosaving = true;
    const targetId = session.id;
    const targetName = session.name;
    const snapshot = session.text;
    const generation = docGeneration;
    try {
      await workspace.writeDocument(targetId, session.textForSave);
      if (session.id === targetId && generation === docGeneration) {
        session.markSaved({ id: targetId, name: targetName, savedText: snapshot });
        if (!session.isDirty) {
          store.clearDraft();
          confirmSaved();
        }
      }
    } catch {
      if (session.id === targetId) session.markReadOnly();
    } finally {
      autosaving = false;
      if (session.id === targetId && !session.readOnly && session.isDirty) {
        scheduleAutosave();
      }
    }
  }

  async function toggleMode() {
    if (!hasActiveDoc) return;
    barsHidden = false;
    if (session.mode === 'preview') {
      const line = preview.topLine();
      session.setMode('edit');
      editorView.setValue(session.text, session.selectionStart, session.selectionEnd, {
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
      session.setMode('preview');
      renderChrome();
      preview.render(session.text);
      requestAnimationFrame(() => preview.scrollToLine(line));
      void updateBacklinks();
    }
    persistSessionNow();
    if (findOpen) runSearch(findBar.query);
  }

  function applyFormat(op) {
    if (!hasActiveDoc || session.mode !== 'edit') return;
    const current = editorView.getValue();
    const next = op(current);
    session.applyAtomic(next);
    editorView.setValue(next.text, next.start, next.end);
    editorView.focus();
    scheduleAutosave();
    if (findOpen) searchEditor(findBar.query, { keepActive: true });
  }

  async function insertImage() {
    if (!hasActiveDoc || session.mode !== 'edit') return;
    try {
      const path = await workspace.importImage(session.id);
      if (!path) return;
      if (workspace.hasWorkspace) entries = workspace.listEntries();
      applyFormat((v) => MarkdownFormat.image(v, path));
    } catch {
      showToast('Could not add the image.');
    }
  }

  async function handleImageRequests(srcs) {
    const gen = docGeneration;
    const pending = srcs.filter((s) => !resolvedImages.has(s));
    if (!pending.length) return;
    const batch = {};
    let hasUnresolved = false;
    for (const src of pending) {
      try {
        const url = await workspace.resolveImageUrl(session.id, src);
        if (url) {
          resolvedImages.set(src, url);
          batch[src] = url;
        } else {
          hasUnresolved = true;
        }
      } catch {
        hasUnresolved = true;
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

  async function openViewer(viewer, entry) {
    activePdfClose?.();
    activePdfClose = null;
    await viewer.open({
      entry,
      readBytes: (id) => workspace.readBytes(id),
      getAppearance: () => appearance,
      isOriginal: (id) => store.isPdfOriginal(id),
      setOriginal: (id, val) => store.setPdfOriginal(id, val),
      onToast: (msg) => showToast(msg),
      registerClose: (fn) => {
        activePdfClose = fn;
      },
      onClose: () => {
        activePdfClose = null;
      },
    });
    renderChrome();
  }

  async function handleLink(href) {
    if (/^(https?:|mailto:|tel:)/i.test(href)) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    const hashIdx = href.indexOf('#');
    const anchor = hashIdx >= 0 ? href.slice(hashIdx + 1) : '';
    const target = href.split('#')[0].split('?')[0];
    const entry = workspace.resolveWorkspaceEntry(session.id, target);
    if (!entry) {
      showToast(`Could not find "${target}".`);
      return;
    }
    const viewer = findViewerForExtension(viewers, entry.ext);
    if (viewer) {
      await openViewer(viewer, entry);
      return;
    }
    if (!entry.isMarkdown) {
      showToast(`Could not open "${entry.name}".`);
      return;
    }
    await openById(entry.id, { fromLink: true, anchor });
  }

  function showInSidebar(id) {
    if (!entries || !id) return;
    const found = entries.find((e) => e.id === id);
    if (found && found.folder !== currentFolder) {
      currentFolder = found.folder;
    }
  }

  async function openFromSidebar(entry, query) {
    if (window.innerWidth < MOBILE_BREAKPOINT) sidebarOpen = false;
    const ext = extensionOf(entry.name);
    const viewer = findViewerForExtension(viewers, ext);
    if (viewer) {
      await openViewer(viewer, entry);
      return;
    }
    const ok = await openById(entry.id);
    if (ok && query) openSearch(query);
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
        if (hasActiveDoc && session.id === entry.id) {
          session.renamed({ id: ref.id, name: ref.name });
          persistSessionNow();
        }
        renderChrome();
        if (hasActiveDoc) void updateBacklinks();
      } catch {
        showToast('Could not rename the file.');
      }
    } else if (action === 'delete') {
      if (!(await confirmDelete(entry.name))) return;
      try {
        await workspace.deleteDocument(entry.id);
        entries = workspace.listEntries();
        if (hasActiveDoc && session.id === entry.id) {
          resetImages();
          laser.clear();
          store.clearDraft();
          hasActiveDoc = false;
          session.newDocument();
          closeFind();
          persistSessionNow();
        } else if (hasActiveDoc) {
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
    if (!hasActiveDoc) return;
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
    if (session.mode === 'preview') {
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
    const hay = session.text.toLowerCase();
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
    if (session.mode === 'preview') {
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
        if (session.readOnly) await saveCopy();
        else if (session.isUntitled) await saveDocument();
        else await saveAs();
        break;
      case 'print':
        if (hasActiveDoc && session.mode === 'preview') window.print();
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
        if (hasActiveDoc && (await confirmClear(session.name))) {
          session.applyAtomic({ text: '', start: 0, end: 0 });
          editorView.setValue('', 0, 0);
          if (session.mode === 'preview') preview.render('');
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
    if (!(await confirmDiscard())) return;
    try {
      const res = await workspace.importDataTransfer(ev.dataTransfer);
      if (res.kind === 'folder') {
        entries = res.entries;
        currentFolder = '';
        sidebarOpen = true;
        const persistPromise = Promise.all([
          persistWorkspaceStorage(),
          clearExternalFileHandle(),
          clearExternalFileSnapshot(),
        ]);
        const firstMd = entries?.find((e) => !findViewerForExtension(viewers, e.ext));
        if (firstMd) await openById(firstMd.id);
        persistSessionNow();
        renderChrome();
        await persistPromise;
      } else if (res.ids.length > 0) {
        history.length = 0;
        const persistPromise = persistExternalStorage(res.ids[0]);
        await openById(res.ids[0]);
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
    if (ev.altKey && ev.key === 'ArrowLeft' && history.length) {
      ev.preventDefault();
      void goBack();
      return;
    }
    const mod = ev.ctrlKey || ev.metaKey;
    if (!mod) return;
    const key = ev.key.toLowerCase();
    if (key === 'o' && workspace.hasWorkspace) {
      ev.preventDefault();
      void findWorkspaceFile();
    } else if (key === 'f' && hasActiveDoc) {
      ev.preventDefault();
      openSearch();
    } else if (key === 'p' && hasActiveDoc) {
      ev.preventDefault();
      void toggleMode();
    } else if (key === 's' && hasActiveDoc) {
      ev.preventDefault();
      void saveDocument();
    } else if (key === 'b' && hasActiveDoc && session.mode === 'edit') {
      ev.preventDefault();
      applyFormat(MarkdownFormat.bold);
    } else if (key === 'i' && hasActiveDoc && session.mode === 'edit') {
      ev.preventDefault();
      applyFormat(MarkdownFormat.italic);
    } else if (key === 'k' && hasActiveDoc && session.mode === 'edit') {
      ev.preventDefault();
      applyFormat(MarkdownFormat.link);
    } else if (/^[0-6]$/.test(key) && hasActiveDoc && session.mode === 'edit') {
      ev.preventDefault();
      const lvl = Number.parseInt(key, 10);
      applyFormat((v) => MarkdownFormat.heading(v, lvl));
    } else if (key === 'z' && hasActiveDoc && session.mode === 'edit') {
      if (document.activeElement?.tagName === 'INPUT') return;
      ev.preventDefault();
      if (ev.shiftKey) {
        if (session.redo()) editorView.setValue(session.text, session.selectionStart, session.selectionEnd);
      } else if (session.undo()) {
        editorView.setValue(session.text, session.selectionStart, session.selectionEnd);
      }
      scheduleAutosave();
    } else if (key === 'y' && hasActiveDoc && session.mode === 'edit') {
      ev.preventDefault();
      if (session.redo()) editorView.setValue(session.text, session.selectionStart, session.selectionEnd);
      scheduleAutosave();
    }
  });

  async function restoreRestoredWorkspace() {
    entries = workspace.listEntries();
    const savedFolderValid =
      currentFolder &&
      (entries || []).some(
        (e) => e.folder === currentFolder || e.folder.startsWith(`${currentFolder}/`),
      );
    if (!savedFolderValid) currentFolder = '';
    renderChrome();

    const targetId = savedSession.lastFileId;
    if (targetId && targetId.startsWith('__external_')) {
      const extSnap = await loadExternalFileSnapshot();
      if (extSnap) {
        const res = await workspace.restoreFileFromSnapshot(extSnap);
        if (res.status === 'restored' && res.doc) {
          await loadDocument(res.doc, { initialMode: savedSession.lastMode });
          await offerDraftRecovery();
          return;
        }
      }
    }
    const targetEntry = targetId && (entries || []).find((e) => e.id === targetId);
    if (targetEntry && !findViewerForExtension(viewers, targetEntry.ext)) {
      await openById(targetEntry.id, { initialMode: savedSession.lastMode });
      await offerDraftRecovery();
      return;
    }
    const firstMd = (entries || []).find((e) => !findViewerForExtension(viewers, e.ext));
    if (firstMd) {
      await openById(firstMd.id);
    }
  }

  async function openRecent(id) {
    const item = recentEntries.find((entry) => entry && entry.id === id);
    if (!item) return;
    if (!(await confirmDiscard())) return;
    if (item.kind === 'folder') {
      if (item.handle) {
        const status = await workspace.restoreFolderFromHandle(item.handle, { request: true });
        if (status === 'restored') {
          await clearExternalFileHandle();
          await clearExternalFileSnapshot();
          await persistWorkspaceStorage();
          sidebarOpen = window.innerWidth >= MOBILE_BREAKPOINT;
          await restoreRestoredWorkspace();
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
          await clearExternalFileHandle();
          await clearExternalFileSnapshot();
          await persistWorkspaceStorage({ reuseSnapshot: true });
          sidebarOpen = window.innerWidth >= MOBILE_BREAKPOINT;
          await restoreRestoredWorkspace();
          renderChrome();
          return;
        }
      }
      recentEntries = await removeRecentEntry(id);
      renderWelcomeRecents();
      showToast('Could not reopen the folder.');
    } else if (item.kind === 'file') {
      if (item.handle) {
        const res = await workspace.restoreFileFromHandle(item.handle, { request: true });
        if (res.status === 'restored' && res.doc) {
          await persistExternalStorage(res.doc.id);
          history.length = 0;
          await loadDocument(res.doc, { initialMode: savedSession.lastMode });
          if (window.innerWidth < MOBILE_BREAKPOINT) {
            sidebarOpen = false;
            renderChrome();
          }
          await offerDraftRecovery();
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
          history.length = 0;
          await loadDocument(res.doc, { initialMode: savedSession.lastMode });
          if (window.innerWidth < MOBILE_BREAKPOINT) {
            sidebarOpen = false;
            renderChrome();
          }
          await offerDraftRecovery();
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
        await restoreRestoredWorkspace();
        return;
      }
      if (status === 'needs-permission') {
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
        await restoreRestoredWorkspace();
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
        await loadDocument(res.doc, { initialMode: savedSession.lastMode });
        await offerDraftRecovery();
        return;
      }
      if (res.status === 'needs-permission') {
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
        await loadDocument(res.doc, { initialMode: savedSession.lastMode });
        await offerDraftRecovery();
        return;
      }
      void clearExternalFileSnapshot();
    }

    const draft = store.getDraft();
    if (draft && draft.key === 'untitled') {
      await offerDraftRecovery();
    }
  }

  window.addEventListener('beforeunload', (ev) => {
    rememberPosition();
    writeDraftNow();
    persistSessionNow();
    // Unsaved text, or a workspace copy still being written: ask before leaving. Browsers
    // show their own generic message; a custom text is not allowed.
    if ((hasActiveDoc && session.isDirty) || savingCount > 0) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });

  window.addEventListener('pagehide', () => {
    rememberPosition();
    writeDraftNow();
    persistSessionNow();
  });

  let wasDesktop = window.innerWidth >= MOBILE_BREAKPOINT;
  window.addEventListener('resize', () => {
    const isDesktop = window.innerWidth >= MOBILE_BREAKPOINT;
    if (isDesktop === wasDesktop) return;
    wasDesktop = isDesktop;
    if (isDesktop && !sidebarOpen && !hasActiveDoc) {
      sidebarOpen = true;
      renderChrome();
    } else if (!isDesktop && sidebarOpen && hasActiveDoc) {
      sidebarOpen = false;
      renderChrome();
    }
  });

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      leftTab = true;
      rememberPosition();
      writeDraftNow();
      persistSessionNow();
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
      activePdfClose?.();
      laser.destroy();
      editorView.destroy();
      preview.destroy();
      workspace.clearWorkspace();
      store.clearSessionState();
    },
  };
}
