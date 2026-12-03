/**
 * Single-instance floating toast matching Momo's primary/onPrimary snackbar.
 */

let currentToast = null;
let timerId = null;

export function showToast(message, { actionLabel = null, onAction = null, duration = 3000 } = {}) {
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
  if (currentToast) {
    currentToast.remove();
    currentToast = null;
  }

  const el = document.createElement('div');
  el.className = 'momo-toast';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');

  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);

  const dismiss = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (currentToast === el) {
      el.remove();
      currentToast = null;
    }
  };

  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'momo-toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      dismiss();
      onAction();
    });
    el.appendChild(btn);
  }

  document.body.appendChild(el);
  currentToast = el;
  timerId = setTimeout(dismiss, duration);
}
