/**
 * Built-in laser pointer for Preview mode.
 * Draws fading red SVG strokes in document coordinates inside the preview scroll
 * container so strokes stay pinned to the text while scrolling.
 *
 * Works with:
 * - Stylus / pen (`pointerType === 'pen'`) on tablets & pen displays (with palm rejection).
 * - Mouse primary drag (`pointerType === 'mouse'`) on desktop browsers.
 * Touch (`pointerType === 'touch'`) stays free for finger scrolling and native pinch zoom.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const HOLD_MS = 1500;
const FADE_MS = 400;
const MIN_GAP = 4;

/**
 * Centripetal Catmull-Rom spline converted to cubic Béziers, matching
 * `momo_mobile/assets/preview/preview.js` so fast curves stay round.
 */
export function smoothPath(pts) {
  const n = pts.length;
  if (n === 0) return '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  if (n === 1) return `${d}l0 0`;

  const dist = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]));

  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i > 0 ? i - 1 : i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < n ? i + 2 : i + 1];
    const d1 = dist(p0, p1);
    const d2 = dist(p1, p2);
    const d3 = dist(p2, p3);
    let c1 = p1;
    let c2 = p2;
    if (d1 > 0 && d2 > 0) {
      const a = 2 * d1 * d1 + 3 * d1 * d2 + d2 * d2;
      const m = 3 * d1 * (d1 + d2);
      c1 = [
        (d1 * d1 * p2[0] - d2 * d2 * p0[0] + a * p1[0]) / m,
        (d1 * d1 * p2[1] - d2 * d2 * p0[1] + a * p1[1]) / m,
      ];
    }
    if (d3 > 0 && d2 > 0) {
      const b = 2 * d3 * d3 + 3 * d3 * d2 + d2 * d2;
      const k = 3 * d3 * (d3 + d2);
      c2 = [
        (d3 * d3 * p1[0] - d2 * d2 * p3[0] + b * p2[0]) / k,
        (d3 * d3 * p1[1] - d2 * d2 * p3[1] + b * p2[1]) / k,
      ];
    }
    d +=
      `C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ` +
      `${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ` +
      `${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function hasStylusTouch(ev) {
  const list = ev.changedTouches || [];
  for (let i = 0; i < list.length; i++) {
    if (list[i].touchType === 'stylus') return true;
  }
  return false;
}

export function createLaserPointer({ scrollContainer }) {
  let enabled = false;
  let svg = null;
  let holdTimer = null;
  let clearTimer = null;
  let suppressClickUntil = 0;
  // pointerId -> { path, pts, tail, moved }
  const active = new Map();

  function ensureLayer() {
    if (!svg) {
      svg = document.createElementNS(SVG_NS, 'svg');
      svg.id = 'momo-laser';
      svg.setAttribute('aria-hidden', 'true');
    }
    if (!svg.isConnected) scrollContainer.appendChild(svg);
    return svg;
  }

  function clear() {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (clearTimer !== null) {
      clearTimeout(clearTimer);
      clearTimer = null;
    }
    active.clear();
    if (svg) {
      svg.classList.remove('fading');
      while (svg.firstChild) svg.removeChild(svg.firstChild);
    }
  }

  function isDrawingPointer(ev) {
    if (ev.pointerType === 'pen') return true;
    if (ev.pointerType === 'mouse' && ev.button === 0) return true;
    return false;
  }

  function toDocCoords(ev) {
    const rect = scrollContainer.getBoundingClientRect();
    return [
      ev.clientX - rect.left + scrollContainer.scrollLeft,
      ev.clientY - rect.top + scrollContainer.scrollTop,
    ];
  }

  function onPointerDown(ev) {
    if (!enabled || !isDrawingPointer(ev)) return;
    // Let clicks on copy buttons or task checkboxes work normally unless dragged?
    // When laser is enabled, primary pen/mouse draws directly over the document.
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (clearTimer !== null) {
      clearTimeout(clearTimer);
      clearTimer = null;
    }
    const root = ensureLayer();
    root.classList.remove('fading');
    const path = document.createElementNS(SVG_NS, 'path');
    const pt = toDocCoords(ev);
    const pts = [pt];
    path.setAttribute('d', smoothPath(pts));
    root.appendChild(path);
    active.set(ev.pointerId, { path, pts, tail: null, moved: false });
    try {
      scrollContainer.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic or unsupported capture.
    }
    ev.preventDefault();
  }

  function onPointerMove(ev) {
    const stroke = active.get(ev.pointerId);
    if (!stroke) return;
    const events = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
    const batch = events.length ? events : [ev];
    let changed = false;
    for (const sample of batch) {
      const p = toDocCoords(sample);
      const last = stroke.pts[stroke.pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < MIN_GAP) {
        stroke.tail = p;
        continue;
      }
      stroke.pts.push(p);
      stroke.tail = null;
      stroke.moved = true;
      changed = true;
    }
    if (changed) {
      stroke.path.setAttribute('d', smoothPath(stroke.pts));
    }
    ev.preventDefault();
  }

  function finishStroke(ev) {
    const stroke = active.get(ev.pointerId);
    if (!stroke) return;
    if (stroke.tail) {
      stroke.pts.push(stroke.tail);
      stroke.path.setAttribute('d', smoothPath(stroke.pts));
      stroke.moved = true;
    }
    if (stroke.moved || ev.pointerType === 'pen') {
      suppressClickUntil = Date.now() + 250;
    }
    active.delete(ev.pointerId);
    try {
      scrollContainer.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore if not captured.
    }
    if (active.size > 0) return;
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (svg) svg.classList.add('fading');
      clearTimer = setTimeout(() => {
        clearTimer = null;
        clear();
      }, FADE_MS);
    }, HOLD_MS);
  }

  // Prevent stylus scrolling/selection and reject resting palm while pen is down.
  function onTouchGuard(ev) {
    if (!enabled) return;
    if (hasStylusTouch(ev) || active.size > 0) {
      ev.preventDefault();
    }
  }

  // Suppress accidental link/image clicks right after finishing a laser stroke.
  function onClickGuard(ev) {
    if (Date.now() < suppressClickUntil) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }

  let touchGuardAttached = false;

  function setTouchGuard(attach) {
    if (attach && !touchGuardAttached) {
      scrollContainer.addEventListener('touchstart', onTouchGuard, { passive: false });
      scrollContainer.addEventListener('touchmove', onTouchGuard, { passive: false });
      touchGuardAttached = true;
    } else if (!attach && touchGuardAttached) {
      scrollContainer.removeEventListener('touchstart', onTouchGuard);
      scrollContainer.removeEventListener('touchmove', onTouchGuard);
      touchGuardAttached = false;
    }
  }

  scrollContainer.addEventListener('pointerdown', onPointerDown);
  scrollContainer.addEventListener('pointermove', onPointerMove);
  scrollContainer.addEventListener('pointerup', finishStroke);
  scrollContainer.addEventListener('pointercancel', finishStroke);
  scrollContainer.addEventListener('click', onClickGuard, true);

  return {
    setEnabled(next) {
      enabled = Boolean(next);
      scrollContainer.classList.toggle('laser-active', enabled);
      setTouchGuard(enabled);
      if (!enabled) clear();
    },
    isEnabled() {
      return enabled;
    },
    clear,
    destroy() {
      clear();
      setTouchGuard(false);
      scrollContainer.classList.remove('laser-active');
      if (svg && svg.parentNode) svg.parentNode.removeChild(svg);
      scrollContainer.removeEventListener('pointerdown', onPointerDown);
      scrollContainer.removeEventListener('pointermove', onPointerMove);
      scrollContainer.removeEventListener('pointerup', finishStroke);
      scrollContainer.removeEventListener('pointercancel', finishStroke);
      scrollContainer.removeEventListener('click', onClickGuard, true);
    },
  };
}
