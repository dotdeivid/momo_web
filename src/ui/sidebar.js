/**
 * Workspace sidebar: folder tree, name filter, debounced content search,
 * file management menu (Rename / Delete) and footer actions.
 */

import { extensionOf, filterWorkspaceEntries, isImageFile } from '../core/workspace.js';
import { openPopupMenu } from './dialogs.js';
import { iconSvg } from './icons.js';

export function createSidebar({
  onFolderChange,
  onOpenEntry,
  onManageEntry,
  onAdd,
  onOpenFolder,
  onOpenFile,
  onRefresh,
  searchContent,
}) {
  const aside = document.createElement('aside');
  aside.className = 'sidebar';
  aside.setAttribute('aria-label', 'Workspace files');

  const scrim = document.createElement('div');
  scrim.className = 'sidebar-scrim';

  // Header
  const header = document.createElement('div');
  header.className = 'sidebar-header at-root';

  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'bar-icon-btn ink';
  upBtn.title = 'Up';
  upBtn.setAttribute('aria-label', 'Up');
  upBtn.innerHTML = iconSvg('chevron_left', 22);
  upBtn.hidden = true;

  const folderNameEl = document.createElement('span');
  folderNameEl.className = 'sidebar-folder-name';
  folderNameEl.textContent = 'No workspace';

  const refreshBtn = document.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'bar-icon-btn';
  refreshBtn.title = 'Refresh folder';
  refreshBtn.setAttribute('aria-label', 'Refresh folder');
  refreshBtn.innerHTML = iconSvg('refresh', 18);
  refreshBtn.hidden = true;
  refreshBtn.addEventListener('click', () => onRefresh?.());

  header.append(upBtn, folderNameEl, refreshBtn);

  // Filter
  const filterWrap = document.createElement('div');
  filterWrap.className = 'sidebar-filter-wrap';
  filterWrap.hidden = true;

  const filterInput = document.createElement('input');
  filterInput.type = 'text';
  filterInput.className = 'momo-underline-input';
  filterInput.placeholder = 'Filter';
  filterInput.setAttribute('aria-label', 'Filter files');
  filterWrap.appendChild(filterInput);

  // Outside workspace notice
  const outsideNote = document.createElement('div');
  outsideNote.className = 'sidebar-note';
  outsideNote.textContent = 'The open file is outside this workspace.';
  outsideNote.hidden = true;

  // Scrollable list
  const list = document.createElement('div');
  list.className = 'sidebar-list';

  // Footer
  const divider = document.createElement('div');
  divider.className = 'sidebar-divider';

  const footer = document.createElement('div');
  footer.className = 'sidebar-footer';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'sidebar-footer-btn';
  openBtn.textContent = 'Open…';
  openBtn.title = 'Open a file, or a folder as the workspace';
  openBtn.addEventListener('click', () => {
    openPopupMenu({
      anchor: openBtn,
      groups: [
        [
          { id: 'file', label: 'File' },
          { id: 'folder', label: 'Folder' },
        ],
      ],
      onSelect: (id) => {
        if (id === 'file') onOpenFile?.();
        else if (id === 'folder') onOpenFolder?.();
      },
    });
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'sidebar-footer-btn';
  addBtn.textContent = 'Add to workspace';
  addBtn.title = 'Copy files or a folder into this folder';
  addBtn.hidden = true;
  addBtn.addEventListener('click', () => {
    openPopupMenu({
      anchor: addBtn,
      groups: [
        [
          { id: 'files', label: 'Files…' },
          { id: 'folder', label: 'Folder…' },
        ],
      ],
      onSelect: (id) => onAdd?.(id === 'folder'),
    });
  });

  footer.append(openBtn, addBtn);
  aside.append(header, filterWrap, outsideNote, list, divider, footer);

  let state = {
    workspaceName: null,
    entries: null,
    folder: '',
    currentId: null,
    outsideWorkspace: false,
    canManage: false,
    canRefresh: false,
    open: true,
  };
  let contentMatches = [];
  let debounceTimer = null;
  let hasRenderedList = false;

  upBtn.addEventListener('click', () => {
    if (!state.folder) return;
    const parts = state.folder.split('/');
    parts.pop();
    onFolderChange(parts.join('/'));
  });

  filterInput.addEventListener('input', () => {
    renderList();
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    const query = filterInput.value.trim();
    if (query.length < 3 || !searchContent || !state.entries) {
      if (contentMatches.length) {
        contentMatches = [];
        renderList();
      }
      return;
    }
    debounceTimer = setTimeout(async () => {
      try {
        const found = await searchContent(query);
        if (filterInput.value.trim() === query) {
          contentMatches = found;
          renderList();
        }
      } catch {
        // Ignore search errors.
      }
    }, 300);
  });

  function iconForFile(name) {
    if (extensionOf(name) === 'pdf') return 'pdf';
    if (isImageFile(name)) return 'image';
    return 'description';
  }

  function makeRow({ icon, label, detail = null, current = false, entry = null, onTap }) {
    const row = document.createElement('div');
    row.className = `sidebar-row${current ? ' current' : ''}`;
    row.setAttribute('role', 'button');
    row.tabIndex = 0;

    const iconSpan = document.createElement('span');
    iconSpan.className = 'sidebar-row-icon';
    iconSpan.innerHTML = iconSvg(icon, 18);

    const textCol = document.createElement('span');
    textCol.className = 'sidebar-row-text';

    const labelEl = document.createElement('span');
    labelEl.className = 'sidebar-row-label';
    labelEl.textContent = label;
    textCol.appendChild(labelEl);

    if (detail) {
      const detailEl = document.createElement('span');
      detailEl.className = 'sidebar-row-detail';
      detailEl.textContent = detail;
      textCol.appendChild(detailEl);
    }

    row.append(iconSpan, textCol);

    if (entry && state.canManage) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'sidebar-row-more';
      moreBtn.title = `Manage ${entry.name}`;
      moreBtn.setAttribute('aria-label', `Manage ${entry.name}`);
      moreBtn.innerHTML = iconSvg('more_vert', 16);
      moreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openPopupMenu({
          anchor: moreBtn,
          alignRight: true,
          groups: [
            [
              { id: 'rename', label: 'Rename' },
              { id: 'delete', label: 'Delete' },
            ],
          ],
          onSelect: (action) => onManageEntry(entry, action),
        });
      });
      row.appendChild(moreBtn);
    }

    row.addEventListener('click', onTap);
    row.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        onTap();
      }
    });
    return row;
  }

  function renderList() {
    list.innerHTML = '';
    const entries = state.entries;
    if (!entries) {
      const empty = document.createElement('div');
      empty.className = 'sidebar-empty';
      empty.textContent = 'Choose a local folder to browse and read your Markdown notes here.';
      list.appendChild(empty);
      return;
    }

    const query = filterInput.value.trim();
    if (query) {
      const byName = filterWorkspaceEntries(entries, query);
      if (!byName.length && !contentMatches.length) {
        const empty = document.createElement('div');
        empty.className = 'sidebar-empty';
        empty.textContent = 'No matching files.';
        list.appendChild(empty);
        return;
      }
      for (const e of byName) {
        list.appendChild(
          makeRow({
            icon: iconForFile(e.name),
            label: e.name,
            detail: e.folder || null,
            current: e.id === state.currentId,
            entry: e,
            onTap: () => onOpenEntry(e, null),
          }),
        );
      }
      if (contentMatches.length) {
        const sec = document.createElement('div');
        sec.className = 'sidebar-section';
        sec.textContent = 'In content';
        list.appendChild(sec);
        for (const m of contentMatches) {
          list.appendChild(
            makeRow({
              icon: 'notes',
              label: m.name,
              detail: m.snippet,
              onTap: () =>
                onOpenEntry(
                  { id: m.id, name: m.name, folder: m.folder },
                  query,
                ),
            }),
          );
        }
      }
      return;
    }

    const prefix = state.folder ? `${state.folder}/` : '';
    const subFolders = new Set();
    for (const e of entries) {
      if (e.folder.startsWith(prefix) && e.folder.length > prefix.length) {
        subFolders.add(e.folder.slice(prefix.length).split('/')[0]);
      }
    }
    const sortedFolders = Array.from(subFolders).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' }),
    );
    const filesHere = entries
      .filter((e) => e.folder === state.folder)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    if (!sortedFolders.length && !filesHere.length) {
      const empty = document.createElement('div');
      empty.className = 'sidebar-empty';
      empty.textContent = 'No Markdown files here yet.';
      list.appendChild(empty);
      return;
    }

    for (const folder of sortedFolders) {
      list.appendChild(
        makeRow({
          icon: 'folder',
          label: folder,
          onTap: () => onFolderChange(`${prefix}${folder}`),
        }),
      );
    }
    for (const e of filesHere) {
      list.appendChild(
        makeRow({
          icon: iconForFile(e.name),
          label: e.name,
          current: e.id === state.currentId,
          entry: e,
          onTap: () => onOpenEntry(e, null),
        }),
      );
    }
  }

  function update(next) {
    const prev = state;
    state = { ...state, ...next };
    const atRoot = !state.folder;
    header.classList.toggle('at-root', atRoot);
    upBtn.hidden = atRoot;
    refreshBtn.hidden = !state.canRefresh;
    folderNameEl.textContent = atRoot
      ? state.workspaceName || 'No workspace'
      : state.folder.split('/').pop();

    const hasEntries = Boolean(state.entries && state.entries.length > 0);
    filterWrap.hidden = !hasEntries;
    let clearedFilter = false;
    if (!hasEntries && filterInput.value) {
      filterInput.value = '';
      contentMatches = [];
      clearedFilter = true;
    }

    outsideNote.hidden = !state.entries || !state.outsideWorkspace || Boolean(filterInput.value.trim());
    addBtn.hidden = !state.entries || !onAdd;

    aside.classList.toggle('collapsed', !state.open);
    scrim.classList.toggle('open', Boolean(state.open));

    const listChanged =
      !hasRenderedList ||
      clearedFilter ||
      prev.entries !== state.entries ||
      prev.folder !== state.folder ||
      prev.currentId !== state.currentId ||
      prev.canManage !== state.canManage;

    if (listChanged) {
      hasRenderedList = true;
      renderList();
    }
  }

  return {
    el: aside,
    scrimEl: scrim,
    update,
  };
}
