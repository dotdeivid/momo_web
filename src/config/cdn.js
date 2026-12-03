/**
 * Pinned online CDN dependencies and lazy script loaders.
 * Loaded exclusively over the network; never bundled offline.
 */

export const CDN = {
  onlineProbe: 'https://cdn.jsdelivr.net/npm/markdown-it@14.1.0/package.json',
  mermaid: 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js',
  pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs',
  pdfjsWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs',
};

export const OPEN_SOURCE_LICENSES = [
  { name: 'markdown-it', version: '14.1.0', license: 'MIT License' },
  { name: 'markdown-it-task-lists', version: '2.1.1', license: 'ISC License' },
  { name: 'markdown-it-footnote', version: '4.0.0', license: 'MIT License' },
  { name: 'markdown-it-texmath', version: '1.0.0', license: 'MIT License' },
  { name: 'KaTeX', version: '0.16.11', license: 'MIT License' },
  { name: 'highlight.js', version: '11.10.0', license: 'BSD-3-Clause License' },
  { name: 'DOMPurify', version: '3.1.7', license: 'Apache-2.0 / MPL-2.0' },
  { name: 'Mermaid', version: '11.4.1', license: 'MIT License' },
  { name: 'PDF.js (pdfjs-dist)', version: '4.10.38', license: 'Apache-2.0 License' },
  {
    name: 'Google Fonts (Noto Sans Mono, Noto Serif, Nunito, Lato, Oxanium)',
    version: 'CDN',
    license: 'SIL Open Font License 1.1',
  },
];

const scriptPromises = new Map();

export function loadScript(url) {
  if (scriptPromises.has(url)) return scriptPromises.get(url);
  const promise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      scriptPromises.delete(url);
      reject(new Error(`Failed to load ${url}`));
    };
    document.head.appendChild(s);
  });
  scriptPromises.set(url, promise);
  return promise;
}

export async function loadMermaid() {
  if (window.mermaid) return window.mermaid;
  await loadScript(CDN.mermaid);
  if (!window.mermaid) throw new Error('Mermaid did not attach to window');
  return window.mermaid;
}
