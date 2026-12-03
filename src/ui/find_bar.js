/**
 * In-document search bar: field, current/total, prev/next, close.
 */

import { iconSvg } from './icons.js';

export function createFindBar({ onChanged, onStep, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'collapsible-bar';
  wrap.hidden = true;

  const bar = document.createElement('div');
  bar.className = 'find-bar';

  const icon = document.createElement('span');
  icon.className = 'find-icon';
  icon.innerHTML = iconSvg('search', 18);

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'find-input';
  input.placeholder = 'Search';
  input.setAttribute('aria-label', 'Search in document');
  input.addEventListener('input', () => onChanged(input.value));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      onStep(ev.shiftKey ? -1 : 1);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      onClose();
    }
  });

  const count = document.createElement('span');
  count.className = 'find-count';
  count.hidden = true;

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'bar-icon-btn ink';
  prevBtn.title = 'Previous';
  prevBtn.setAttribute('aria-label', 'Previous');
  prevBtn.innerHTML = iconSvg('chevron_left', 22);
  prevBtn.addEventListener('click', () => onStep(-1));

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'bar-icon-btn ink';
  nextBtn.title = 'Next';
  nextBtn.setAttribute('aria-label', 'Next');
  nextBtn.innerHTML = iconSvg('chevron_right', 22);
  nextBtn.addEventListener('click', () => onStep(1));

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'bar-icon-btn ink';
  closeBtn.title = 'Close search';
  closeBtn.setAttribute('aria-label', 'Close search');
  closeBtn.innerHTML = iconSvg('close', 20);
  closeBtn.addEventListener('click', onClose);

  bar.append(icon, input, count, prevBtn, nextBtn, closeBtn);
  wrap.appendChild(bar);

  return {
    el: wrap,
    get query() {
      return input.value;
    },
    setOpen(open, { query = null, focus = false } = {}) {
      wrap.hidden = !open;
      if (query !== null) input.value = query;
      if (open && focus) {
        requestAnimationFrame(() => {
          input.focus();
          input.select();
        });
      }
    },
    setHidden(hidden) {
      wrap.classList.toggle('hidden', Boolean(hidden));
    },
    setStatus({ current, total }) {
      const hasQuery = input.value.length > 0;
      count.hidden = !hasQuery;
      count.textContent = `${current}/${total}`;
      prevBtn.disabled = total === 0;
      nextBtn.disabled = total === 0;
    },
  };
}
