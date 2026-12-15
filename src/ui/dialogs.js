/**
 * Modal dialogs and popup menus for Momo Web.
 * Mirrors lib/ui/dialogs.dart and DESIGN.md component specs.
 */

import { OPEN_SOURCE_LICENSES } from '../config/cdn.js';
import { searchFiles } from '../core/file_search.js';
import {
  MAX_TEXT_SCALE,
  MIN_TEXT_SCALE,
  MOMO_FONTS,
  MOMO_STYLES,
  MOMO_THEMES,
  TEXT_SCALE_STEP,
  clampTextScale,
  readingFamily,
} from '../config/themes.js';
import { iconSvg } from './icons.js';

let activeMenuCleanup = null;

export function closePopupMenu() {
  if (activeMenuCleanup) {
    activeMenuCleanup();
    activeMenuCleanup = null;
  }
}

/**
 * Opens an anchored popup menu (supports grouped items with dividers and disabled items).
 * `groups` is an array of arrays of `{ id, label, disabled?, style? }`.
 */
export function openPopupMenu({ anchor, groups, alignRight = false, onSelect }) {
  closePopupMenu();

  const menu = document.createElement('div');
  menu.className = 'momo-menu';
  menu.setAttribute('role', 'menu');

  for (let g = 0; g < groups.length; g++) {
    if (g > 0) {
      const div = document.createElement('div');
      div.className = 'momo-menu-divider';
      menu.appendChild(div);
    }
    for (const item of groups[g]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'momo-menu-item';
      btn.setAttribute('role', 'menuitem');
      if (item.submenu) {
        const label = document.createElement('span');
        label.className = 'momo-menu-label';
        label.textContent = item.label;
        const chevron = document.createElement('span');
        chevron.className = 'momo-menu-chevron';
        chevron.innerHTML = iconSvg('chevron_right', 16);
        btn.setAttribute('aria-haspopup', 'menu');
        btn.append(label, chevron);
      } else {
        btn.textContent = item.label;
      }
      if (item.disabled) btn.disabled = true;
      if (item.style) Object.assign(btn.style, item.style);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (item.submenu) {
          openPopupMenu({ anchor, groups: item.submenu, alignRight, onSelect });
          return;
        }
        closePopupMenu();
        onSelect(item.id);
      });
      menu.appendChild(btn);
    }
  }

  document.body.appendChild(menu);

  const rect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  let top = rect.bottom + 4;
  if (top + menuRect.height > window.innerHeight - 8) {
    top = Math.max(8, rect.top - menuRect.height - 4);
  }
  let left = alignRight ? rect.right - menuRect.width : rect.left;
  left = Math.max(8, Math.min(left, window.innerWidth - menuRect.width - 8));
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;

  const onDocClick = (ev) => {
    if (!menu.contains(ev.target) && !anchor.contains(ev.target)) {
      closePopupMenu();
    }
  };
  const onKey = (ev) => {
    if (ev.key === 'Escape') closePopupMenu();
  };
  setTimeout(() => {
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey);
  }, 0);

  activeMenuCleanup = () => {
    document.removeEventListener('click', onDocClick, true);
    document.removeEventListener('keydown', onKey);
    menu.remove();
  };
}

function openDialog({ maxWidth = 580, alignTop = false, build, onDismissValue = null }) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;
    const scrim = document.createElement('div');
    scrim.className = alignTop ? 'momo-scrim align-top' : 'momo-scrim';

    const card = document.createElement('div');
    card.className = 'momo-card';
    card.style.maxWidth = `${maxWidth}px`;
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    const vv = window.visualViewport;
    function syncViewportInset() {
      if (!vv) return;
      const kb = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      scrim.style.setProperty('--kb-inset', `${kb}px`);
    }
    syncViewportInset();
    vv?.addEventListener('resize', syncViewportInset);
    vv?.addEventListener('scroll', syncViewportInset);

    let closed = false;
    function close(value) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      vv?.removeEventListener('resize', syncViewportInset);
      vv?.removeEventListener('scroll', syncViewportInset);
      scrim.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
      resolve(value);
    }

    function onKey(ev) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        close(onDismissValue);
      }
    }

    scrim.addEventListener('click', (ev) => {
      if (ev.target === scrim) close(onDismissValue);
    });
    document.addEventListener('keydown', onKey);

    build(card, close);
    scrim.appendChild(card);
    document.body.appendChild(scrim);
  });
}

