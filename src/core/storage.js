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
  draft: 'momo_web_draft',
};

const MAX_RECENT_LANGUAGES = 3;
const MAX_POSITIONS = 200;
const MAX_PDF_ORIGINAL = 100;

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

  function getDraft() {
    const raw = safeJsonGet(KEYS.draft, null);
    if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') return null;
    return {
      key: typeof raw.key === 'string' ? raw.key : 'untitled',
      name: typeof raw.name === 'string' ? raw.name : 'Untitled',
      text: raw.text,
      savedAt: Number.isFinite(raw.savedAt) ? raw.savedAt : 0,
    };
  }

  function saveDraft({ key, name, text }) {
    safeSet(
      KEYS.draft,
      JSON.stringify({
        key: key || 'untitled',
        name: name || 'Untitled',
        text,
        savedAt: Date.now(),
      }),
    );
  }

  function clearDraft() {
    safeRemove(KEYS.draft);
  }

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
    clearSessionState,
  };
}
