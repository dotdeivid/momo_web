/**
 * Top bar: Files toggle, optional link-history Back button, scrollable document tab strip
 * (with per-tab dirty dot, Read only badge, × close and + new tab), saved/saving status,
 * Undo/Redo, Laser pointer, Search, Preview/Edit toggle and Overflow menu.
 * Mirrors lib/ui/chrome.dart TopBar + _TabChip.
 */

import { openPopupMenu } from './dialogs.js';
import { iconSvg } from './icons.js';

export function createTopBar({
  onFiles,
  onBack,
  onSelectTab,
  onCloseTab,
  onAddTab,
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

  // Shown only on the empty Welcome screen when no tab/viewer is active yet.
  const titleCluster = document.createElement('div');
  titleCluster.className = 'title-cluster';

  const fileNameEl = document.createElement('span');
  fileNameEl.className = 'file-name';
  fileNameEl.textContent = 'Momo';
  titleCluster.appendChild(fileNameEl);

  // Horizontal scrollable tab strip + "+" button once any document, viewer or 2nd tab is open.
  const tabStrip = document.createElement('div');
  tabStrip.className = 'tab-strip';
  tabStrip.setAttribute('role', 'tablist');
  tabStrip.setAttribute('aria-label', 'Open documents');
  tabStrip.hidden = true;

  const newTabBtn = document.createElement('button');
  newTabBtn.type = 'button';
  newTabBtn.className = 'bar-icon-btn ink tab-new-btn';
  newTabBtn.title = 'New tab';
  newTabBtn.setAttribute('aria-label', 'New tab');
  newTabBtn.innerHTML = iconSvg('add', 20);
  newTabBtn.addEventListener('click', () => onAddTab?.());

  tabStrip.addEventListener(
    'wheel',
    (ev) => {
      if (ev.deltaY && !ev.deltaX && tabStrip.scrollWidth > tabStrip.clientWidth) {
        tabStrip.scrollLeft += ev.deltaY;
        ev.preventDefault();
      }
    },
    { passive: false },
  );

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
    viewing: false,
    canFindFiles: false,
    previewing: true,
  };
  let lastTabsSig = '';
  let lastCurrentTab = -1;

  menuBtn.addEventListener('click', () => {
    const { hasDoc, viewing, canFindFiles, previewing } = lastState;
    const openSubmenu = [
      { id: 'open_file', label: 'File' },
      { id: 'open_folder', label: 'Folder' },
      { id: 'recent', label: 'Recent' },
    ];
    if (canFindFiles) {
      openSubmenu.push({ id: 'find_file', label: 'Find file…' });
    }
    const openGroup = [
      { id: 'new', label: 'New' },
      {
        id: 'open',
        label: 'Open',
        submenu: [openSubmenu],
      },
    ];
    const appearanceGroup = [
      { id: 'theme', label: 'Theme' },
      { id: 'about', label: 'About Momo' },
    ];
    const groups = viewing
      ? [openGroup, appearanceGroup]
      : [
          openGroup,
          [
            { id: 'save_as', label: 'Save as', disabled: !hasDoc },
            { id: 'print', label: 'Print/PDF', disabled: !hasDoc || !previewing },
          ],
          appearanceGroup,
          [{ id: 'clear', label: 'Clear document', disabled: !hasDoc }],
        ];
    openPopupMenu({
      anchor: menuBtn,
      alignRight: true,
      groups,
      onSelect: onMenuAction,
    });
  });

  bar.append(
    padLeft,
    filesBtn,
    backBtn,
    titleCluster,
    tabStrip,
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

  function renderTabs(tabs, currentTab, showReadOnly) {
    const sig = tabs
      .map(
        (t, i) =>
          `${i}\u0000${t.name}\u0000${t.dirty ? 1 : 0}\u0000${i === currentTab ? 1 : 0}\u0000${
            i === currentTab && showReadOnly ? 1 : 0
          }`,
      )
      .join('\u0001');
    if (sig === lastTabsSig) return;
    lastTabsSig = sig;

    tabStrip.textContent = '';
    let selectedChip = null;

    tabs.forEach((tab, index) => {
      const selected = index === currentTab;
      const chip = document.createElement('div');
      chip.className = selected ? 'tab-chip selected' : 'tab-chip';
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', selected ? 'true' : 'false');
      chip.tabIndex = selected ? 0 : -1;
      chip.title = tab.name;

      const nameEl = document.createElement('span');
      nameEl.className = 'tab-chip-name';
      nameEl.textContent = tab.name;
      chip.appendChild(nameEl);

      if (selected && showReadOnly) {
        const ro = document.createElement('span');
        ro.className = 'read-only-badge tab-readonly';
        ro.textContent = 'Read only';
        chip.appendChild(ro);
      }

      if (tab.dirty) {
        const dot = document.createElement('span');
        dot.className = 'tab-dirty-dot';
        dot.title = 'Unsaved changes';
        dot.setAttribute('aria-label', 'Unsaved changes');
        chip.appendChild(dot);
      }

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'tab-close-btn';
      closeBtn.title = 'Close tab';
      closeBtn.setAttribute('aria-label', `Close ${tab.name}`);
      closeBtn.innerHTML = iconSvg('close', 15);
      closeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onCloseTab?.(index);
      });
      chip.appendChild(closeBtn);

      chip.addEventListener('click', () => onSelectTab?.(index));
      chip.addEventListener('auxclick', (ev) => {
        if (ev.button === 1) {
          ev.preventDefault();
          onCloseTab?.(index);
        }
      });
      chip.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          onSelectTab?.(index);
        }
      });

      if (selected) selectedChip = chip;
      tabStrip.appendChild(chip);
    });

    tabStrip.appendChild(newTabBtn);

    if (selectedChip && currentTab !== lastCurrentTab) {
      lastCurrentTab = currentTab;
      requestAnimationFrame(() => {
        selectedChip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    } else {
      lastCurrentTab = currentTab;
    }
  }

  function update({
    tabs = [],
    currentTab = 0,
    showTabs = false,
    viewing = false,
    hasDoc,
    canShowSidebar = true,
    canFindFiles = false,
    hasHistory,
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
    const hasActiveDoc = Boolean(hasDoc && !viewing);
    lastState = { hasDoc: hasActiveDoc, viewing, canFindFiles, previewing };
    wrap.classList.toggle('hidden', Boolean(hidden));
    filesBtn.hidden = !canShowSidebar;
    backBtn.hidden = Boolean(viewing) || !hasHistory;

    titleCluster.hidden = Boolean(showTabs);
    tabStrip.hidden = !showTabs;
    if (showTabs) {
      renderTabs(tabs, currentTab, Boolean(readOnly && !viewing));
    }

    savingBadge.hidden = !saving;
    savedBadge.hidden = !hasActiveDoc || dirty || !saved || saving;

    undoBtn.hidden = !hasActiveDoc || previewing;
    redoBtn.hidden = !hasActiveDoc || previewing;
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;

    laserBtn.hidden = !hasActiveDoc || !previewing;
    laserBtn.classList.toggle('laser-on', Boolean(laserOn));
    laserBtn.setAttribute('aria-pressed', laserOn ? 'true' : 'false');
    laserBtn.title = laserOn ? 'Laser pointer on' : 'Laser pointer';
    laserBtn.setAttribute('aria-label', laserBtn.title);

    searchBtn.hidden = !hasActiveDoc;
    toggleBtn.hidden = !hasActiveDoc;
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