function makeCloseBtn(onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bar-icon-btn ink';
  btn.title = 'Close';
  btn.setAttribute('aria-label', 'Close');
  btn.innerHTML = iconSvg('close', 20);
  btn.addEventListener('click', onClick);
  return btn;
}

export function confirmClear(name) {
  return openDialog({
    maxWidth: 580,
    onDismissValue: false,
    build(card, close) {
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.style.marginBottom = '10px';
      title.textContent = 'Clear document?';

      const body = document.createElement('p');
      body.className = 'dialog-body';
      body.textContent = `Clear all text from "${name}"? You can undo this action.`;

      const stack = document.createElement('div');
      stack.className = 'dialog-stack';
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'btn-primary';
      ok.textContent = 'Clear';
      ok.addEventListener('click', () => close(true));

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn-text';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', () => close(false));

      stack.append(ok, cancel);
      card.append(title, body, stack);
      cancel.focus();
    },
  });
}

export function askUnsavedChanges(name) {
  return openDialog({
    maxWidth: 580,
    onDismissValue: 'cancel',
    build(card, close) {
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.style.marginBottom = '10px';
      title.textContent = 'Unsaved changes';

      const body = document.createElement('p');
      body.className = 'dialog-body';
      body.textContent = `Save changes to "${name}"?`;

      const stack = document.createElement('div');
      stack.className = 'dialog-stack';

      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn-primary';
      save.textContent = 'Save';
      save.addEventListener('click', () => close('save'));

      const discard = document.createElement('button');
      discard.type = 'button';
      discard.className = 'btn-text';
      discard.textContent = "Don't save";
      discard.addEventListener('click', () => close('discard'));

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn-text';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', () => close('cancel'));

      stack.append(save, discard, cancel);
      card.append(title, body, stack);
      save.focus();
    },
  });
}

export function askFileName({ title = 'Save document', message = null, initial = '', actionLabel = 'Save' }) {
  return openDialog({
    maxWidth: 580,
    onDismissValue: null,
    build(card, close) {
      const h = document.createElement('h2');
      h.className = 'dialog-title';
      h.style.marginBottom = '10px';
      h.textContent = title;
      card.appendChild(h);

      if (message) {
        const p = document.createElement('p');
        p.className = 'dialog-body';
        p.style.marginBottom = '12px';
        p.textContent = message;
        card.appendChild(p);
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'dialog-field';
      input.value = initial;

      const submit = () => {
        const val = input.value.trim();
        if (val) close(val);
      };

      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          submit();
        }
      });

      const stack = document.createElement('div');
      stack.className = 'dialog-stack';
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'btn-primary';
      ok.textContent = actionLabel;
      ok.addEventListener('click', submit);

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn-text';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', () => close(null));

      stack.append(ok, cancel);
      card.append(input, stack);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    },
  });
}

export function confirmDelete(name) {
  return openDialog({
    maxWidth: 580,
    onDismissValue: false,
    build(card, close) {
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.style.marginBottom = '10px';
      title.textContent = `Delete "${name}"?`;

      const body = document.createElement('p');
      body.className = 'dialog-body';
      body.textContent = "This can't be undone.";

      const stack = document.createElement('div');
      stack.className = 'dialog-stack';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-primary';
      del.textContent = 'Delete';
      del.addEventListener('click', () => close(true));

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn-text';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', () => close(false));

      stack.append(del, cancel);
      card.append(title, body, stack);
      cancel.focus();
    },
  });
}

export function askRecoverDraft(name) {
  return openDialog({
    maxWidth: 580,
    onDismissValue: false,
    build(card, close) {
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.style.marginBottom = '10px';
      title.textContent = 'Recover unsaved changes?';

      const body = document.createElement('p');
      body.className = 'dialog-body';
      body.textContent = `Momo found unsaved changes to "${name}".`;

      const stack = document.createElement('div');
      stack.className = 'dialog-stack';

      const recover = document.createElement('button');
      recover.type = 'button';
      recover.className = 'btn-primary';
      recover.textContent = 'Recover';
      recover.addEventListener('click', () => close(true));

      const discard = document.createElement('button');
      discard.type = 'button';
      discard.className = 'btn-text';
      discard.textContent = 'Discard';
      discard.addEventListener('click', () => close(false));

      stack.append(recover, discard);
      card.append(title, body, stack);
      recover.focus();
    },
  });
}

