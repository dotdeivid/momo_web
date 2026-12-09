/**
 * Workspace files matching `query`, best first, for the quick switcher.
 *
 * Case-insensitive. A file matches when its name or its path (`folder/name`) contains the
 * query, or contains its letters in order (`cnmt` finds `Cinematica.md`). Name matches
 * rank above path matches, a name that starts with the query above one that only
 * contains it, and letters in order come last. An empty query lists every file.
 */
export function searchFiles(entries, query, { limit = 50 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const scored = [];
  for (const e of entries || []) {
    const score = q.length === 0 ? 0 : scoreEntry(e, q);
    if (score !== null) scored.push([score, e]);
  }
  scored.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] - b[0];
    if (a[1].name.length !== b[1].name.length) return a[1].name.length - b[1].name.length;
    return a[1].name.toLowerCase().localeCompare(b[1].name.toLowerCase());
  });
  return scored.slice(0, limit).map(([, e]) => e);
}

function scoreEntry(entry, q) {
  const name = entry.name.toLowerCase();
  const path = entry.folder ? `${entry.folder.toLowerCase()}/${name}` : name;
  if (name.startsWith(q)) return 0;
  if (name.includes(q)) return 1;
  if (path.includes(q)) return 2;
  if (inOrder(name, q)) return 3;
  if (inOrder(path, q)) return 4;
  return null;
}

function inOrder(text, q) {
  let i = 0;
  for (let j = 0; j < text.length && i < q.length; j++) {
    if (text.charCodeAt(j) === q.charCodeAt(i)) i++;
  }
  return i === q.length;
}
