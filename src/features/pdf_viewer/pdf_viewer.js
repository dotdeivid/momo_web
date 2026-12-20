/**
 * Optional decoupled feature module: read-only PDF viewer inside Momo Web.
 *
 * To remove this module:
 * 1. Delete `momo_web/src/features/pdf_viewer/`.
 * 2. Remove the `createPdfViewer` import & registration in `momo_web/src/main.js`.
 */

import { CDN } from '../../config/cdn.js';
import { iconSvg } from '../../ui/icons.js';

let pdfjsPromise = null;
let cssLoaded = false;

function ensureStylesheet() {
  if (cssLoaded) return;
  cssLoaded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./pdf_viewer.css', import.meta.url).href;
  document.head.appendChild(link);
}

async function loadPdfJs() {
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = import(CDN.pdfjs)
    .then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker;
      return lib;
    })
    .catch((err) => {
      pdfjsPromise = null;
      throw err;
    });
  return pdfjsPromise;
}

function parseHexRgb(hex) {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Luminance-based duotone matching lib/features/pdf_viewer/pdf_viewer.dart:
 * black -> ink (theme.text), white -> paper (theme.background).
 */
function applyDarkDuotone(canvas, theme) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = img.data;
  const [ir, ig, ib] = parseHexRgb(theme.text);
  const [pr, pg, pb] = parseHexRgb(theme.background);
  const dr = pr - ir;
  const dg = pg - ig;
  const db = pb - ib;

  for (let i = 0; i < data.length; i += 4) {
    const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
    data[i] = Math.round(ir + dr * lum);
    data[i + 1] = Math.round(ig + dg * lum);
    data[i + 2] = Math.round(ib + db * lum);
  }
  ctx.putImageData(img, 0, 0);
}

