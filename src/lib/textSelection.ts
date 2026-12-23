const EDITOR = ".monaco-editor";

/** True when the user has text selected that Ctrl+C should copy, on the page or in the focused field. */
export function hasTextSelection(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
    if (active.selectionStart !== active.selectionEnd) return true;
  }

  const selection = window.getSelection();
  if (!selection || selection.toString() === "") return false;

  // The browser keeps reporting the SQL editor's selection after focus moves to the results
  const node = selection.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return !element?.closest(EDITOR) || !!active?.closest(EDITOR);
}
