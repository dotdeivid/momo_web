/**
 * Browser-local persistence for UI appearance, reading positions, session state,
 * PDF color preferences and unsaved drafts.
 * Stored strictly in the user's browser (localStorage); never uploaded to any server.
 */

import { clampTextScale } from '../config/themes.js';

const KEYS = {
  theme: 'momo_web_theme',
  font: 'momo_web_font',
  style: 'momo_web_style',
  textScale: 'momo_web_text_scale',
  recentLanguages: 'momo_web_recent_languages',
  positions: 'momo_web_positions',
  pdfOriginal: 'momo_web_pdf_original',
  session: 'momo_web_session',
  tabs: 'momo_web_tabs',
  draft: 'momo_web_draft',
  draftPrefix: 'momo_web_draft:',
  draftKeys: 'momo_web_draft_keys',
};

const MAX_RECENT_LANGUAGES = 3;
const MAX_POSITIONS = 200;
const MAX_PDF_ORIGINAL = 100;
const MAX_DRAFTS = 50;
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore quota or private mode restrictions.
  }
}

function safeRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

function safeJsonGet(key, fallback) {
  const raw = safeGet(key);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function createSettingsStore() {
  const initialPositions = safeJsonGet(KEYS.positions, {});
  const positions = new Map(
    Object.entries(initialPositions).filter(
      ([k, v]) => typeof k === 'string' && Number.isFinite(v),
    ),
  );

  const initialPdfOriginal = safeJsonGet(KEYS.pdfOriginal, []);
  const pdfOriginal = new Set(
    Array.isArray(initialPdfOriginal)
      ? initialPdfOriginal.filter((x) => typeof x === 'string')
      : [],
  );

  function loadAppearance() {
    const rawScale = Number.parseFloat(safeGet(KEYS.textScale));
    return {
      themeId: safeGet(KEYS.theme) || 'paper',
      fontId: safeGet(KEYS.font) || 'system',
      styleId: safeGet(KEYS.style) || 'quiet',
      textScale: Number.isFinite(rawScale) ? clampTextScale(rawScale) : 1.0,
    };
  }

  function saveAppearance({ themeId, fontId, styleId, textScale }) {
    safeSet(KEYS.theme, themeId);
    safeSet(KEYS.font, fontId);
    safeSet(KEYS.style, styleId);
    if (textScale !== undefined) {
      safeSet(KEYS.textScale, String(clampTextScale(textScale)));
    }
  }

  function getRecentLanguages() {
    const parsed = safeJsonGet(KEYS.recentLanguages, []);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  }

  function addRecentLanguage(language) {
    if (!language) return;
    const next = [language, ...getRecentLanguages().filter((l) => l !== language)].slice(
      0,
      MAX_RECENT_LANGUAGES,
    );
    safeSet(KEYS.recentLanguages, JSON.stringify(next));
  }

  function getPosition(id) {
    return id ? positions.get(id) ?? 0 : 0;
  }

  function setPosition(id, line) {
    if (!id) return;
    positions.delete(id);
    positions.set(id, Math.max(0, Math.floor(line)));
    while (positions.size > MAX_POSITIONS) {
      const oldest = positions.keys().next().value;
      positions.delete(oldest);
    }
    safeSet(KEYS.positions, JSON.stringify(Object.fromEntries(positions)));
  }

  function isPdfOriginal(id) {
    return Boolean(id && pdfOriginal.has(id));
  }

  function setPdfOriginal(id, value) {
    if (!id) return;
    if (value) {
      pdfOriginal.delete(id);
      pdfOriginal.add(id);
      while (pdfOriginal.size > MAX_PDF_ORIGINAL) {
        const oldest = pdfOriginal.values().next().value;
        pdfOriginal.delete(oldest);
      }
    } else {
      pdfOriginal.delete(id);
    }
    safeSet(KEYS.pdfOriginal, JSON.stringify(Array.from(pdfOriginal)));
  }

  function loadSession() {
    const raw = safeJsonGet(KEYS.session, null);
    if (!raw || typeof raw !== 'object') {
      return {
        lastFileId: null,
        lastMode: 'preview',
        currentFolder: '',
        sidebarOpen: null,
      };
    }
    return {
      lastFileId: typeof raw.lastFileId === 'string' ? raw.lastFileId : null,
      lastMode: raw.lastMode === 'edit' ? 'edit' : 'preview',
      currentFolder: typeof raw.currentFolder === 'string' ? raw.currentFolder : '',
      sidebarOpen: typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : null,
    };
  }

  function saveSession(patch) {
    const next = { ...loadSession(), ...patch };
    safeSet(KEYS.session, JSON.stringify(next));
  }

  function clearWorkspaceSession() {
    saveSession({
      lastFileId: null,
      currentFolder: '',
    });
  }

  function loadDraftKeys() {
    const raw = safeJsonGet(KEYS.draftKeys, []);
    return Array.isArray(raw) ? raw.filter((k) => typeof k === 'string' && k.length > 0) : [];
  }

  function saveDraftKeys(keys) {
    if (!keys.length) safeRemove(KEYS.draftKeys);
    else safeSet(KEYS.draftKeys, JSON.stringify(keys));
  }

  function decodeDraft(raw, fallbackKey) {
    if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') return null;
    return {
      key: typeof raw.key === 'string' ? raw.key : fallbackKey || 'untitled',
      name: typeof raw.name === 'string' ? raw.name : 'Untitled',
      text: raw.text,
      savedAt: Number.isFinite(raw.savedAt) ? raw.savedAt : 0,
    };
  }

  function getDraft(key) {
    if (typeof key === 'string' && key.length > 0) {
      const storageKey = KEYS.draftPrefix + key;
      const rawStr = safeGet(storageKey);
      if (rawStr !== null) {
        try {
          const decoded = decodeDraft(JSON.parse(rawStr), key);
          if (decoded) return decoded;
        } catch {
          // Corrupt entry is evicted.
        }
        safeRemove(storageKey);
      }
      const legacy = decodeDraft(safeJsonGet(KEYS.draft, null), 'untitled');
      return legacy && legacy.key === key ? legacy : null;
    }

    const keys = loadDraftKeys();
    for (const k of keys) {
      const found = getDraft(k);
      if (found) return found;
    }
    return decodeDraft(safeJsonGet(KEYS.draft, null), 'untitled');
  }

  function saveDraft({ key, name, text, savedAt = Date.now() }) {
    const resolvedKey = key || 'untitled';
    const payload = {
      key: resolvedKey,
      name: name || 'Untitled',
      text,
      savedAt,
    };
    safeSet(KEYS.draftPrefix + resolvedKey, JSON.stringify(payload));
    const nextKeys = [resolvedKey, ...loadDraftKeys().filter((k) => k !== resolvedKey)];
    while (nextKeys.length > MAX_DRAFTS) {
      const evicted = nextKeys.pop();
      safeRemove(KEYS.draftPrefix + evicted);
    }
    saveDraftKeys(nextKeys);
  }

  function clearDraft(key) {
    if (typeof key === 'string' && key.length > 0) {
      safeRemove(KEYS.draftPrefix + key);
      saveDraftKeys(loadDraftKeys().filter((k) => k !== key));
      const legacy = decodeDraft(safeJsonGet(KEYS.draft, null), 'untitled');
      if (legacy && legacy.key === key) safeRemove(KEYS.draft);
      return;
    }
    for (const k of loadDraftKeys()) {
      safeRemove(KEYS.draftPrefix + k);
    }
    saveDraftKeys([]);
    safeRemove(KEYS.draft);
  }

  function migrateDrafts(now = Date.now()) {
    const cutoff = now - DRAFT_MAX_AGE_MS;
    const legacy = decodeDraft(safeJsonGet(KEYS.draft, null), 'untitled');
    if (legacy) {
      if (legacy.savedAt === 0 || legacy.savedAt >= cutoff) {
        if (!safeGet(KEYS.draftPrefix + legacy.key)) {
          saveDraft({
            key: legacy.key,
            name: legacy.name,
            text: legacy.text,
            savedAt: legacy.savedAt || now,
          });
        }
      }
      safeRemove(KEYS.draft);
    }
    const validKeys = [];
    for (const k of loadDraftKeys()) {
      const d = getDraft(k);
      if (!d || (d.savedAt > 0 && d.savedAt < cutoff)) {
        safeRemove(KEYS.draftPrefix + k);
      } else {
        validKeys.push(k);
      }
    }
    saveDraftKeys(validKeys);
  }

  function loadTabs() {
    const raw = safeJsonGet(KEYS.tabs, null);
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tabs)) {
      return { tabs: [], activeIndex: 0 };
    }
    const tabs = [];
    for (const item of raw.tabs) {
      if (!item || typeof item !== 'object') continue;
      const viewer =
        item.viewer &&
        typeof item.viewer === 'object' &&
        typeof item.viewer.id === 'string' &&
        typeof item.viewer.name === 'string'
          ? {
              id: item.viewer.id,
              name: item.viewer.name,
              ext: typeof item.viewer.ext === 'string' ? item.viewer.ext : '',
            }
          : null;
      tabs.push({
        fileId: typeof item.fileId === 'string' ? item.fileId : null,
        draftKey: typeof item.draftKey === 'string' ? item.draftKey : 'untitled',
        mode: item.mode === 'edit' ? 'edit' : 'preview',
        hasDoc: Boolean(item.hasDoc),
        viewer,
      });
    }
    const rawActive = Number.isInteger(raw.activeIndex) ? raw.activeIndex : 0;
    const activeIndex = tabs.length ? Math.max(0, Math.min(rawActive, tabs.length - 1)) : 0;
    return { tabs, activeIndex };
  }

  function saveTabs(tabs, activeIndex = 0) {
    if (!Array.isArray(tabs) || !tabs.length) {
      safeRemove(KEYS.tabs);
      return;
    }
    safeSet(
      KEYS.tabs,
      JSON.stringify({
        tabs,
        activeIndex: Math.max(0, Math.min(activeIndex, tabs.length - 1)),
      }),
    );
  }

  migrateDrafts();

  function clearSessionState() {
    positions.clear();
    pdfOriginal.clear();
  }

  return {
    loadAppearance,
    saveAppearance,
    getRecentLanguages,
    addRecentLanguage,
    getPosition,
    setPosition,
    isPdfOriginal,
    setPdfOriginal,
    loadSession,
    saveSession,
    clearWorkspaceSession,
    getDraft,
    saveDraft,
    clearDraft,
    migrateDrafts,
    loadTabs,
    saveTabs,
    clearSessionState,
  };
}
