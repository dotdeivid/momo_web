/**
 * Momo Web entry point.
 * Completely independent from the Flutter Android app.
 */

import { createOnlineGuard } from './core/online_guard.js';
import { createApp } from './ui/app.js';

// Optional decoupled viewer module. To remove PDF support:
// delete `src/features/pdf_viewer/` and remove these two lines.
import { createPdfViewer } from './features/pdf_viewer/pdf_viewer.js';

const viewers = [createPdfViewer()];

const guard = createOnlineGuard();
const mountEl = document.getElementById('app');

createApp({ mountEl, viewers });
void guard.start();
