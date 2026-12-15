/**
 * Momo Web Service Worker: instant reloads and offline capability.
 *
 * Strategy:
 * - Versioned CDN libraries & font binaries (cdn.jsdelivr.net, fonts.gstatic.com): Cache-First.
 * - Google Fonts stylesheet (fonts.googleapis.com): Stale-While-Revalidate.
 * - App shell (same-origin HTML/CSS/JS):
 *   - Local development (localhost / LAN IP): Network-First with cache fallback so code edits
 *     appear immediately on reload while still working offline.
 *   - Production (GitHub Pages / custom domain): Stale-While-Revalidate for instant startup.
 */

const SHELL_CACHE = 'momo-shell-v1';
const CDN_CACHE = 'momo-cdn-v1';

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles/tokens.css',
  './styles/chrome.css',
  './styles/editor.css',
  './styles/preview.css',
  './src/main.js',
  './src/config/themes.js',
  './src/config/cdn.js',
  './src/config/texmath_pre.js',
  './src/config/texmath_post.js',
  './src/core/handle_store.js',
  './src/core/storage.js',
  './src/core/markdown_format.js',
  './src/core/editor_highlight.js',
  './src/core/document_session.js',
  './src/core/document_tabs.js',
  './src/core/file_search.js',
  './src/core/backlinks.js',
  './src/core/workspace.js',
  './src/preview/preview_engine.js',
  './src/preview/laser_pointer.js',
  './src/features/document_viewer.js',
  './src/features/image_viewer/image_viewer.js',
  './src/features/image_viewer/image_viewer.css',
  './src/features/pdf_viewer/pdf_viewer.js',
  './src/features/pdf_viewer/pdf_viewer.css',
  './src/ui/app.js',
  './src/ui/sidebar.js',
  './src/ui/top_bar.js',
  './src/ui/format_toolbar.js',
  './src/ui/find_bar.js',
  './src/ui/editor_view.js',
  './src/ui/dialogs.js',
  './src/ui/toast.js',
  './src/ui/icons.js',
];

const CORE_CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css',
  'https://cdn.jsdelivr.net/npm/markdown-it@14.1.0/dist/markdown-it.min.js',
  'https://cdn.jsdelivr.net/npm/markdown-it-task-lists@2.1.1/dist/markdown-it-task-lists.min.js',
  'https://cdn.jsdelivr.net/npm/markdown-it-footnote@4.0.0/dist/markdown-it-footnote.min.js',
  'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js',
  'https://cdn.jsdelivr.net/npm/markdown-it-texmath@1.0.0/texmath.js',
  'https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.10.0/highlight.min.js',
  'https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.10.0/languages/dart.min.js',
  'https://cdn.jsdelivr.net/npm/dompurify@3.1.7/dist/purify.min.js',
];

function isLocalDevHost(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.local') ||
    /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(hostname)
  );
}

function isCacheableResponse(res) {
  return Boolean(res && (res.status === 200 || res.type === 'opaque'));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const [shellCache, cdnCache] = await Promise.all([
        caches.open(SHELL_CACHE),
        caches.open(CDN_CACHE),
      ]);
      const scope = self.registration.scope;
      await Promise.allSettled(
        SHELL_ASSETS.map((rel) => shellCache.add(new URL(rel, scope).href)),
      );
      await Promise.allSettled(CORE_CDN_ASSETS.map((url) => cdnCache.add(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== CDN_CACHE)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (isCacheableResponse(fresh)) {
    void cache.put(request, fresh.clone());
  }
  return fresh;
}

async function staleWhileRevalidate(request, cacheName, event) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
  const networkPromise = fetch(request)
    .then((fresh) => {
      if (isCacheableResponse(fresh)) {
        void cache.put(request, fresh.clone());
      }
      return fresh;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }
  const fresh = await networkPromise;
  if (fresh) return fresh;
  if (request.mode === 'navigate') {
    const indexFallback = await cache.match(new URL('./index.html', self.registration.scope).href);
    if (indexFallback) return indexFallback;
  }
  throw new Error('Offline and not in cache');
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const fresh = await fetch(request, { cache: 'no-cache' });
    if (isCacheableResponse(fresh)) {
      void cache.put(request, fresh.clone());
    }
    return fresh;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const indexFallback = await cache.match(
        new URL('./index.html', self.registration.scope).href,
      );
      if (indexFallback) return indexFallback;
    }
    throw new Error('Offline and not in cache');
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Immutable pinned CDN libraries, Mermaid, PDF.js + worker, KaTeX & Google Font binaries
  if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(request, CDN_CACHE));
    return;
  }

  // Google Fonts CSS
  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(staleWhileRevalidate(request, CDN_CACHE, event));
    return;
  }

  // Same-origin app shell
  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith('/sw.js')) return;
    if (isLocalDevHost(url.hostname)) {
      event.respondWith(networkFirst(request, SHELL_CACHE));
    } else {
      event.respondWith(staleWhileRevalidate(request, SHELL_CACHE, event));
    }
  }
});
