/**
 * Ephemeral session store + lightweight UI appearance preferences.
 * Never persists document contents, file lists or directory handles.
 */

import { clampTextScale } from '../config/themes.js';

const KEYS = {
  theme: 'momo_web_theme',
  font: 'momo_web_font',
  style: 'momo_web_style',
  textScale: 'momo_web_text_scale',
  recentLanguages: 'momo_web_recent_languages',
};

const MAX_RECENT_LANGUAGES = 3;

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

export function createSettingsStore() {
  // Reading positions & PDF color toggles live strictly in memory for this tab session.
  const positions = new Map();
  const pdfOriginal = new Set();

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
    const raw = safeGet(KEYS.recentLanguages);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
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
    if (id) positions.set(id, line);
  }

  function isPdfOriginal(id) {
    return Boolean(id && pdfOriginal.has(id));
  }

  function setPdfOriginal(id, value) {
    if (!id) return;
    if (value) pdfOriginal.add(id);
    else pdfOriginal.delete(id);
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
    clearSessionState,
  };
}