export function createPdfViewer() {
  return {
    id: 'pdf',
    extensions: new Set(['pdf']),

    async open({
      container = null,
      entry,
      readBytes,
      getAppearance,
      isOriginal,
      setOriginal,
      onToast,
      registerClose,
      registerRefresh,
      onClose,
    }) {
      ensureStylesheet();

      let original = isOriginal(entry.id);
      let zoom = 1;
      let pdfDoc = null;
      let observer = null;
      let resizeObserver = null;
      let wheelZoomTimer = null;
      let closed = false;
      const renderedKeys = new Map(); // pageIndex -> renderKey

      const overlay = document.createElement('div');
      overlay.className = container ? 'pdf-overlay inline' : 'pdf-overlay';
      overlay.setAttribute('role', container ? 'region' : 'dialog');
      overlay.setAttribute('aria-label', entry.name);

      // Top bar
      const bar = document.createElement('div');
      bar.className = 'pdf-topbar';

      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'bar-icon-btn ink';
      backBtn.title = 'Back';
      backBtn.setAttribute('aria-label', 'Back');
      backBtn.innerHTML = iconSvg('arrow_back', 22);

      const title = document.createElement('span');
      title.className = 'pdf-title';
      title.textContent = entry.name;

      const zoomOutBtn = document.createElement('button');
      zoomOutBtn.type = 'button';
      zoomOutBtn.className = 'bar-icon-btn';
      zoomOutBtn.title = 'Zoom out';
      zoomOutBtn.setAttribute('aria-label', 'Zoom out');
      zoomOutBtn.innerHTML = iconSvg('zoom_out', 20);

      const zoomLabel = document.createElement('span');
      zoomLabel.className = 'pdf-zoom-label';
      zoomLabel.textContent = '100%';

      const zoomInBtn = document.createElement('button');
      zoomInBtn.type = 'button';
      zoomInBtn.className = 'bar-icon-btn';
      zoomInBtn.title = 'Zoom in';
      zoomInBtn.setAttribute('aria-label', 'Zoom in');
      zoomInBtn.innerHTML = iconSvg('zoom_in', 20);

      const colorsBtn = document.createElement('button');
      colorsBtn.type = 'button';
      colorsBtn.className = 'bar-icon-btn';

      const downloadBtn = document.createElement('button');
      downloadBtn.type = 'button';
      downloadBtn.className = 'bar-icon-btn';
      downloadBtn.title = 'Download';
      downloadBtn.setAttribute('aria-label', 'Download');
      downloadBtn.innerHTML = iconSvg('download', 20);

      bar.append(backBtn, title, zoomOutBtn, zoomLabel, zoomInBtn, colorsBtn, downloadBtn);

      const scroll = document.createElement('div');
      scroll.className = 'pdf-scroll';
      const pagesWrap = document.createElement('div');
      pagesWrap.className = 'pdf-pages';
      const status = document.createElement('div');
      status.className = 'pdf-status';
      status.textContent = 'Loading PDF…';
      scroll.appendChild(status);

      const indicator = document.createElement('div');
      indicator.className = 'pdf-page-indicator';
      indicator.hidden = true;

      overlay.append(bar, scroll, indicator);
      (container || document.body).appendChild(overlay);

      const pageSlots = [];
      let rawBytes = null;

      function updateColorButton() {
        colorsBtn.title = original ? 'Momo colors' : 'Original colors';
        colorsBtn.setAttribute('aria-label', colorsBtn.title);
        colorsBtn.innerHTML = iconSvg('invert_colors', 20);
        colorsBtn.style.color = original ? 'var(--text)' : 'var(--muted)';
      }

      function computePageWidth() {
        const avail = Math.max(240, scroll.clientWidth - 32);
        return Math.round(avail * zoom);
      }

      function layoutSlots() {
        const width = computePageWidth();
        const theme = getAppearance().theme;
        const lightMomo = !original && !theme.isDark;
        for (const slot of pageSlots) {
          const ratio = Number(slot.dataset.ratio || '1.414');
          slot.style.width = `${width}px`;
          slot.style.height = `${Math.round(width * ratio)}px`;
          slot.classList.toggle('light-momo', lightMomo);
        }
        zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
        zoomOutBtn.disabled = zoom <= 0.6;
        zoomInBtn.disabled = zoom >= 3.0;
      }

      async function renderSlot(slot) {
        if (!pdfDoc || closed) return;
        const pageIndex = Number(slot.dataset.pageIndex);
        const theme = getAppearance().theme;
        const width = computePageWidth();
        const key = `${width}:${original}:${theme.id}`;
        if (renderedKeys.get(pageIndex) === key) return;
        renderedKeys.set(pageIndex, key);

        try {
          const page = await pdfDoc.getPage(pageIndex + 1);
          if (closed || renderedKeys.get(pageIndex) !== key) return;
          const baseVp = page.getViewport({ scale: 1 });
          const actualRatio = baseVp.height / baseVp.width;
          if (Math.abs(actualRatio - Number(slot.dataset.ratio || '1.414')) > 0.005) {
            slot.dataset.ratio = String(actualRatio);
            slot.style.height = `${Math.round(width * actualRatio)}px`;
          }
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const scale = (width / baseVp.width) * dpr;
          const viewport = page.getViewport({ scale });

          let canvas = slot.querySelector('canvas');
          if (!canvas) {
            canvas = document.createElement('canvas');
            slot.appendChild(canvas);
          }
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));

          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (closed || renderedKeys.get(pageIndex) !== key) return;

          if (!original && theme.isDark) {
            applyDarkDuotone(canvas, theme);
          }
        } catch {
          renderedKeys.delete(pageIndex);
        }
      }

      function updateVisibleIndicator() {
        if (!pageSlots.length) return;
        const mid = scroll.scrollTop + scroll.clientHeight * 0.35;
        let current = 0;
        for (let i = 0; i < pageSlots.length; i++) {
          if (pageSlots[i].offsetTop <= mid) current = i;
          else break;
        }
        indicator.textContent = `${current + 1} / ${pageSlots.length}`;
      }

      function rerenderVisible() {
        layoutSlots();
        renderedKeys.clear();
        const viewTop = scroll.scrollTop - 300;
        const viewBottom = scroll.scrollTop + scroll.clientHeight + 300;
        for (const slot of pageSlots) {
          const top = slot.offsetTop;
          const bottom = top + slot.offsetHeight;
          if (bottom >= viewTop && top <= viewBottom) {
            void renderSlot(slot);
          }
        }
      }

      function close() {
        if (closed) return;
        closed = true;
        if (wheelZoomTimer !== null) {
          clearTimeout(wheelZoomTimer);
          wheelZoomTimer = null;
        }
        document.removeEventListener('keydown', onKeyDown);
        observer?.disconnect();
        resizeObserver?.disconnect();
        pdfDoc?.destroy();
        overlay.remove();
        onClose?.();
      }
      registerClose?.(close);
      registerRefresh?.(() => {
        if (!closed && pdfDoc) rerenderVisible();
      });

      function onKeyDown(ev) {
        if (ev.key === 'Escape') {
          if (ev.defaultPrevented || document.querySelector('.momo-scrim, .momo-menu')) return;
          ev.preventDefault();
          close();
        }
      }

      backBtn.addEventListener('click', close);
      colorsBtn.addEventListener('click', () => {
        original = !original;
        setOriginal(entry.id, original);
        updateColorButton();
        rerenderVisible();
      });
      zoomInBtn.addEventListener('click', () => {
        zoom = Math.min(3.0, Math.round((zoom + 0.25) * 100) / 100);
        rerenderVisible();
      });
      zoomOutBtn.addEventListener('click', () => {
        zoom = Math.max(0.6, Math.round((zoom - 0.25) * 100) / 100);
        rerenderVisible();
      });
      downloadBtn.addEventListener('click', () => {
        if (!rawBytes) return;
        const blob = new Blob([rawBytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = entry.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        onToast?.(`Downloaded ${entry.name}`);
      });
      scroll.addEventListener('scroll', updateVisibleIndicator, { passive: true });
      scroll.addEventListener(
        'wheel',
        (ev) => {
          if (!ev.ctrlKey && !ev.metaKey) return;
          ev.preventDefault();
          const delta = ev.deltaY < 0 ? 0.15 : -0.15;
          const nextZoom = Math.max(0.6, Math.min(3.0, Math.round((zoom + delta) * 100) / 100));
          if (nextZoom === zoom) return;
          zoom = nextZoom;
          layoutSlots();
          if (wheelZoomTimer !== null) clearTimeout(wheelZoomTimer);
          wheelZoomTimer = setTimeout(() => {
            wheelZoomTimer = null;
            if (!closed) rerenderVisible();
          }, 100);
        },
        { passive: false },
      );
      document.addEventListener('keydown', onKeyDown);

      updateColorButton();

      try {
        const [pdfjsLib, bytes] = await Promise.all([loadPdfJs(), readBytes(entry.id)]);
        if (closed) return;
        rawBytes = bytes;
        const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
        pdfDoc = await loadingTask.promise;
        if (closed) {
          pdfDoc.destroy();
          return;
        }

        scroll.innerHTML = '';
        scroll.appendChild(pagesWrap);

        observer = new IntersectionObserver(
          (entries) => {
            for (const item of entries) {
              if (item.isIntersecting) void renderSlot(item.target);
            }
          },
          { root: scroll, rootMargin: '300px 0px' },
        );

        let defaultRatio = 1.414;
        if (pdfDoc.numPages > 0) {
          const firstPage = await pdfDoc.getPage(1);
          if (closed) return;
          const firstVp = firstPage.getViewport({ scale: 1 });
          defaultRatio = firstVp.height / firstVp.width;
        }

        for (let i = 0; i < pdfDoc.numPages; i++) {
          const slot = document.createElement('div');
          slot.className = 'pdf-page-slot';
          slot.dataset.pageIndex = String(i);
          slot.dataset.ratio = String(defaultRatio);
          pagesWrap.appendChild(slot);
          pageSlots.push(slot);
          observer.observe(slot);
        }

        layoutSlots();
        indicator.hidden = false;
        updateVisibleIndicator();
        rerenderVisible();

        let lastScrollWidth = scroll.clientWidth;
        resizeObserver = new ResizeObserver(() => {
          if (closed || scroll.clientWidth === lastScrollWidth) return;
          lastScrollWidth = scroll.clientWidth;
          rerenderVisible();
        });
        resizeObserver.observe(scroll);
      } catch {
        if (!closed) {
          status.className = 'pdf-status error';
          status.textContent = 'Could not open this PDF.';
        }
      }
    },
  };
}