export function showThemeDialog({ current, onPreview }) {
  return openDialog({
    maxWidth: 900,
    onDismissValue: null,
    build(card, close) {
      let theme = current.theme;
      let font = current.font;
      let style = current.style;
      let textScale = clampTextScale(current.textScale ?? 1.0);

      const header = document.createElement('div');
      header.className = 'dialog-header';
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.textContent = 'Theme';
      header.append(title, makeCloseBtn(() => close(null)));

      // Font and Text size side by side, wrapping on narrow screens.
      const topRow = document.createElement('div');
      topRow.className = 'theme-top-row';

      const fontGroup = document.createElement('div');
      fontGroup.className = 'theme-stepper-group';

      const fontLabel = document.createElement('p');
      fontLabel.className = 'theme-label';
      fontLabel.textContent = 'Font';

      const stepper = document.createElement('div');
      stepper.className = 'font-stepper';
      const prevFont = document.createElement('button');
      prevFont.type = 'button';
      prevFont.className = 'bar-icon-btn ink';
      prevFont.title = 'Previous font';
      prevFont.setAttribute('aria-label', 'Previous font');
      prevFont.innerHTML = iconSvg('chevron_left', 20);

      const fontName = document.createElement('span');
      fontName.className = 'font-name';

      const nextFont = document.createElement('button');
      nextFont.type = 'button';
      nextFont.className = 'bar-icon-btn ink';
      nextFont.title = 'Next font';
      nextFont.setAttribute('aria-label', 'Next font');
      nextFont.innerHTML = iconSvg('chevron_right', 20);

      stepper.append(prevFont, fontName, nextFont);
      fontGroup.append(fontLabel, stepper);

      // Text size stepper
      const sizeGroup = document.createElement('div');
      sizeGroup.className = 'theme-stepper-group';

      const sizeLabel = document.createElement('p');
      sizeLabel.className = 'theme-label';
      sizeLabel.textContent = 'Text size';

      const sizeStepper = document.createElement('div');
      sizeStepper.className = 'font-stepper';

      const smallerBtn = document.createElement('button');
      smallerBtn.type = 'button';
      smallerBtn.className = 'bar-icon-btn ink';
      smallerBtn.title = 'Smaller text';
      smallerBtn.setAttribute('aria-label', 'Smaller text');
      smallerBtn.innerHTML = iconSvg('text_decrease', 20);

      const sizeValue = document.createElement('span');
      sizeValue.className = 'text-size-value';

      const largerBtn = document.createElement('button');
      largerBtn.type = 'button';
      largerBtn.className = 'bar-icon-btn ink';
      largerBtn.title = 'Larger text';
      largerBtn.setAttribute('aria-label', 'Larger text');
      largerBtn.innerHTML = iconSvg('text_increase', 20);

      sizeStepper.append(smallerBtn, sizeValue, largerBtn);
      sizeGroup.append(sizeLabel, sizeStepper);
      topRow.append(fontGroup, sizeGroup);

      // Colors
      const colorsLabel = document.createElement('p');
      colorsLabel.className = 'theme-label';
      colorsLabel.textContent = 'Colors';
      const colorGrid = document.createElement('div');
      colorGrid.className = 'chip-grid';

      const colorButtons = MOMO_THEMES.map((option) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'option-chip';
        btn.textContent = option.label;
        btn.style.background = option.background;
        btn.style.color = option.text;
        btn.addEventListener('click', () => {
          theme = option;
          syncUi();
          onPreview({ theme, font, style, textScale });
        });
        colorGrid.appendChild(btn);
        return { option, btn };
      });

      // Styles
      const styleLabel = document.createElement('p');
      styleLabel.className = 'theme-label';
      styleLabel.textContent = 'Style';
      const styleGrid = document.createElement('div');
      styleGrid.className = 'chip-grid';

      const styleButtons = MOMO_STYLES.map((option) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'option-chip';
        btn.textContent = option.label;
        btn.addEventListener('click', () => {
          style = option;
          syncUi();
          onPreview({ theme, font, style, textScale });
        });
        styleGrid.appendChild(btn);
        return { option, btn };
      });

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'btn-primary compact';
      saveBtn.textContent = 'Save';
      saveBtn.addEventListener('click', () => close({ theme, font, style, textScale }));

      function cycleFont(delta) {
        const i = MOMO_FONTS.indexOf(font);
        font = MOMO_FONTS[(i + delta + MOMO_FONTS.length) % MOMO_FONTS.length];
        syncUi();
        onPreview({ theme, font, style, textScale });
      }

      function stepTextScale(direction) {
        textScale = clampTextScale(textScale + direction * TEXT_SCALE_STEP);
        syncUi();
        onPreview({ theme, font, style, textScale });
      }

      prevFont.addEventListener('click', () => cycleFont(-1));
      nextFont.addEventListener('click', () => cycleFont(1));
      smallerBtn.addEventListener('click', () => stepTextScale(-1));
      largerBtn.addEventListener('click', () => stepTextScale(1));

      function syncUi() {
        fontName.textContent = font.label;
        fontName.style.fontFamily = font.preview;

        sizeValue.textContent = `${Math.round(textScale * 100)} %`;
        smallerBtn.disabled = textScale <= MIN_TEXT_SCALE;
        largerBtn.disabled = textScale >= MAX_TEXT_SCALE;

        for (const { option, btn } of colorButtons) {
          const selected = option.id === theme.id;
          btn.classList.toggle('selected', selected);
          btn.style.fontFamily = font.ui;
          btn.style.borderColor = selected ? theme.text : 'transparent';
        }

        for (const { option, btn } of styleButtons) {
          const selected = option.id === style.id;
          btn.classList.toggle('selected', selected);
          btn.style.background = theme.background;
          btn.style.color = theme.text;
          btn.style.fontFamily = readingFamily(option, font);
          btn.style.borderColor = selected ? theme.text : theme.divider;
        }
      }

      syncUi();
      card.append(
        header,
        topRow,
        colorsLabel,
        colorGrid,
        styleLabel,
        styleGrid,
        saveBtn,
      );
      saveBtn.focus();
    },
  });
}

