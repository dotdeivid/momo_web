/**
 * Enforces the online-only requirement for Momo Web.
 * - Rejects file:// execution.
 * - Unregisters any Service Workers so nothing is cached offline.
 * - Verifies core CDN libraries loaded and performs live no-store network probes.
 * - Displays a blocking overlay whenever connectivity is lost.
 */

import { CDN } from '../config/cdn.js';
import { iconSvg } from '../ui/icons.js';

const PROBE_INTERVAL_MS = 45000;
const PROBE_TIMEOUT_MS = 4000;

function hasCoreLibraries() {
  return Boolean(window.markdownit && window.katex && window.DOMPurify);
}

async function unregisterServiceWorkers() {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // Ignore if browser restricts serviceWorker access.
  }
}

async function probeNetwork(probeUrl) {
  if (!navigator.onLine) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const sep = probeUrl.includes('?') ? '&' : '?';
    await fetch(`${probeUrl}${sep}_=${Date.now()}`, {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createOnlineGuard({ onStatusChange } = {}) {
  let online = false;
  let checking = false;
  let gateEl = null;
  let titleEl = null;
  let descEl = null;
  let retryBtn = null;
  let intervalId = null;

  function ensureGate() {
    if (gateEl) return gateEl;
    gateEl = document.createElement('div');
    gateEl.className = 'offline-gate';
    gateEl.setAttribute('role', 'dialog');
    gateEl.setAttribute('aria-modal', 'true');
    gateEl.setAttribute('aria-labelledby', 'momo-offline-title');
    gateEl.hidden = true;

    const card = document.createElement('div');
    card.className = 'offline-card';

    const titleRow = document.createElement('div');
    titleRow.className = 'offline-title-row';
    const icon = document.createElement('span');
    icon.innerHTML = iconSvg('wifi_off', 22);
    titleEl = document.createElement('h2');
    titleEl.id = 'momo-offline-title';
    titleEl.className = 'offline-title';
    titleEl.textContent = 'Internet connection required';
    titleRow.append(icon, titleEl);

    descEl = document.createElement('p');
    descEl.className = 'offline-desc';
    descEl.textContent =
      'Momo Web only runs while connected to the internet. Your local files stay in your browser and are never uploaded.';

    retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn-primary compact';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', async () => {
      if (location.protocol === 'file:') return;
      if (!hasCoreLibraries()) {
        location.reload();
        return;
      }
      await checkNow();
    });

    card.append(titleRow, descEl, retryBtn);
    gateEl.appendChild(card);
    document.body.appendChild(gateEl);
    return gateEl;
  }

  function showGate(reason) {
    ensureGate();
    if (reason === 'file-protocol') {
      titleEl.textContent = 'Online server required';
      descEl.textContent =
        'Momo Web cannot run from a local file:// URL. Open it from your web server while connected to the internet.';
      retryBtn.hidden = true;
    } else if (reason === 'missing-libs') {
      titleEl.textContent = 'Could not load reader libraries';
      descEl.textContent =
        'Momo Web requires an active internet connection to load Markdown and math libraries from the network.';
      retryBtn.hidden = false;
      retryBtn.textContent = 'Reload';
    } else {
      titleEl.textContent = 'Internet connection required';
      descEl.textContent =
        'Momo Web only runs while connected to the internet. Reconnect to continue reading your local files.';
      retryBtn.hidden = false;
      retryBtn.textContent = checking ? 'Checking…' : 'Retry';
    }
    gateEl.hidden = false;
  }

  function hideGate() {
    if (gateEl) gateEl.hidden = true;
  }

  function setOnlineState(next, reason = 'offline') {
    const changed = online !== next;
    online = next;
    if (next) {
      hideGate();
    } else {
      showGate(reason);
    }
    if (changed && onStatusChange) onStatusChange(online);
  }

  async function checkNow() {
    if (location.protocol === 'file:') {
      setOnlineState(false, 'file-protocol');
      return false;
    }
    if (checking) return online;
    checking = true;
    if (retryBtn && !hasCoreLibraries()) retryBtn.textContent = 'Reload';
    else if (retryBtn) retryBtn.textContent = 'Checking…';

    try {
      if (!hasCoreLibraries()) {
        setOnlineState(false, 'missing-libs');
        return false;
      }
      const reachable = await probeNetwork(CDN.onlineProbe);
      setOnlineState(reachable, 'offline');
      return reachable;
    } finally {
      checking = false;
      if (retryBtn && hasCoreLibraries()) {
        retryBtn.textContent = 'Retry';
      }
    }
  }

  function handleOffline() {
    setOnlineState(false, 'offline');
  }

  function handleOnline() {
    void checkNow();
  }

  function handleVisibility() {
    if (document.visibilityState === 'visible') {
      void checkNow();
    }
  }

  async function start() {
    await unregisterServiceWorkers();
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    intervalId = setInterval(() => {
      void checkNow();
    }, PROBE_INTERVAL_MS);
    return checkNow();
  }

  function destroy() {
    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('online', handleOnline);
    document.removeEventListener('visibilitychange', handleVisibility);
    if (intervalId !== null) clearInterval(intervalId);
    if (gateEl && gateEl.parentNode) gateEl.parentNode.removeChild(gateEl);
  }

  return {
    start,
    checkNow,
    destroy,
    isOnline: () => online,
  };
}
