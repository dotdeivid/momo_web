# Momo Web

Standalone, modular, zero-build web edition of the **Momo** Markdown reader and editor.

Designed as a strictly local-first browser application:

- **Browser-local persistence:** stores appearance, the last open workspace or file (via `FileSystemHandle` references in `IndexedDB`, or inline `Uint8Array` snapshots with a `localStorage` fallback on Android and browsers without the File System Access API), open document tabs, up to 5 **Recents**, active sidebar folder, view mode (`preview`/`edit`), reading positions, and per-document unsaved drafts — without uploading anything to any server. Reloading restores the session automatically (or via **Recents** if the browser prompts to re-grant permission).
- **Instant reloads & offline-ready Service Worker:** caches the app shell (`sw.js`) and pinned CDN libraries/fonts (`markdown-it`, `KaTeX`, `highlight.js`, `DOMPurify`, `Mermaid`, `PDF.js`, Google Fonts) so reloads are near-instant and Momo Web continues working offline after the first load (using Network-First on `localhost`/LAN for live development and Stale-While-Revalidate in production).
- **Fully decoupled from the Android app:** lives entirely inside `momo_web/` with its own repository. Removing it does not affect the Flutter project, and vice versa.

---

## Features

- **Document tabs:** open multiple notes or Untitled drafts side-by-side in the top bar (`+` to open a new tab, `×` or middle-click to close), each keeping its own text, `Undo`/`Redo` stack, `preview`/`edit` mode, scroll position, link history, and per-tab unsaved draft across reloads.
- **VS Code-style preview:** `markdown-it` (CommonMark + GFM), `KaTeX` (`$...$`, `$$...$$`, `\begin{equation}`…), `highlight.js` (including Dart) and on-demand `Mermaid` diagrams with LRU caching, GitHub alerts and Obsidian callouts (`> [!NOTE]`, `> [!warning] Custom title`, `info`, `tldr`, `todo`, `success`, `question`, `danger`, `bug`, etc.), footnotes, interactive task checkboxes, image lightbox for local and remote images, **laser pointer** in reading mode (mouse or stylus, smooth fading red strokes), and code copy buttons.
- **Raw Markdown editor:** formatting toolbar (H1–H6, bold, italic, inline code, fenced code block with 3 most recent languages, link, image, task), automatic list continuation on `Enter`, `Undo`/`Redo` history, subtle syntax highlighting, direct in-place saving when granted File System Access API permissions (or `Save as` download), and keyboard shortcuts (`Ctrl/Cmd + O, S, B, I, K, F, P, Z, Y, 0..6`).
- **Local workspace:** sidebar folder tree (shown only when a workspace is open) with automatic refresh on tab focus and manual refresh button, **Quick Switcher** (`Open ▸ Find file…` or `Ctrl/Cmd + O`) to jump to workspace files by name or ordered fuzzy characters, `Add to workspace` to copy external files or folders into the current directory, `Recent` modal and welcome-screen **Recents**, instant name filter and content search (`>= 3` characters), file rename/delete (with write permission), relative `.md` link navigation with `Back` history, **Backlinks (`Linked from`)** below the preview listing workspace notes that link to the open note, relative local images, and Drag & Drop for folders or files.
- **Momo appearance:** 4 color palettes (`Paper`, `Graphite`, `Beige`, `Dark`), 3 page styles (`Quiet Page`, `Reading Desk`, `Typewriter`), 5 fonts (`System`, `Nunito`, `Noto Serif`, `Lato`, `Oxanium`), reading text scale (`80%`–`160%` in `Theme`, independent of native browser zoom), and `Print/PDF` with sheet margins.
- **Optional decoupled viewers (PDF & Images):** opens workspace `.pdf` and `.png`/`.jpg`/`.gif`/`.webp`/`.bmp`/`.svg`/`.avif` files inline inside the current tab (keeping the tab strip and sidebar accessible) with zoom, download, page-indicator pill, and Momo palette adaptation (`Original colors` / `Momo colors` for PDFs).

---

## Modular Structure

