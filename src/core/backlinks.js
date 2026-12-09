/**
 * Backlinks ("Linked from"): finds workspace Markdown notes whose relative links
 * resolve to a given target document.
 */

const LINK_TARGET_RE = /\]\(\s*(?:<([^>]+)>|([^)\s]+))/g;
const ABSOLUTE_SCHEME_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function safeDecode(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Extracts relative Markdown link paths (stripped of `#anchor` and `?query`) from `text`.
 * Excludes external URLs and in-page `#anchor` links.
 */
export function extractRelativeLinkPaths(text) {
  const out = [];
  const src = String(text || '');
  LINK_TARGET_RE.lastIndex = 0;
  let m;
  while ((m = LINK_TARGET_RE.exec(src)) !== null) {
    const raw = (m[1] ?? m[2] ?? '').trim();
    if (!raw || raw.startsWith('#') || ABSOLUTE_SCHEME_RE.test(raw)) continue;
    const clean = raw.split('#')[0].split('?')[0].trim();
    if (!clean) continue;
    out.push({ raw: clean, decoded: safeDecode(clean) });
  }
  return out;
}

/**
 * Returns whether `text` (inside note `fromId`) contains at least one relative Markdown
 * link whose resolved target equals `targetId`.
 */
export function linksToTarget({ text, fromId, targetId, targetName, resolveMarkdownLink }) {
  const lowerTargetName = String(targetName || '').toLowerCase();
  for (const link of extractRelativeLinkPaths(text)) {
    const baseName = link.decoded.split('/').pop().toLowerCase();
    if (baseName !== lowerTargetName) continue;
    if (resolveMarkdownLink(fromId, link.raw) === targetId) return true;
  }
  return false;
}
