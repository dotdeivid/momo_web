/**
 * Floating toast matching Momo's primary/onPrimary snackbar.
 * Supports transient notifications alongside a persistent status toast (e.g. "Saving project"):
 * when a transient toast appears while a persistent toast is active, the persistent toast hides
 * briefly and reappears automatically as soon as the transient toast finishes.
 */

let transientToast = null;
let transientTimer = null;
let pinnedToast = null;

function buildToastElement(message, { subtitle, spinner, actionLabel, onAction }, onActionDismiss) {
  const el = document.createElement('div');
  el.className = 'momo-toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');

  if (spinner) {
    const spin = document.createElement('span');
    spin.className = 'saving-spinner';
    spin.setAttribute('aria-hidden', 'true');
    el.appendChild(spin);
  }

  if (subtitle) {
    const content = document.createElement('div');
    content.className = 'momo-toast-content';
    const titleEl = document.createElement('span');
    titleEl.className = 'momo-toast-title';
    titleEl.textContent = message;
    const subEl = document.createElement('span');
    subEl.className = 'momo-toast-subtitle';
    subEl.textContent = subtitle;
    content.append(titleEl, subEl);
    el.appendChild(content);
  } else {
    const text = document.createElement('span');
    text.textContent = message;
    el.appendChild(text);
  }

  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'momo-toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onActionDismiss();
      onAction();
    });
    el.appendChild(btn);
  }

  return el;
}

export function showToast(
  message,
  { subtitle = null, spinner = false, actionLabel = null, onAction = null, duration = 3000 } = {},
) {
  const isPersistent = !duration || duration <= 0;

  if (isPersistent) {
    if (pinnedToast) {
      pinnedToast.remove();
      pinnedToast = null;
    }
    let el = null;
    const dismissPinned = () => {
      if (pinnedToast === el) {
        el.remove();
        pinnedToast = null;
      }
    };
    el = buildToastElement(
      message,
      { subtitle, spinner, actionLabel, onAction },
      dismissPinned,
    );
    el.hidden = Boolean(transientToast);
    document.body.appendChild(el);
    pinnedToast = el;
    return dismissPinned;
  }

  if (transientTimer !== null) {
    clearTimeout(transientTimer);
    transientTimer = null;
  }
  if (transientToast) {
    transientToast.remove();
    transientToast = null;
  }
  if (pinnedToast) pinnedToast.hidden = true;

  let el = null;
  const dismissTransient = () => {
    if (transientTimer !== null) {
      clearTimeout(transientTimer);
      transientTimer = null;
    }
    if (transientToast === el) {
      el.remove();
      transientToast = null;
      if (pinnedToast) pinnedToast.hidden = false;
    }
  };

  el = buildToastElement(
    message,
    { subtitle, spinner, actionLabel, onAction },
    dismissTransient,
  );
  document.body.appendChild(el);
  transientToast = el;
  transientTimer = setTimeout(dismissTransient, duration);
  return dismissTransient;
}