function showLicensesDialog() {
  return openDialog({
    maxWidth: 560,
    onDismissValue: null,
    build(card, close) {
      const header = document.createElement('div');
      header.className = 'dialog-header';
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.textContent = 'Open source licenses';
      header.append(title, makeCloseBtn(() => close(null)));

      const list = document.createElement('div');
      list.className = 'license-list';
      for (const lib of OPEN_SOURCE_LICENSES) {
        const row = document.createElement('div');
        row.className = 'license-row';
        const name = document.createElement('div');
        name.className = 'license-name';
        name.textContent = `${lib.name} (${lib.version})`;
        const meta = document.createElement('div');
        meta.className = 'license-meta';
        meta.textContent = lib.license;
        row.append(name, meta);
        list.appendChild(row);
      }

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'btn-text';
      closeBtn.textContent = 'Close';
      closeBtn.addEventListener('click', () => close(null));

      card.append(header, list, closeBtn);
    },
  });
}

export function showAboutDialog() {
  return openDialog({
    maxWidth: 480,
    onDismissValue: null,
    build(card, close) {
      const header = document.createElement('div');
      header.className = 'dialog-header';
      header.style.marginBottom = '4px';
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.textContent = 'Momo Web';
      header.append(title, makeCloseBtn(() => close(null)));

      const version = document.createElement('p');
      version.className = 'dialog-muted';
      version.style.margin = '0 0 16px';
      version.textContent = 'Version 1.0.0 · Browser edition';

      const desc = document.createElement('p');
      desc.className = 'dialog-body';
      desc.style.marginBottom = '12px';
      desc.textContent = 'A quiet Markdown reader and editor for the browser.';

      const privacy = document.createElement('p');
      privacy.className = 'dialog-muted';
      privacy.style.margin = '0 0 16px';
      privacy.textContent =
        'Local-only: your files stay in your browser memory and are never uploaded to any server.';

      const author = document.createElement('p');
      author.className = 'dialog-muted';
      author.style.margin = '0 0 20px';
      author.append('Made by ');
      const link = document.createElement('a');
      link.className = 'dialog-link';
      link.href = 'https://github.com/dotdeivid/momo';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'dotdeivid';
      author.appendChild(link);

      const licensesBtn = document.createElement('button');
      licensesBtn.type = 'button';
      licensesBtn.className = 'btn-text';
      licensesBtn.textContent = 'Open source licenses';
      licensesBtn.addEventListener('click', () => {
        void showLicensesDialog();
      });

      card.append(header, version, desc, privacy, author, licensesBtn);
    },
  });
}

