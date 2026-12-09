/**
 * Top bar: Files toggle, optional Back button, filename, Read only badge,
 * dirty/saved indicator, Undo/Redo, Search, Preview/Edit toggle and Overflow menu.
 */

import { openPopupMenu } from './dialogs.js';
import { iconSvg } from './icons.js';

export function createTopBar({
  onFiles,
  onBack,
  onUndo,
  onRedo,
  onLaser,
  onSearch,
  onToggleMode,
  onMenuAction,
}) {
  const wrap = document.createElement('div');
  wrap.className = 'collapsible-bar';

  const bar = document.createElement('header');
  bar.className = 'top-bar';

  const padLeft = document.createElement('div');
  padLeft.className = 'bar-pad-left';

  const filesBtn = document.createElement('button');
  filesBtn.type = 'button';
  filesBtn.className = 'bar-icon-btn ink';
  filesBtn.title = 'Files';
  filesBtn.setAttribute('aria-label', 'Files');
  filesBtn.innerHTML = iconSvg('menu', 22);
  filesBtn.addEventListener('click', onFiles);

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'bar-icon-btn ink';
  backBtn.title = 'Back';
  backBtn.setAttribute('aria-label', 'Back');
  backBtn.innerHTML = iconSvg('arrow_back', 20);
  backBtn.hidden = true;
  backBtn.addEventListener('click', onBack);

  const titleCluster = document.createElement('div');
  titleCluster.className = 'title-cluster';

  const fileNameEl = document.createElement('span');
  fileNameEl.className = 'file-name';
  fileNameEl.textContent = 'Momo';

  const readOnlyBadge = document.createElement('span');
  readOnlyBadge.className = 'read-only-badge';
  readOnlyBadge.textContent = 'Read only';
  readOnlyBadge.hidden = true;

  titleCluster.append(fileNameEl, readOnlyBadge);

  const dirtyDot = document.createElement('span');
  dirtyDot.className = 'dirty-dot';
  dirtyDot.title = 'Unsaved changes';
  dirtyDot.setAttribute('aria-label', 'Unsaved changes');
  dirtyDot.hidden = true;

  const savedBadge = document.createElement('span');
  savedBadge.className = 'saved-badge';
  savedBadge.textContent = 'Saved';
  savedBadge.hidden = true;

  // While a workspace copy is being written (Android keeps the folder's files to reopen it).
  const savingBadge = document.createElement('span');
  savingBadge.className = 'saving-badge';
  savingBadge.setAttribute('role', 'status');
  savingBadge.setAttribute('aria-live', 'polite');
  const spinner = document.createElement('span');
  spinner.className = 'saving-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  savingBadge.append(spinner, document.createTextNode('Saving…'));
  savingBadge.hidden = true;

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'bar-icon-btn';
  undoBtn.title = 'Undo';
  undoBtn.setAttribute('aria-label', 'Undo');
  undoBtn.innerHTML = iconSvg('undo', 22);
  undoBtn.addEventListener('click', onUndo);

  const redoBtn = document.createElement('button');
  redoBtn.type = 'button';
  redoBtn.className = 'bar-icon-btn';
  redoBtn.title = 'Redo';
  redoBtn.setAttribute('aria-label', 'Redo');
  redoBtn.innerHTML = iconSvg('redo', 22);
  redoBtn.addEventListener('click', onRedo);

  const laserBtn = document.createElement('button');
  laserBtn.type = 'button';
  laserBtn.className = 'bar-icon-btn';
  laserBtn.title = 'Laser pointer';
  laserBtn.setAttribute('aria-label', 'Laser pointer');
  laserBtn.setAttribute('aria-pressed', 'false');
  laserBtn.innerHTML = '<span class="laser-dot" aria-hidden="true"></span>';
  laserBtn.hidden = true;
  laserBtn.addEventListener('click', () => onLaser?.());

  const searchBtn = document.createElement('button');
  searchBtn.type = 'button';
  searchBtn.className = 'bar-icon-btn';
  searchBtn.title = 'Search';
  searchBtn.setAttribute('aria-label', 'Search');
  searchBtn.innerHTML = iconSvg('search', 22);
  searchBtn.addEventListener('click', onSearch);

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'bar-icon-btn';
  toggleBtn.addEventListener('click', onToggleMode);

  const menuBtn = document.createElement('button');
  menuBtn.type = 'button';
  menuBtn.className = 'bar-icon-btn ink';
  menuBtn.title = 'Menu';
  menuBtn.setAttribute('aria-label', 'Menu');
  menuBtn.innerHTML = iconSvg('more_vert', 22);

  let lastState = {
    hasDoc: false,
    canFindFiles: false,
    previewing: true,
  };

  menuBtn.addEventListener('click', () => {
    const { hasDoc, canFindFiles, previewing } = lastState;
    const openSubmenu = [
      { id: 'open_file', label: 'File' },
      { id: 'open_folder', label: 'Folder' },
      { id: 'recent', label: 'Recent' },
    ];
    if (canFindFiles) {
      openSubmenu.push({ id: 'find_file', label: 'Find file…' });
    }
    openPopupMenu({
      anchor: menuBtn,
      alignRight: true,
      groups: [
        [
          { id: 'new', label: 'New' },
          {
            id: 'open',
            label: 'Open',
            submenu: [openSubmenu],
          },
        ],
        [
          { id: 'save_as', label: 'Save as', disabled: !hasDoc },
          { id: 'print', label: 'Print/PDF', disabled: !hasDoc || !previewing },
        ],
        [
          { id: 'theme', label: 'Theme' },
          { id: 'about', label: 'About Momo' },
        ],
        [{ id: 'clear', label: 'Clear document', disabled: !hasDoc }],
      ],
      onSelect: onMenuAction,
    });
  });

  bar.append(
    padLeft,
    filesBtn,
    backBtn,
    titleCluster,
    dirtyDot,
    savedBadge,
    savingBadge,
    undoBtn,
    redoBtn,
    laserBtn,
    searchBtn,
    toggleBtn,
    menuBtn,
  );
  wrap.appendChild(bar);

  function update({
    hasDoc,
    canShowSidebar = true,
    canFindFiles = false,
    hasHistory,
    fileName,
    dirty,
    saved,
    saving = false,
    readOnly,
    canUndo,
    canRedo,
    laserOn = false,
    previewing,
    hidden,
  }) {
    lastState = { hasDoc, canFindFiles, previewing };
    wrap.classList.toggle('hidden', Boolean(hidden));
    filesBtn.hidden = !canShowSidebar;
    backBtn.hidden = !hasHistory;
    fileNameEl.textContent = hasDoc ? fileName : 'Momo';
    readOnlyBadge.hidden = !hasDoc || !readOnly;
    dirtyDot.hidden = !hasDoc || !dirty;
    savingBadge.hidden = !saving;
    savedBadge.hidden = !hasDoc || dirty || !saved || saving;

    undoBtn.hidden = !hasDoc || previewing;
    redoBtn.hidden = !hasDoc || previewing;
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;

    laserBtn.hidden = !hasDoc || !previewing;
    laserBtn.classList.toggle('laser-on', Boolean(laserOn));
    laserBtn.setAttribute('aria-pressed', laserOn ? 'true' : 'false');
    laserBtn.title = laserOn ? 'Laser pointer on' : 'Laser pointer';
    laserBtn.setAttribute('aria-label', laserBtn.title);

    searchBtn.hidden = !hasDoc;
    toggleBtn.hidden = !hasDoc;
    if (previewing) {
      toggleBtn.title = 'Edit';
      toggleBtn.setAttribute('aria-label', 'Edit');
      toggleBtn.innerHTML = iconSvg('edit', 21);
      toggleBtn.classList.add('ink');
    } else {
      toggleBtn.title = 'Preview';
      toggleBtn.setAttribute('aria-label', 'Preview');
      toggleBtn.innerHTML = iconSvg('visibility', 22);
      toggleBtn.classList.remove('ink');
    }
  }

  return { el: wrap, update };
}