```text
momo_web/
├── index.html                  # HTML shell + deferred CDN scripts
├── sw.js                       # Service Worker (app shell + CDN cache for instant/offline loads)
├── README.md                   # Project overview & guide
├── styles/
│   ├── tokens.css              # CSS variables for palettes, typography, and page styles
│   ├── chrome.css              # Shell, sidebar, bars, dialogs, welcome screen, offline gate
│   ├── editor.css              # Synchronized raw editor (backdrop + textarea)
│   └── preview.css             # Rendered document styles + backlinks + @media print
├── src/
│   ├── main.js                 # Entry point & optional viewer registration
│   ├── config/
│   │   ├── themes.js           # Palettes, fonts, page styles, and code languages
│   │   ├── cdn.js              # Pinned CDN URLs & lazy script loader
│   │   └── texmath_*.js        # Deferred CommonJS shim for markdown-it-texmath
│   ├── core/
│   │   ├── handle_store.js     # IndexedDB handle/snapshot & recents store (+ localStorage fallback)
│   │   ├── storage.js          # Appearance, session, reading positions, and drafts in localStorage
│   │   ├── markdown_format.js  # Pure Markdown formatting operations
│   │   ├── editor_highlight.js # Subtle syntax highlighting + search hit markers
│   │   ├── document_session.js # Document state & Undo/Redo history
│   │   ├── document_tabs.js    # Open tabs collection & inline viewer state
│   │   ├── file_search.js      # Quick Switcher file ranking & fuzzy matcher
│   │   ├── backlinks.js        # Relative Markdown link extraction & backlink matching
│   │   └── workspace.js        # Browser-local file/folder manager (FS Access + fallback)
│   ├── preview/
│   │   ├── preview_engine.js   # markdown-it + KaTeX + Mermaid + DOMPurify + backlinks view
│   │   └── laser_pointer.js    # SVG laser pointer in reading mode (mouse + stylus)
│   ├── features/
│   │   ├── document_viewer.js  # Decoupled contract for non-Markdown viewers
│   │   ├── image_viewer/       # Optional image viewer module (removable without touching core)
│   │   └── pdf_viewer/         # Optional PDF viewer module (removable without touching core)
│   └── ui/
│       ├── app.js              # Main application coordinator
│       ├── sidebar.js          # Workspace folder tree & content search
│       ├── top_bar.js          # Top bar & overflow menu
│       ├── format_toolbar.js   # Formatting toolbar
│       ├── find_bar.js         # In-document search bar
│       ├── editor_view.js      # Raw editor view
│       ├── dialogs.js          # Modals (Theme, About, Recent, Find file, Unsaved, Rename, Delete, Clear)
│       ├── toast.js            # Floating toast notifications
│       └── icons.js            # Inline SVG icon registry
└── tests/                      # Native unit tests using node --test
```

---

## Local Development

Because ES modules and Service Workers require an `http://` or `https://` origin (not `file://`), serve the directory with any static HTTP server:

```sh
cd momo_web
python3 -m http.server 8080
```

Then open `http://localhost:8080` in Chrome, Edge, Firefox, or Safari. On `localhost` / LAN IPs the Service Worker uses a Network-First strategy so code edits show up immediately on reload while still falling back to cache offline.

## Running Tests

No `npm install` or `node_modules` required — tests use Node's built-in `node:test` runner:

```sh
cd momo_web
node --test tests/*.test.js
```

## Deployment (Self-Hosted & GitHub Pages)

- **GitHub Pages (automated):** includes [.github/workflows/pages.yml](.github/workflows/pages.yml) and `.nojekyll`. Every push to `main` runs the test suite and deploys to:
  `https://dotdeivid.github.io/momo_web/`
- **Self-hosting:** upload the contents of `momo_web/` (`index.html`, `sw.js`, `styles/`, `src/`) to Cloudflare Pages, Netlify, Vercel, or Nginx/Apache.

## Removing Optional Modules

- **Remove only the PDF viewer:** delete `src/features/pdf_viewer/` and remove the `createPdfViewer` import and registration in `src/main.js`.
- **Remove only the Image viewer:** delete `src/features/image_viewer/` and remove the `createImageViewer` import and registration in `src/main.js`.
