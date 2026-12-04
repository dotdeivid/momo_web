import test from 'node:test';
import assert from 'node:assert/strict';

import { smoothPath } from '../src/preview/laser_pointer.js';

test('smoothPath handles empty, single point, and smooth multi-point curves', () => {
  assert.equal(smoothPath([]), '');
  assert.equal(smoothPath([[10, 20]]), 'M10.0 20.0l0 0');

  const d = smoothPath([
    [0, 0],
    [10, 5],
    [20, 0],
    [30, 10],
  ]);
  assert.ok(d.startsWith('M0.0 0.0C'));
  assert.equal((d.match(/C/g) || []).length, 3);
  assert.ok(!d.includes('NaN'));
});

test('smoothPath handles duplicate consecutive points without NaN', () => {
  const d = smoothPath([
    [5, 5],
    [5, 5],
    [15, 10],
  ]);
  assert.ok(d.startsWith('M5.0 5.0C'));
  assert.ok(!d.includes('NaN'));
});
