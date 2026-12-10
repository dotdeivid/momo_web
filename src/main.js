/**
 * Momo Web entry point.
 * Completely independent from the Flutter Android app.
 */

import { createApp } from './ui/app.js';

// Optional decoupled viewer modules. To remove one:
// delete its folder under `src/features/` and remove its registration below.
import { createImageViewer } from './features/image_viewer/image_viewer.js';
import { createPdfViewer } from './features/pdf_viewer/pdf_viewer.js';

const viewers = [createImageViewer(), createPdfViewer()];
const mountEl = document.getElementById('app');

createApp({ mountEl, viewers });

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore in private contexts where Service Workers are disabled.
    });
  });
}
