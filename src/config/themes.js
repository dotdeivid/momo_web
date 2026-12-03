/**
 * Palettes, fonts, page styles and code block languages for Momo Web.
 * Mirrors lib/theme/momo_theme.dart and lib/ui/chrome.dart.
 */

export const MONO_FONT_CSS = "'Noto Sans Mono', monospace";

export const MOMO_THEMES = [
  {
    id: 'paper',
    label: 'Paper',
    isDark: false,
    background: '#F3F2EE',
    bar: '#ECEBE7',
    surface: '#ECEBE6',
    text: '#1F0A09',
    muted: '#6C6763',
    disabled: '#B9B4B0',
    divider: '#D6D1CE',
    primary: '#1F0A09',
    onPrimary: '#FFFFFF',
    quoteBar: '#DDD9D6',
    rule: '#B4B0AD',
    codeBackground: '#E6E4DE',
    link: '#5B3A2E',
    mark: '#F2D98B',
    markActive: '#E8A33D',
    selection: '#D9CFC4',
    error: '#9C4A3E',
  },
  {
    id: 'graphite',
    label: 'Graphite',
    isDark: true,
    background: '#3C3934',
    bar: '#35322D',
    surface: '#34312C',
    text: '#E8E1D6',
    muted: '#ABA59C',
    disabled: '#6E6860',
    divider: '#55514A',
    primary: '#E5DBCF',
    onPrimary: '#2A2723',
    quoteBar: '#5E5951',
    rule: '#6E6860',
    codeBackground: '#34312C',
    link: '#E5C9A8',
    mark: '#7A6630',
    markActive: '#B8862E',
    selection: '#5E5951',
    error: '#E0907F',
  },
  {
    id: 'beige',
    label: 'Beige',
    isDark: false,
    background: '#E5D9CB',
    bar: '#DED2C4',
    surface: '#E0D5C6',
    text: '#4A3B30',
    muted: '#62574E',
    disabled: '#B5A797',
    divider: '#C9BBAB',
    primary: '#614E40',
    onPrimary: '#F3EADF',
    quoteBar: '#CDBFAF',
    rule: '#AE9F8E',
    codeBackground: '#DCCFBF',
    link: '#6E4A33',
    mark: '#EAC97A',
    markActive: '#D9963A',
    selection: '#CDBBA6',
    error: '#8E4434',
  },
  {
    id: 'dark',
    label: 'Dark',
    isDark: true,
    background: '#000000',
    bar: '#0A0A0A',
    surface: '#0B0B0D',
    text: '#E9E8E3',
    muted: '#8A8A86',
    disabled: '#4A4A48',
    divider: '#2A2A28',
    primary: '#E9E8E3',
    onPrimary: '#000000',
    quoteBar: '#3A3A38',
    rule: '#4A4A48',
    codeBackground: '#151515',
    link: '#D8CFC2',
    mark: '#6B5A24',
    markActive: '#B8862E',
    selection: '#3A3A38',
    error: '#D98A7E',
  },
];

const LEGACY_THEME_IDS = {
  writer: 'paper',
  dusk: 'graphite',
  antique: 'beige',
  black: 'dark',
};

export const MOMO_FONTS = [
  {
    id: 'system',
    label: 'System',
    ui: MONO_FONT_CSS,
    preview: "'Noto Serif', serif",
  },
  {
    id: 'nunito',
    label: 'Nunito',
    ui: "'Nunito', sans-serif",
    preview: "'Nunito', sans-serif",
  },
  {
    id: 'noto_serif',
    label: 'Noto Serif',
    ui: "'Noto Serif', serif",
    preview: "'Noto Serif', serif",
  },
  {
    id: 'lato',
    label: 'Lato',
    ui: "'Lato', sans-serif",
    preview: "'Lato', sans-serif",
  },
  {
    id: 'oxanium',
    label: 'Oxanium',
    ui: "'Oxanium', sans-serif",
    preview: "'Oxanium', sans-serif",
  },
];

