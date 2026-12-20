/**
 * Pluggable DocumentViewer contract for non-Markdown workspace files.
 * Core (sidebar + app shell) only knows this interface and never imports
 * concrete viewer modules directly.
 *
 * Viewer shape:
 * {
 *   id: string,
 *   extensions: Set<string>, // lowercase without dot, e.g. new Set(['pdf'])
 *   open({ container?, entry, readBytes, getAppearance, isOriginal, setOriginal, onToast, registerClose?, registerRefresh?, onClose }): Promise<void>
 * }
 */

export function findViewerForExtension(viewers, ext) {
  const lower = String(ext || '').toLowerCase();
  return viewers.find((v) => v.extensions && v.extensions.has(lower)) || null;
}