export function showRecentDialog(recents) {
  return openDialog({
    maxWidth: 560,
    onDismissValue: null,
    build(card, close) {
      const header = document.createElement('div');
      header.className = 'dialog-header';
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.textContent = 'Recent';
      header.append(title, makeCloseBtn(() => close(null)));

      if (!recents || !recents.length) {
        const emptyTitle = document.createElement('p');
        emptyTitle.className = 'dialog-body';
        emptyTitle.style.margin = '0 0 4px';
        emptyTitle.textContent = 'No recent workspaces yet';

        const emptySub = document.createElement('p');
        emptySub.className = 'dialog-muted';
        emptySub.style.margin = '0 0 12px';
        emptySub.textContent = 'Workspaces and files you open will appear here.';

        card.append(header, emptyTitle, emptySub);
        return;
      }

      const list = document.createElement('div');
      list.className = 'recent-dialog-list';
      for (const item of recents) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'recent-dialog-row';
        row.innerHTML = iconSvg(item.kind === 'folder' ? 'folder' : 'description', 18);

        const textCol = document.createElement('span');
        textCol.className = 'recent-dialog-text';

        const nameEl = document.createElement('span');
        nameEl.className = 'recent-dialog-name';
        nameEl.textContent = item.name;

        const kindEl = document.createElement('span');
        kindEl.className = 'recent-dialog-kind';
        kindEl.textContent = item.kind === 'folder' ? 'Folder' : 'File';

        textCol.append(nameEl, kindEl);
        row.appendChild(textCol);
        row.addEventListener('click', () => close(item.id));
        list.appendChild(row);
      }

      card.append(header, list);
    },
  });
}

export function showFindFileDialog(entries) {
  return openDialog({
    maxWidth: 560,
    alignTop: true,
    onDismissValue: null,
    build(card, close) {
      const header = document.createElement('div');
      header.className = 'dialog-header';
      const title = document.createElement('h2');
      title.className = 'dialog-title';
      title.textContent = 'Find file';
      header.append(title, makeCloseBtn(() => close(null)));

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'momo-underline-input';
      input.placeholder = 'Type part of a name';
      input.setAttribute('aria-label', 'Find file');
      input.style.marginBottom = '8px';

      const list = document.createElement('div');
      list.className = 'recent-dialog-list';

      let found = [];
      let selectedIndex = 0;

      function render() {
        found = searchFiles(entries, input.value);
        if (selectedIndex >= found.length) selectedIndex = Math.max(0, found.length - 1);
        list.textContent = '';

        if (!found.length) {
          const empty = document.createElement('p');
          empty.className = 'dialog-muted';
          empty.style.margin = '12px 0';
          empty.textContent = 'No files match.';
          list.appendChild(empty);
          return;
        }

        found.forEach((entry, idx) => {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = `recent-dialog-row${idx === selectedIndex ? ' active' : ''}`;

          const textCol = document.createElement('span');
          textCol.className = 'recent-dialog-text';

          const nameEl = document.createElement('span');
          nameEl.className = 'recent-dialog-name';
          nameEl.textContent = entry.name;
          textCol.appendChild(nameEl);

          if (entry.folder) {
            const folderEl = document.createElement('span');
            folderEl.className = 'recent-dialog-kind';
            folderEl.textContent = entry.folder;
            textCol.appendChild(folderEl);
          }

          row.appendChild(textCol);
          row.addEventListener('click', () => close(entry));
          list.appendChild(row);
        });
      }

      input.addEventListener('input', () => {
        selectedIndex = 0;
        render();
      });

      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (found.length) close(found[selectedIndex] || found[0]);
        } else if (ev.key === 'ArrowDown' && found.length) {
          ev.preventDefault();
          selectedIndex = (selectedIndex + 1) % found.length;
          render();
          list.children[selectedIndex]?.scrollIntoView({ block: 'nearest' });
        } else if (ev.key === 'ArrowUp' && found.length) {
          ev.preventDefault();
          selectedIndex = (selectedIndex - 1 + found.length) % found.length;
          render();
          list.children[selectedIndex]?.scrollIntoView({ block: 'nearest' });
        }
      });

      render();
      card.append(header, input, list);
      requestAnimationFrame(() => input.focus());
    },
  });
}
