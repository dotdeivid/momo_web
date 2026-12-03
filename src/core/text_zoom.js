/**
 * Shared pinch-to-zoom (two-finger touch and trackpad Ctrl/Meta+wheel)
 * for both the rendered preview and the raw Markdown editor.
 */

import { clampTextScale } from '../config/themes.js';

function touchDistance(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy) || 1;
}

function currentScale() {
  const raw = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--text-scale'),
  );
  return Number.isFinite(raw) ? raw : 1.0;
}

export function attachTextZoom({ scrollEl, onCommitScale, onSuppressScroll } = {}) {
  let pinching = false;
  let startDist = 1;
  let startScale = 1;
  let scale = 1;
  let anchor = 0;
  let wheelTimer = null;

  function scrollableHeight() {
    return scrollEl.scrollHeight - scrollEl.clientHeight;
  }

  function onTouchStart(ev) {
    if (ev.touches.length !== 2) return;
    pinching = true;
    startDist = touchDistance(ev.touches);
    startScale = scale = currentScale();
    const h = scrollableHeight();
    anchor = h > 0 ? scrollEl.scrollTop / h : 0;
    onSuppressScroll?.();
  }

  function onTouchMove(ev) {
    if (!pinching || ev.touches.length !== 2) return;
    ev.preventDefault();
    scale = clampTextScale((startScale * touchDistance(ev.touches)) / startDist);
    document.documentElement.style.setProperty('--text-scale', scale.toFixed(3));
    const h = scrollableHeight();
    if (h > 0) scrollEl.scrollTop = anchor * h;
    onSuppressScroll?.();
  }

  function onTouchEnd(ev) {
    if (!pinching || ev.touches.length >= 2) return;
    pinching = false;
    if (Math.abs(scale - startScale) > 0.005) {
      onCommitScale?.(clampTextScale(scale));
    }
  }

  function onWheel(ev) {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    const hBefore = scrollableHeight();
    const ratio = hBefore > 0 ? scrollEl.scrollTop / hBefore : 0;
    const next = clampTextScale(currentScale() * Math.exp(-ev.deltaY * 0.004));
    document.documentElement.style.setProperty('--text-scale', String(next));
    const hAfter = scrollableHeight();
    if (hAfter > 0) scrollEl.scrollTop = ratio * hAfter;
    onSuppressScroll?.();
    if (wheelTimer !== null) clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = null;
      onCommitScale?.(next);
    }, 150);
  }

  scrollEl.addEventListener('touchstart', onTouchStart, { passive: true });
  scrollEl.addEventListener('touchmove', onTouchMove, { passive: false });
  scrollEl.addEventListener('touchend', onTouchEnd, { passive: true });
  scrollEl.addEventListener('touchcancel', onTouchEnd, { passive: true });
  scrollEl.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    if (wheelTimer !== null) clearTimeout(wheelTimer);
    scrollEl.removeEventListener('touchstart', onTouchStart);
    scrollEl.removeEventListener('touchmove', onTouchMove);
    scrollEl.removeEventListener('touchend', onTouchEnd);
    scrollEl.removeEventListener('touchcancel', onTouchEnd);
    scrollEl.removeEventListener('wheel', onWheel);
  };
}
