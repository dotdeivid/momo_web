import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_TEXT_SCALE,
  MIN_TEXT_SCALE,
  MOMO_FONTS,
  MOMO_STYLES,
  MOMO_THEMES,
  MONO_FONT_CSS,
  TEXT_SCALE_STEP,
  appearanceCssVars,
  clampTextScale,
  fontById,
  readingFamily,
  styleById,
  themeById,
} from '../src/config/themes.js';

test('themes, fonts and styles count and direct ID lookup', () => {
  assert.equal(MOMO_THEMES.length, 4);
  assert.equal(MOMO_FONTS.length, 5);
  assert.equal(MOMO_STYLES.length, 3);

  assert.equal(themeById('paper').id, 'paper');
  assert.equal(themeById('graphite').id, 'graphite');
  assert.equal(themeById('beige').id, 'beige');
  assert.equal(themeById('dark').id, 'dark');
  assert.equal(themeById('unknown').id, 'paper');
});

test('Typewriter uses monospace reading only when font is System', () => {
  const typewriter = styleById('typewriter');
  const system = fontById('system');
  const nunito = fontById('nunito');

  assert.equal(readingFamily(typewriter, system), MONO_FONT_CSS);
  assert.equal(readingFamily(typewriter, nunito), nunito.preview);
});

test('appearanceCssVars emits complete variable set for all combinations', () => {
  const requiredKeys = [
    '--bg',
    '--bar',
    '--surface',
    '--text',
    '--muted',
    '--disabled',
    '--divider',
    '--primary',
    '--on-primary',
    '--quote-bar',
    '--rule',
    '--code-bg',
    '--link',
    '--mark',
    '--mark-active',
    '--selection',
    '--error',
    '--font-ui',
    '--font-body',
    '--font-heading',
    '--font-mono',
    '--body-size',
    '--line-height',
    '--text-scale',
    '--h1-rule',
    '--h2-rule',
    '--h2-pad',
    '--quote-style',
    '--code-radius',
    '--content-max',
    '--card-radius',
    '--button-radius',
    '--bar-bg',
    '--bar-border',
    '--label-color',
  ];

  for (const theme of MOMO_THEMES) {
    for (const font of MOMO_FONTS) {
      for (const style of MOMO_STYLES) {
        const vars = appearanceCssVars(theme, font, style, 1.2);
        for (const k of requiredKeys) {
          assert.ok(Object.hasOwn(vars, k), `Missing ${k}`);
          assert.notEqual(vars[k], '');
        }
        assert.equal(vars['--text-scale'], '1.2');
      }
    }
  }
});

test('clampTextScale respects range, precision and fallback', () => {
  assert.equal(MIN_TEXT_SCALE, 0.8);
  assert.equal(MAX_TEXT_SCALE, 1.6);
  assert.equal(TEXT_SCALE_STEP, 0.1);
  assert.equal(clampTextScale(0.3), 0.8);
  assert.equal(clampTextScale(2.5), 1.6);
  assert.equal(clampTextScale(1.154), 1.15);
  assert.equal(clampTextScale(Number.NaN), 1.0);
});
