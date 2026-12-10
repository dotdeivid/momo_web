// Captures markdown-it-texmath export and removes CommonJS shim before UMD scripts run.
window.texmath = window.texmath || (window.module && window.module.exports);
try {
  delete window.module;
} catch {
  window.module = undefined;
}
