/**
 * Markdown formatting toolbar shown in edit mode.
 * Mirrors lib/ui/chrome.dart FormatToolbar.
 */

import { CODE_LANGUAGES } from '../config/themes.js';
import { openPopupMenu } from './dialogs.js';
import { iconSvg } from './icons.js';

export function createFormatToolbar({
  extraClass = '',
  getRecentLanguages,
  onHeading,
  onBold,
  onItalic,
  onInlineCode,
  onCodeBlock,
  onLink,
  onImage,
  onTask,
}) {
  const bar = document.createElement('div');
  bar.className = `format-toolbar ${extraClass}`.trim();

  function addBtn({ label = null, icon = null, tooltip, onClick }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool-btn';
    btn.title = tooltip;
    btn.setAttribute('aria-label', tooltip);
    if (icon) btn.innerHTML = iconSvg(icon, 22);
    else btn.textContent = label;
    btn.addEventListener('click', (ev) => onClick(ev, btn));
    bar.appendChild(btn);
    return btn;
  }

  addBtn({
    label: 'H',
    tooltip: 'Heading',
    onClick: (_ev, btn) => {
      openPopupMenu({
        anchor: btn,
        groups: [
          [
            forLevel(1),
            forLevel(2),
            forLevel(3),
            forLevel(4),
            forLevel(5),
            forLevel(6),
            { id: '0', label: 'Normal text' },
          ],
        ],
        onSelect: (id) => onHeading(Number.parseInt(id, 10)),
      });
    },
  });

  function forLevel(level) {
    return {
      id: String(level),
      label: `Heading ${level}`,
      style: { fontSize: `${21 - level * 1.3}px`, fontWeight: '700' },
    };
  }

  addBtn({ icon: 'format_bold', tooltip: 'Bold', onClick: () => onBold() });
  addBtn({ icon: 'format_italic', tooltip: 'Italic', onClick: () => onItalic() });
  addBtn({ icon: 'code', tooltip: 'Inline code', onClick: () => onInlineCode() });

  addBtn({
    icon: 'data_object',
    tooltip: 'Code block',
    onClick: (_ev, btn) => {
      const recentTags = getRecentLanguages ? getRecentLanguages() : [];
      const recentItems = [];
      for (const tag of recentTags) {
        const match = CODE_LANGUAGES.find((entry) => entry[1] === tag);
        if (match) recentItems.push({ id: match[1], label: match[0] });
      }
      const restItems = CODE_LANGUAGES.filter((entry) => !recentTags.includes(entry[1])).map(
        (entry) => ({ id: entry[1], label: entry[0] }),
      );
      const groups = recentItems.length ? [recentItems, restItems] : [restItems];
      openPopupMenu({
        anchor: btn,
        groups,
        onSelect: (tag) => onCodeBlock(tag),
      });
    },
  });

  addBtn({ icon: 'link', tooltip: 'Link', onClick: () => onLink() });
  addBtn({ icon: 'image', tooltip: 'Image', onClick: () => onImage() });
  addBtn({ icon: 'check_box', tooltip: 'Task', onClick: () => onTask() });

  return {
    el: bar,
    setVisible(visible) {
      bar.hidden = !visible;
    },
  };
}
