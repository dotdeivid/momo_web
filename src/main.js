/**
 * Momo Web entry point.
 * Completely independent from the Flutter Android app.
 */

import { createOnlineGuard } from './core/online_guard.js';
import { createApp } from './ui/app.js';

// Optional decoupled viewer modules. To remove one:
// delete its folder under `src/features/` and remove its registration below.
import { createImageViewer } from './features/image_viewer/image_viewer.js';
import { createPdfViewer } from './features/pdf_viewer/pdf_viewer.js';

const viewers = [createImageViewer(), createPdfViewer()];

const guard = createOnlineGuard();
const mountEl = document.getElementById('app');

createApp({ mountEl, viewers });
void guard.start();
