/**
 * Single-document session state and undo/redo history for Momo Web.
 * Mirrors lib/document/document_session.dart.
 */

const MAX_UNDO = 200;
const COALESCE_MS = 400;

export function createDocumentSession() {
  let id = null;
  let name = 'Untitled';
  let text = '';
  let savedText = '';
  let lineEnding = '\n';
  let readOnly = false;
  let mode = 'edit';
  let pendingName = null;
  let selectionStart = 0;
  let selectionEnd = 0;

  let past = [];
  let future = [];
  let lastEditAt = 0;
  let wasDirty = false;

  const listeners = new Set();

  function emit() {
    for (const fn of listeners) fn(snapshot());
  }

  function isDirty() {
    return text !== savedText;
  }

  function isUntitled() {
    return id === null;
  }

  function textForSave() {
    return lineEnding === '\n' ? text : text.replace(/\n/g, lineEnding);
  }

  function suggestedFileName() {
    if (isUntitled()) {
      if (!pendingName) return 'Untitled.md';
      return pendingName.includes('.') ? pendingName : `${pendingName}.md`;
    }
    return name.includes('.') ? name : `${name}.md`;
  }

  function snapshot() {
    return {
      id,
      name,
      text,
      readOnly,
      mode,
      selectionStart,
      selectionEnd,
      isDirty: isDirty(),
      isUntitled: isUntitled(),
      canUndo: past.length > 0,
      canRedo: future.length > 0,
    };
  }

  function resetHistory() {
    past = [];
    future = [];
    lastEditAt = 0;
  }

  function pushPast(entry) {
    past.push(entry);
    if (past.length > MAX_UNDO) past.shift();
  }

  function newDocument({ suggestedName = null } = {}) {
    id = null;
    name = 'Untitled';
    text = '';
    savedText = '';
    lineEnding = '\n';
    readOnly = false;
    mode = 'edit';
    pendingName = suggestedName;
    selectionStart = 0;
    selectionEnd = 0;
    wasDirty = false;
    resetHistory();
    emit();
  }

  function load(file) {
    const raw = file.text ?? '';
    lineEnding = raw.includes('\r\n') ? '\r\n' : '\n';
    const normalized = raw.replace(/\r\n/g, '\n');
    id = file.id;
    name = file.name;
    text = normalized;
    savedText = normalized;
    readOnly = Boolean(file.readOnly);
    mode = 'preview';
    pendingName = null;
    selectionStart = 0;
    selectionEnd = 0;
    wasDirty = false;
    resetHistory();
    emit();
  }

  function markSaved({ id: nextId, name: nextName, savedText: nextSaved } = {}) {
    if (nextId !== undefined) id = nextId;
    if (nextName !== undefined) name = nextName;
    readOnly = false;
    pendingName = null;
    savedText = nextSaved !== undefined ? nextSaved : text;
    wasDirty = isDirty();
    emit();
  }

  function renamed({ id: nextId, name: nextName }) {
    id = nextId;
    name = nextName;
    emit();
  }

  function markReadOnly() {
    if (readOnly) return;
    readOnly = true;
    emit();
  }

  function setMode(nextMode) {
    if (mode === nextMode) return;
    mode = nextMode;
    emit();
  }

  function applyChange(nextValue, { atomic = false, now = Date.now() } = {}) {
    const nextText = nextValue.text;
    const nextStart = nextValue.start ?? nextText.length;
    const nextEnd = nextValue.end ?? nextStart;

    if (nextText === text) {
      selectionStart = nextStart;
      selectionEnd = nextEnd;
      return false;
    }

    const shouldPush = atomic || past.length === 0 || now - lastEditAt > COALESCE_MS;
    if (shouldPush) {
      pushPast({ text, start: selectionStart, end: selectionEnd });
    }
    lastEditAt = atomic ? 0 : now;
    future = [];

    text = nextText;
    selectionStart = nextStart;
    selectionEnd = nextEnd;
    wasDirty = isDirty();
    emit();
    return true;
  }

  function recordTyping(nextValue, now = Date.now()) {
    return applyChange(nextValue, { atomic: false, now });
  }

  function applyAtomic(nextValue) {
    return applyChange(nextValue, { atomic: true });
  }

  function undo() {
    if (past.length === 0) return false;
    future.push({ text, start: selectionStart, end: selectionEnd });
    const prev = past.pop();
    text = prev.text;
    selectionStart = prev.start;
    selectionEnd = prev.end;
    lastEditAt = 0;
    wasDirty = isDirty();
    emit();
    return true;
  }

  function redo() {
    if (future.length === 0) return false;
    pushPast({ text, start: selectionStart, end: selectionEnd });
    const next = future.pop();
    text = next.text;
    selectionStart = next.start;
    selectionEnd = next.end;
    lastEditAt = 0;
    wasDirty = isDirty();
    emit();
    return true;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return {
    newDocument,
    load,
    markSaved,
    renamed,
    markReadOnly,
    setMode,
    recordTyping,
    applyAtomic,
    undo,
    redo,
    subscribe,
    get id() { return id; },
    get name() { return name; },
    get text() { return text; },
    get readOnly() { return readOnly; },
    get mode() { return mode; },
    get selectionStart() { return selectionStart; },
    get selectionEnd() { return selectionEnd; },
    get isDirty() { return isDirty(); },
    get isUntitled() { return isUntitled(); },
    get textForSave() { return textForSave(); },
    get suggestedFileName() { return suggestedFileName(); },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    get wasDirty() { return wasDirty; },
  };
}
