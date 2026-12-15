/**
 * Rendered Markdown preview engine (markdown-it + KaTeX + highlight.js + DOMPurify + Mermaid).
 * Direct modular port of assets/preview/preview.js for the browser shell.
 */

import { loadMermaid } from '../config/cdn.js';
import { iconSvg } from '../ui/icons.js';

const ALERT_TITLES = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

// Obsidian callout types, folded into the five GitHub styles.
const ALERT_ALIASES = {
  info: 'note',
  abstract: 'note',
  summary: 'note',
  tldr: 'note',
  todo: 'note',
  example: 'note',
  quote: 'note',
  cite: 'note',
  hint: 'tip',
  success: 'tip',
  check: 'tip',
  done: 'tip',
  question: 'important',
  help: 'important',
  faq: 'important',
  attention: 'warning',
  danger: 'caution',
  error: 'caution',
  failure: 'caution',
  fail: 'caution',
  missing: 'caution',
  bug: 'caution',
};

export function alertKind(marker) {
  const k = String(marker || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(ALERT_TITLES, k) ? k : ALERT_ALIASES[k] || null;
}

export function parseAlertHeader(content) {
  const mm = /^\[!([A-Za-z]+)\][-+]?[ \t]*([^\n]*)(?:\n|$)/.exec(String(content || ''));
  if (!mm) return null;
  const kind = alertKind(mm[1]);
  if (!kind) return null;
  const customTitle = mm[2].trim();
  return {
    kind,
    titleHtml: customTitle ? escapeHtml(customTitle) : ALERT_TITLES[kind],
    consumedLength: mm[0].length,
  };
}

const SVG_OPEN =
  '<svg class="alert-icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

const ALERT_ICONS = {
  note: `${SVG_OPEN}<circle cx="8" cy="8" r="6.5"/><path d="M8 7.2V11M8 4.8v.01"/></svg>`,
  tip: `${SVG_OPEN}<path d="M8 1.5a4.5 4.5 0 0 0-2.5 8.2V11h5V9.7A4.5 4.5 0 0 0 8 1.5zM6.5 13.5h3M7 15h2"/></svg>`,
  important: `${SVG_OPEN}<path d="M2 2.5h12v8H9.5L6 13.5v-3H2zM8 4.8v2.4M8 8.8v.01"/></svg>`,
  warning: `${SVG_OPEN}<path d="M8 1.8 14.8 13.6H1.2zM8 6.3v3.5M8 11.8v.01"/></svg>`,
  caution: `${SVG_OPEN}<path d="M5.2 1.5h5.6l3.7 3.7v5.6l-3.7 3.7H5.2l-3.7-3.7V5.2zM8 4.8v3.8M8 10.8v.01"/></svg>`,
};

const ABSOLUTE_SRC = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const SCROLL_THRESHOLD = 24;

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugify(text) {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function inlineText(token) {
  if (!token || !token.children) return token ? token.content : '';
  let out = '';
  for (const c of token.children) {
    if (c.type === 'text' || c.type === 'code_inline') out += c.content;
    else if (c.type === 'softbreak' || c.type === 'hardbreak') out += ' ';
    else if (c.type === 'image') out += c.content;
  }
  return out;
}

function stripFrontMatter(src) {
  const re = /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;
  const m = re.exec(src);
  if (!m) return src;
  const lines = m[0].split('\n').length - 1;
  return '\n'.repeat(Math.max(0, lines)) + src.slice(m[0].length);
}

function findAncestor(node, tag) {
  while (node && node.nodeType === 1) {
    if (node.nodeName.toLowerCase() === tag) return node;
    node = node.parentNode;
  }
  return null;
}

function makeLru(limit) {
  const map = new Map();
  return {
    get(key) {
      if (!map.has(key)) return undefined;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key, value) {
      map.delete(key);
      map.set(key, value);
      if (map.size > limit) map.delete(map.keys().next().value);
    },
  };
}

const highlightCache = makeLru(200);
const mermaidCache = makeLru(60);

function buildMd() {
  const m = window.markdownit({
    html: true,
    linkify: true,
    typographer: false,
    highlight(code, lang) {
      try {
        if (window.hljs && lang && window.hljs.getLanguage(lang)) {
          const key = `${lang}\u0000${code}`;
          const cached = highlightCache.get(key);
          if (cached !== undefined) return cached;
          const html = window.hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
          highlightCache.set(key, html);
          return html;
        }
      } catch {
        // Fall through to plain text.
      }
      return '';
    },
  });

  if (m.linkify && m.linkify.set) m.linkify.set({ fuzzyLink: false });
  if (window.markdownitTaskLists) m.use(window.markdownitTaskLists, { enabled: true, label: false });
  if (window.markdownitFootnote) m.use(window.markdownitFootnote);

  if (window.texmath && window.katex) {
    m.use(window.texmath, {
      engine: window.katex,
      delimiters: 'dollars',
      katexOptions: { throwOnError: false, output: 'html', strict: 'ignore' },
    });
    const kopts = { throwOnError: false, output: 'html', strict: 'ignore' };
    const mathCache = Object.create(null);
    const renderMath = (tex, display) => {
      const key = (display ? 'D' : 'I') + tex;
      if (mathCache[key] !== undefined) return mathCache[key];
      let out;
      try {
        out = window.katex.renderToString(tex, Object.assign({ displayMode: display }, kopts));
      } catch {
        out = `<span class="katex-error">${escapeHtml(tex)}</span>`;
      }
      mathCache[key] = out;
      return out;
    };
    m.renderer.rules.math_inline = (t, i) => renderMath(t[i].content, false);
    m.renderer.rules.math_inline_double = (t, i) => renderMath(t[i].content, true);
    m.renderer.rules.math_block = (t, i) => {
      const line = t[i].map ? ` data-line="${t[i].map[0]}"` : '';
      return `<div class="math-block"${line}>${renderMath(t[i].content, true)}</div>\n`;
    };
    m.renderer.rules.math_block_eqno = m.renderer.rules.math_block;
  }

  const defaultFence = m.renderer.rules.fence;
  m.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const tok = tokens[idx];
    const lang = (tok.info || '').trim().split(/\s+/)[0].toLowerCase();
    if (lang === 'mermaid') {
      const ml = tok.map ? ` data-line="${tok.map[0]}"` : '';
      return `<div class="momo-mermaid"${ml}><pre class="momo-mermaid-src">${escapeHtml(
        tok.content,
      )}</pre></div>\n`;
    }
    tok.attrJoin('class', 'hljs');
    let html = defaultFence(tokens, idx, options, env, self);
    if (tok.map) html = html.replace(/^<pre/, `<pre data-line="${tok.map[0]}"`);
    return html;
  };

  m.renderer.rules.table_open = (tokens, idx, options, env, self) =>
    `<div class="table-wrap">${self.renderToken(tokens, idx, options)}`;
  m.renderer.rules.table_close = (tokens, idx, options, env, self) =>
    `${self.renderToken(tokens, idx, options)}</div>`;

  m.core.ruler.push('momo_lines_and_ids', (state) => {
    const used = Object.create(null);
    const toks = state.tokens;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (
        t.map &&
        t.block &&
        (t.nesting === 1 || t.type === 'hr' || t.type === 'code_block') &&
        t.type !== 'fence' &&
        t.level >= 0
      ) {
        t.attrSet('data-line', String(t.map[0]));
      }
      if (t.type === 'heading_open') {
        const base = slugify(inlineText(toks[i + 1]));
        let slug = base;
        let n = 0;
        while (Object.prototype.hasOwnProperty.call(used, slug)) {
          n++;
          slug = `${base}-${n}`;
        }
        used[slug] = true;
        t.attrSet('id', slug);
      }
    }
  });

  // GitHub alerts (> [!NOTE]) and Obsidian callouts (> [!warning] Custom title), rendered
  // as <div class="markdown-alert markdown-alert-note">. Obsidian's extra types map to the
  // five GitHub styles; any other marker stays a plain quote.
  m.core.ruler.push('momo_alerts', (state) => {
    const toks = state.tokens;
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].type !== 'blockquote_open') continue;
      const p = toks[i + 1];
      const inl = toks[i + 2];
      if (!p || p.type !== 'paragraph_open' || !inl || inl.type !== 'inline') continue;
      const parsed = parseAlertHeader(inl.content);
      if (!parsed) continue;
      const { kind, titleHtml, consumedLength } = parsed;
      let depth = 0;
      let close = -1;
      for (let j = i; j < toks.length; j++) {
        if (toks[j].type === 'blockquote_open') depth++;
        else if (toks[j].type === 'blockquote_close' && --depth === 0) {
          close = j;
          break;
        }
      }
      if (close < 0) continue;
      inl.content = inl.content.slice(consumedLength);
      const ch = inl.children || [];
      let cut = 0;
      while (cut < ch.length && ch[cut].type !== 'softbreak' && ch[cut].type !== 'hardbreak') cut++;
      inl.children = ch.slice(cut + 1);
      if (!inl.content.trim()) {
        toks.splice(i + 1, 3);
        close -= 3;
      }
      toks[i].tag = 'div';
      toks[i].attrJoin('class', `markdown-alert markdown-alert-${kind}`);
      toks[close].tag = 'div';
      const title = new state.Token('html_block', '', 0);
      title.content = `<p class="markdown-alert-title">${ALERT_ICONS[kind]}${titleHtml}</p>\n`;
      toks.splice(i + 1, 0, title);
    }
  });

  return m;
}

