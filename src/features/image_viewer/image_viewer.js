/**
 * Optional decoupled feature module: view workspace images inside Momo Web.
 *
 * To remove this module:
 * 1. Delete `momo_web/src/features/image_viewer/`.
 * 2. Remove the `createImageViewer` import & registration in `momo_web/src/main.js`.
 */

import { extensionOf } from '../../core/workspace.js';
import { iconSvg } from '../../ui/icons.js';

export const IMAGE_VIEWER_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'svg',
  'ico',
  'avif',
]);

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  avif: 'image/avif',
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const DOUBLE_TAP_ZOOM = 2.5;

let cssLoaded = false;

function ensureStylesheet() {
  if (cssLoaded) return;
  cssLoaded = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./image_viewer.css', import.meta.url).href;
  document.head.appendChild(link);
}

export function createImageViewer() {
  return {
    id: 'image',
    extensions: IMAGE_VIEWER_EXTENSIONS,

    async open({ container = null, entry, readBytes, onToast, registerClose, onClose }) {
      ensureStylesheet();

      let zoom = 1;
      let closed = false;
      let objectUrl = null;
      let rawBytes = null;
      let naturalWidth = 0;
      let naturalHeight = 0;

      const overlay = document.createElement('div');
      overlay.className = container ? 'image-overlay inline' : 'image-overlay';
      overlay.setAttribute('role', container ? 'region' : 'dialog');
      overlay.setAttribute('aria-label', entry.name);

      const bar = document.createElement('div');
      bar.className = 'image-topbar';

      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'bar-icon-btn ink';
      backBtn.title = 'Back';
      backBtn.setAttribute('aria-label', 'Back');
      backBtn.innerHTML = iconSvg('arrow_back', 22);

      const title = document.createElement('span');
      title.className = 'image-title';
      title.textContent = entry.name;

      const zoomOutBtn = document.createElement('button');
      zoomOutBtn.type = 'button';
      zoomOutBtn.className = 'bar-icon-btn';
      zoomOutBtn.title = 'Zoom out';
      zoomOutBtn.setAttribute('aria-label', 'Zoom out');
      zoomOutBtn.innerHTML = iconSvg('zoom_out', 20);

      const zoomLabel = document.createElement('span');
      zoomLabel.className = 'image-zoom-label';
      zoomLabel.textContent = '100%';

      const zoomInBtn = document.createElement('button');
      zoomInBtn.type = 'button';
      zoomInBtn.className = 'bar-icon-btn';
      zoomInBtn.title = 'Zoom in';
      zoomInBtn.setAttribute('aria-label', 'Zoom in');
      zoomInBtn.innerHTML = iconSvg('zoom_in', 20);

      const downloadBtn = document.createElement('button');
      downloadBtn.type = 'button';
      downloadBtn.className = 'bar-icon-btn';
      downloadBtn.title = 'Download';
      downloadBtn.setAttribute('aria-label', 'Download');
      downloadBtn.innerHTML = iconSvg('download', 20);

      bar.append(backBtn, title, zoomOutBtn, zoomLabel, zoomInBtn, downloadBtn);

      const stage = document.createElement('div');
      stage.className = 'image-stage';

      const status = document.createElement('div');
      status.className = 'image-status';
      status.textContent = 'Loading image…';
      stage.appendChild(status);

      overlay.append(bar, stage);
      (container || document.body).appendChild(overlay);

      let imgEl = null;

      function fitSize() {
        const availW = Math.max(120, stage.clientWidth - 32);
        const availH = Math.max(120, stage.clientHeight - 32);
        if (!naturalWidth || !naturalHeight) return { width: availW, height: availH };
        const ratio = Math.min(availW / naturalWidth, availH / naturalHeight, 1);
        return {
          width: naturalWidth * ratio,
          height: naturalHeight * ratio,
        };
      }

      function applyZoom(nextZoom, focusClient = null) {
        const prevZoom = zoom;
        zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 100) / 100));
        zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
        zoomOutBtn.disabled = zoom <= MIN_ZOOM;
        zoomInBtn.disabled = zoom >= MAX_ZOOM;
        stage.classList.toggle('zoomed', zoom > 1.01);

        if (!imgEl) return;
        const base = fitSize();
        if (zoom <= 1.01) {
          imgEl.style.width = '';
          imgEl.style.height = '';
          imgEl.style.maxWidth = '100%';
          imgEl.style.maxHeight = '100%';
          stage.scrollLeft = 0;
          stage.scrollTop = 0;
          return;
        }

        const nextW = Math.round(base.width * zoom);
        const nextH = Math.round(base.height * zoom);
        imgEl.style.maxWidth = 'none';
        imgEl.style.maxHeight = 'none';
        imgEl.style.width = `${nextW}px`;
        imgEl.style.height = `${nextH}px`;

        if (focusClient && prevZoom !== zoom) {
          const rect = stage.getBoundingClientRect();
          const relX = (stage.scrollLeft + (focusClient.x - rect.left)) / (base.width * prevZoom || 1);
          const relY = (stage.scrollTop + (focusClient.y - rect.top)) / (base.height * prevZoom || 1);
          stage.scrollLeft = Math.max(0, relX * nextW - (focusClient.x - rect.left));
          stage.scrollTop = Math.max(0, relY * nextH - (focusClient.y - rect.top));
        }
      }

      function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('resize', onResize);
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
          objectUrl = null;
        }
        overlay.remove();
        onClose?.();
      }
      registerClose?.(close);

      function onKeyDown(ev) {
        if (ev.key === 'Escape') {
          if (ev.defaultPrevented || document.querySelector('.momo-scrim, .momo-menu')) return;
          ev.preventDefault();
          close();
        }
      }

      function onResize() {
        if (!closed && imgEl) applyZoom(zoom);
      }

      backBtn.addEventListener('click', close);
      zoomOutBtn.addEventListener('click', () => applyZoom(zoom / 1.5));
      zoomInBtn.addEventListener('click', () => applyZoom(zoom * 1.5));
      downloadBtn.addEventListener('click', () => {
        if (!rawBytes) return;
        const ext = extensionOf(entry.name);
        const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
        const blob = new Blob([rawBytes], { type: mime });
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

      stage.addEventListener(
        'wheel',
        (ev) => {
          if (!ev.ctrlKey && !ev.metaKey) return;
          ev.preventDefault();
          const factor = Math.exp(-ev.deltaY * 0.004);
          applyZoom(zoom * factor, { x: ev.clientX, y: ev.clientY });
        },
        { passive: false },
      );

      document.addEventListener('keydown', onKeyDown);
      window.addEventListener('resize', onResize);
      applyZoom(1);

      try {
        const bytes = await readBytes(entry.id);
        if (closed) return;
        rawBytes = bytes;
        const ext = extensionOf(entry.name);
        const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
        const blob = new Blob([bytes], { type: mime });
        objectUrl = URL.createObjectURL(blob);

        const img = document.createElement('img');
        img.alt = entry.name;
        img.onload = () => {
          if (closed) return;
          naturalWidth = img.naturalWidth || 0;
          naturalHeight = img.naturalHeight || 0;
          stage.innerHTML = '';
          stage.appendChild(img);
          imgEl = img;
          applyZoom(1);
        };
        img.onerror = () => {
          if (closed) return;
          status.className = 'image-status error';
          status.textContent = 'Could not open this image.';
        };
        img.addEventListener('dblclick', (ev) => {
          const next = zoom > 1.01 ? 1 : DOUBLE_TAP_ZOOM;
          applyZoom(next, { x: ev.clientX, y: ev.clientY });
        });
        img.src = objectUrl;
      } catch {
        if (!closed) {
          status.className = 'image-status error';
          status.textContent = 'Could not open this image.';
        }
      }
    },
  };
}
