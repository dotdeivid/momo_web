import test from 'node:test';
import assert from 'node:assert/strict';

import { findViewerForExtension } from '../src/features/document_viewer.js';
import { createImageViewer, IMAGE_VIEWER_EXTENSIONS } from '../src/features/image_viewer/image_viewer.js';

test('image viewer registers expected extensions and matches DocumentViewer contract', () => {
  const viewer = createImageViewer();
  assert.equal(viewer.id, 'image');
  assert.equal(typeof viewer.open, 'function');
  assert.equal(viewer.extensions, IMAGE_VIEWER_EXTENSIONS);

  for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif']) {
    assert.equal(findViewerForExtension([viewer], ext), viewer);
    assert.equal(findViewerForExtension([viewer], ext.toUpperCase()), viewer);
  }
  assert.equal(findViewerForExtension([viewer], 'md'), null);
});