function sanitize(html) {
  if (!window.DOMPurify) throw new Error('DOMPurify not available');
  return window.DOMPurify.sanitize(html, {
    ADD_ATTR: ['target'],
    FORBID_TAGS: ['form', 'style'],
    FORBID_ATTR: ['formaction'],
  });
}

export function createPreviewEngine({ container, scrollContainer, callbacks = {} }) {
  let md = null;
  let renderedSource = null;
  let activeQuery = '';
  let hits = [];
  let current = -1;
  let imageCache = Object.create(null);

  let renderGen = 0;
  let mermaidSeq = 0;
  let suppressUntil = 0;
  let scrollRef = 0;
  let lastDir = null;

  function suppressScroll() {
    suppressUntil = Date.now() + 300;
    scrollRef = scrollContainer.scrollTop || 0;
  }

  function postSearch() {
    callbacks.onSearchStatus?.({
      current: hits.length ? current + 1 : 0,
      total: hits.length,
    });
  }

  function removeMarks() {
    const marks = container.querySelectorAll('mark.momo-hit');
    const parents = [];
    for (const mk of marks) {
      const p = mk.parentNode;
      if (!p) continue;
      p.replaceChild(document.createTextNode(mk.textContent), mk);
      if (!parents.includes(p)) parents.push(p);
    }
    for (const p of parents) p.normalize();
    hits = [];
    current = -1;
  }

  function collectTextNodes(root) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = walker.nextNode())) {
      let p = n.parentNode;
      let skip = false;
      while (p && p !== root) {
        const tag = p.nodeName ? p.nodeName.toLowerCase() : '';
        if (
          tag === 'script' ||
          tag === 'style' ||
          tag === 'button' ||
          tag === 'svg' ||
          tag === 'annotation' ||
          tag === 'textarea' ||
          (p.classList &&
            (p.classList.contains('katex-mathml') || p.classList.contains('momo-mermaid')))
        ) {
          skip = true;
          break;
        }
        p = p.parentNode;
      }
      if (!skip && n.nodeValue) out.push(n);
    }
    return out;
  }

  function activate(scroll) {
    for (const h of hits) h.classList.remove('active');
    const el = hits[current];
    if (!el) return;
    el.classList.add('active');
    if (scroll) {
      suppressScroll();
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }

  function applySearch(query, scroll, keepIndex) {
    const prev = current;
    removeMarks();
    activeQuery = query || '';
    if (!activeQuery) {
      postSearch();
      return;
    }
    const q = activeQuery.toLowerCase();
    const escapedRe = new RegExp(activeQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    for (const node of collectTextNodes(container)) {
      const text = node.nodeValue;
      const lower = text.toLowerCase();
      const ranges = [];
      if (lower.length === text.length) {
        let idx = lower.indexOf(q);
        while (idx >= 0) {
          ranges.push([idx, idx + q.length]);
          idx = lower.indexOf(q, idx + q.length);
        }
      } else {
        escapedRe.lastIndex = 0;
        let m;
        while ((m = escapedRe.exec(text)) !== null) {
          if (!m[0].length) break;
          ranges.push([m.index, m.index + m[0].length]);
        }
      }
      if (!ranges.length) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      for (const [start, end] of ranges) {
        if (start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
        const mk = document.createElement('mark');
        mk.className = 'momo-hit';
        mk.textContent = text.slice(start, end);
        frag.appendChild(mk);
        hits.push(mk);
        last = end;
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    }
    if (hits.length) {
      current = keepIndex && prev >= 0 ? Math.min(prev, hits.length - 1) : 0;
      activate(scroll);
    }
    postSearch();
  }

  function addCopyButtons() {
    const pres = container.querySelectorAll('pre:not(.momo-mermaid-src)');
    for (const pre of pres) {
      if (!pre.querySelector('code')) continue;
      const wrap = document.createElement('div');
      wrap.className = 'code-block';
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.setAttribute('aria-label', 'Copy code');
      btn.title = 'Copy code';
      btn.innerHTML = iconSvg('copy', 16);
      wrap.appendChild(btn);
    }
  }

  function showMermaidError(el, src) {
    el.innerHTML = '';
    const pre = document.createElement('pre');
    pre.className = 'momo-error momo-mermaid-error';
    pre.textContent = src;
    el.appendChild(pre);
    el.setAttribute('data-state', 'error');
  }

  async function renderMermaid() {
    let els = Array.from(container.querySelectorAll('.momo-mermaid'));
    if (!els.length) return;
    const gen = ++renderGen;
    for (const el of els) {
      if (!el.hasAttribute('data-src')) {
        const src = el.querySelector('pre');
        el.setAttribute('data-src', src ? src.textContent : '');
      }
    }
    const dark = document.documentElement.getAttribute('data-dark') === 'true';
    // Diagrams seen before come back synchronously so re-renders never shrink or flash them.
    els = els.filter((el) => {
      const cachedSvg = mermaidCache.get(`${dark ? 'd' : 'l'}\u0000${el.getAttribute('data-src')}`);
      if (cachedSvg === undefined) return true;
      el.innerHTML = cachedSvg;
      el.setAttribute('data-state', 'ok');
      return false;
    });
    if (!els.length) return;
    try {
      const mermaid = await loadMermaid();
      const font = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim();
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: dark ? 'dark' : 'default',
        fontFamily: font || 'sans-serif',
      });
      for (const el of els) {
        if (gen !== renderGen || !el.isConnected) return;
        const src = el.getAttribute('data-src') || '';
        const id = `momo-mmd-${++mermaidSeq}`;
        try {
          const res = await mermaid.render(id, src);
          if (gen !== renderGen || !el.isConnected) return;
          mermaidCache.set(`${dark ? 'd' : 'l'}\u0000${src}`, res.svg);
          el.innerHTML = res.svg;
          el.setAttribute('data-state', 'ok');
        } catch {
          for (const node of Array.from(document.body.children)) {
            if (node.id === `d${id}` || node.id === id) node.remove();
          }
          if (gen === renderGen && el.isConnected) showMermaidError(el, src);
        }
      }
    } catch {
      for (const el of els) {
        if (el.isConnected && el.getAttribute('data-state') !== 'ok') {
          showMermaidError(el, el.getAttribute('data-src') || '');
        }
      }
    }
  }

  function collectRelativeImages() {
    const out = [];
    for (const img of container.querySelectorAll('img')) {
      const raw = img.getAttribute('data-momo-src') || img.getAttribute('src') || '';
      if (!raw || ABSOLUTE_SRC.test(raw)) continue;
      img.setAttribute('data-momo-src', raw);
      if (imageCache[raw]) img.setAttribute('src', imageCache[raw]);
      else img.removeAttribute('src');
      if (!out.includes(raw)) out.push(raw);
    }
    return out;
  }

  function applyImages() {
    for (const img of container.querySelectorAll('img[data-momo-src]')) {
      const url = imageCache[img.getAttribute('data-momo-src')];
      if (url) img.setAttribute('src', url);
    }
  }

  let lightboxEl = null;

  function closeLightbox() {
    if (lightboxEl && lightboxEl.parentNode) lightboxEl.parentNode.removeChild(lightboxEl);
    lightboxEl = null;
  }

  function openLightbox(src) {
    closeLightbox();
    const box = document.createElement('div');
    box.id = 'momo-lightbox';
    lightboxEl = box;
    const img = document.createElement('img');
    img.src = src;
    box.appendChild(img);
    box.addEventListener('click', closeLightbox);
    document.body.appendChild(box);
  }

  function findHeadingTarget(id) {
    const esc =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape
        : (s) => s.replace(/["\\]/g, '\\$&');
    return (
      container.querySelector(`[id="${esc(id)}"]`) ||
      container.querySelector(`[id="${esc(slugify(id))}"]`)
    );
  }

  function scrollToAnchor(rawAnchor) {
    let id = String(rawAnchor || '').replace(/^#/, '');
    if (!id) {
      suppressScroll();
      scrollContainer.scrollTop = 0;
      return true;
    }
    try {
      id = decodeURIComponent(id);
    } catch {
      // Keep raw.
    }
    const el = findHeadingTarget(id);
    if (!el) return false;
    suppressScroll();
    const containerTop = scrollContainer.getBoundingClientRect().top;
    const elTop = el.getBoundingClientRect().top;
    scrollContainer.scrollTop = Math.max(0, scrollContainer.scrollTop + elTop - containerTop);
    return true;
  }

  function onClick(ev) {
    const target = ev.target;
    const input = findAncestor(target, 'input');
    if (input && input.type === 'checkbox') {
      ev.preventDefault();
      const li = findAncestor(input, 'li');
      const ln = li ? Number.parseInt(li.getAttribute('data-line'), 10) : NaN;
      if (!Number.isNaN(ln)) {
        callbacks.onTask?.({ line: ln, checked: !input.hasAttribute('checked') });
      }
      return;
    }

    const cbtn = findAncestor(target, 'button');
    if (cbtn && cbtn.classList.contains('copy-btn')) {
      ev.preventDefault();
      const code = cbtn.parentNode.querySelector('pre code');
      callbacks.onCopy?.(code ? code.textContent : '');
      return;
    }

    const a = findAncestor(target, 'a');
    if (a) {
      const href = a.getAttribute('href');
      if (href === null) return;
      ev.preventDefault();
      if (href.startsWith('#')) {
        scrollToAnchor(href.slice(1));
        return;
      }
      callbacks.onLink?.(href);
      return;
    }

    const img = findAncestor(target, 'img');
    if (img && container.contains(img)) {
      ev.preventDefault();
      const src = img.currentSrc || img.src;
      if (src) openLightbox(src);
    }
  }

  function onScroll() {
    const y = scrollContainer.scrollTop || 0;
    if (Date.now() < suppressUntil) {
      scrollRef = y;
      return;
    }
    if (y < SCROLL_THRESHOLD) {
      if (lastDir === 'down') {
        lastDir = 'up';
        callbacks.onScrollDir?.('up');
      }
      scrollRef = y;
      return;
    }
    if (y - scrollRef > SCROLL_THRESHOLD) {
      if (lastDir !== 'down') {
        lastDir = 'down';
        callbacks.onScrollDir?.('down');
      }
      scrollRef = y;
    } else if (scrollRef - y > SCROLL_THRESHOLD) {
      if (lastDir !== 'up') {
        lastDir = 'up';
        callbacks.onScrollDir?.('up');
      }
      scrollRef = y;
    } else if (lastDir === 'down' && y > scrollRef) {
      scrollRef = y;
    } else if (lastDir === 'up' && y < scrollRef) {
      scrollRef = y;
    }
  }

  function onKeyDown(ev) {
    if (ev.key === 'Escape') closeLightbox();
  }

  // Hiding or showing the collapsible top bar resizes scrollContainer and shifts content under
  // a resting finger on mobile; suppress scroll-direction detection during resize so bars never flicker.
  const scrollResizeObserver =
    typeof ResizeObserver === 'function' ? new ResizeObserver(suppressScroll) : null;
  scrollResizeObserver?.observe(scrollContainer);

  container.addEventListener('click', onClick, true);
  scrollContainer.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', suppressScroll);
  document.addEventListener('keydown', onKeyDown);

  return {
    render(markdown, { force = false } = {}) {
      const src = String(markdown ?? '');
      if (!force && src === renderedSource) return;
      renderedSource = src;
      if (!md) md = buildMd();
      try {
        container.innerHTML = sanitize(md.render(stripFrontMatter(src)));
      } catch {
        const pre = document.createElement('pre');
        pre.className = 'momo-error';
        pre.textContent = src;
        container.innerHTML = '';
        container.appendChild(pre);
      }
      hits = [];
      current = -1;
      suppressScroll();
      addCopyButtons();
      void renderMermaid();
      const pending = collectRelativeImages().filter((s) => !imageCache[s]);
      if (pending.length) callbacks.onImageRequests?.(pending);
      if (activeQuery) applySearch(activeQuery, false, true);
    },

    setImages(map) {
      if (map) Object.assign(imageCache, map);
      applyImages();
    },

    resetImages() {
      imageCache = Object.create(null);
      renderedSource = null;
    },

    refreshMermaidForTheme(isDarkChanged) {
      if (!isDarkChanged) return;
      const diagrams = container.querySelectorAll('.momo-mermaid');
      if (!diagrams.length) return;
      for (const el of diagrams) {
        const src = el.getAttribute('data-src');
        if (src !== null) {
          el.innerHTML = '';
          const pre = document.createElement('pre');
          pre.className = 'momo-mermaid-src';
          pre.textContent = src;
          el.appendChild(pre);
          el.removeAttribute('data-state');
        }
      }
      void renderMermaid();
    },

    scrollToLine(line) {
      const target = Number(line) || 0;
      const els = container.querySelectorAll('[data-line]');
      let best = null;
      let bestLine = -1;
      for (const el of els) {
        const l = Number.parseInt(el.getAttribute('data-line'), 10);
        if (l <= target && l > bestLine) {
          best = el;
          bestLine = l;
        }
      }
      suppressScroll();
      if (!best) {
        scrollContainer.scrollTop = 0;
        return;
      }
      const containerTop = scrollContainer.getBoundingClientRect().top;
      const bestTop = best.getBoundingClientRect().top;
      scrollContainer.scrollTop = Math.max(0, scrollContainer.scrollTop + bestTop - containerTop);
    },

    scrollToAnchor,

    topLine() {
      const containerTop = scrollContainer.getBoundingClientRect().top;
      const els = container.querySelectorAll('[data-line]');
      for (let i = 0; i < els.length; i++) {
        if (els[i].getBoundingClientRect().bottom > containerTop) {
          let cur = els[i];
          for (let k = i + 1; k < els.length && cur.contains(els[k]); k++) {
            if (els[k].getBoundingClientRect().bottom > containerTop) cur = els[k];
          }
          return Number.parseInt(cur.getAttribute('data-line'), 10) || 0;
        }
      }
      return 0;
    },

    search(query) {
      const q = query == null ? '' : String(query);
      if (!q) {
        this.clearSearch();
        return;
      }
      applySearch(q, true, false);
    },

    searchStep(delta) {
      if (!hits.length) {
        postSearch();
        return;
      }
      current = (((current + (delta < 0 ? -1 : 1)) % hits.length) + hits.length) % hits.length;
      activate(true);
      postSearch();
    },

    clearSearch() {
      activeQuery = '';
      removeMarks();
      postSearch();
    },

    setBacklinks(items) {
      let nav = scrollContainer.querySelector('#momo-backlinks');
      const has = Boolean(items && items.length);
      scrollContainer.classList.toggle('has-backlinks', has);
      if (!has) {
        if (nav) nav.remove();
        return;
      }
      if (!nav) {
        nav = document.createElement('nav');
        nav.id = 'momo-backlinks';
        nav.setAttribute('aria-label', 'Linked from');
        container.insertAdjacentElement('afterend', nav);
      }
      nav.textContent = '';
      const title = document.createElement('p');
      title.className = 'momo-backlinks-title';
      title.textContent = 'Linked from';
      nav.appendChild(title);
      items.forEach((item, index) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'momo-backlink';
        const nameEl = document.createElement('span');
        nameEl.className = 'momo-backlink-name';
        nameEl.textContent = item.name;
        btn.appendChild(nameEl);
        if (item.folder) {
          const folderEl = document.createElement('span');
          folderEl.className = 'momo-backlink-folder';
          folderEl.textContent = item.folder;
          btn.appendChild(folderEl);
        }
        btn.addEventListener('click', () => callbacks.onBacklink?.(index));
        nav.appendChild(btn);
      });
    },

    destroy() {
      scrollResizeObserver?.disconnect();
      container.removeEventListener('click', onClick, true);
      scrollContainer.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', suppressScroll);
      document.removeEventListener('keydown', onKeyDown);
      scrollContainer.querySelector('#momo-backlinks')?.remove();
      scrollContainer.classList.remove('has-backlinks');
      closeLightbox();
    },
  };
}