export const MOMO_STYLES = [
  {
    id: 'quiet',
    label: 'Quiet Page',
    bodySize: 17,
    lineHeight: 1.75,
    monoReading: false,
    h1Rule: '1px',
    h2Rule: '0',
    h2Padding: '0',
    quoteStyle: 'normal',
    codeRadius: '0.6em',
    contentMax: 'none',
    cardRadius: 16,
    buttonRadius: 10,
    barRule: false,
    barMatchesPage: false,
    inkLabels: false,
  },
  {
    id: 'desk',
    label: 'Reading Desk',
    bodySize: 18,
    lineHeight: 1.7,
    monoReading: false,
    h1Rule: '1px',
    h2Rule: '1px',
    h2Padding: '0.3em',
    quoteStyle: 'italic',
    codeRadius: '0.4em',
    contentMax: '40em',
    cardRadius: 12,
    buttonRadius: 8,
    barRule: true,
    barMatchesPage: false,
    inkLabels: false,
  },
  {
    id: 'typewriter',
    label: 'Typewriter',
    bodySize: 16,
    lineHeight: 1.65,
    monoReading: true,
    h1Rule: '0',
    h2Rule: '0',
    h2Padding: '0',
    quoteStyle: 'normal',
    codeRadius: '0',
    contentMax: '72ch',
    cardRadius: 4,
    buttonRadius: 4,
    barRule: true,
    barMatchesPage: true,
    inkLabels: true,
  },
];

export const CODE_LANGUAGES = [
  ['Plain text', ''],
  ['Python', 'python'],
  ['JavaScript', 'javascript'],
  ['TypeScript', 'typescript'],
  ['Dart', 'dart'],
  ['Java', 'java'],
  ['Kotlin', 'kotlin'],
  ['C', 'c'],
  ['C++', 'cpp'],
  ['C#', 'csharp'],
  ['Go', 'go'],
  ['Rust', 'rust'],
  ['SQL', 'sql'],
  ['Bash', 'bash'],
  ['JSON', 'json'],
  ['YAML', 'yaml'],
  ['HTML', 'html'],
  ['CSS', 'css'],
  ['Markdown', 'markdown'],
];

export const MIN_TEXT_SCALE = 0.8;
export const MAX_TEXT_SCALE = 1.6;
export const TEXT_SCALE_STEP = 0.1;

export function clampTextScale(scale) {
  const num = Number(scale);
  const safe = Number.isFinite(num) ? num : 1.0;
  const clamped = Math.min(MAX_TEXT_SCALE, Math.max(MIN_TEXT_SCALE, safe));
  return Math.round(clamped * 100) / 100;
}

export function themeById(id) {
  const resolved = LEGACY_THEME_IDS[id] || id;
  return MOMO_THEMES.find((t) => t.id === resolved) || MOMO_THEMES[0];
}

export function fontById(id) {
  return MOMO_FONTS.find((f) => f.id === id) || MOMO_FONTS[0];
}

export function styleById(id) {
  return MOMO_STYLES.find((s) => s.id === id) || MOMO_STYLES[0];
}

/**
 * Typewriter uses monospace for reading only when the selected font is System.
 * A chosen font always wins over the style's reading face.
 */
export function readingFamily(style, font) {
  return style.monoReading && font.id === 'system' ? MONO_FONT_CSS : font.preview;
}

/**
 * Returns all CSS custom properties needed to paint the shell and preview.
 */
export function appearanceCssVars(theme, font, style, textScale = 1.0) {
  const reading = readingFamily(style, font);
  return {
    '--bg': theme.background,
    '--bar': theme.bar,
    '--surface': theme.surface,
    '--text': theme.text,
    '--muted': theme.muted,
    '--disabled': theme.disabled,
    '--divider': theme.divider,
    '--primary': theme.primary,
    '--on-primary': theme.onPrimary,
    '--quote-bar': theme.quoteBar,
    '--rule': theme.rule,
    '--code-bg': theme.codeBackground,
    '--link': theme.link,
    '--mark': theme.mark,
    '--mark-active': theme.markActive,
    '--selection': theme.selection,
    '--error': theme.error,
    '--font-ui': font.ui,
    '--font-body': reading,
    '--font-heading': reading,
    '--font-mono': MONO_FONT_CSS,
    '--body-size': `${style.bodySize}px`,
    '--line-height': String(style.lineHeight),
    '--text-scale': String(clampTextScale(textScale)),
    '--h1-rule': style.h1Rule,
    '--h2-rule': style.h2Rule,
    '--h2-pad': style.h2Padding,
    '--quote-style': style.quoteStyle,
    '--code-radius': style.codeRadius,
    '--content-max': style.contentMax,
    '--card-radius': `${style.cardRadius}px`,
    '--button-radius': `${style.buttonRadius}px`,
    '--bar-bg': style.barMatchesPage ? theme.background : theme.bar,
    '--bar-border': style.barRule ? `1px solid ${theme.divider}` : 'none',
    '--label-color': style.inkLabels ? theme.text : theme.muted,
  };
}
