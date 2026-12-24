/**
 * Keyboard shortcuts: the keys the owner's apps give the same job, and the rules for when a key may
 * act. The same file in csv-analysis, md-notebook, release-logs, ZipToContext and
 * Execution-plan-analyzer: keep it free of imports, change every copy, and keep each copy's tests
 * in step.
 *
 * An app lists its shortcuts as bindings (an action and the keys for it, written as a tooltip
 * writes them: "Ctrl+Shift+V", "Alt+ArrowUp", "/", "j") and calls listenForHotkeys. Everything
 * else is decided here, so a key behaves the same in every app:
 *
 * - ⌘ counts as Ctrl.
 * - AltGr, which Windows reports as Ctrl+Alt and which types characters such as ś, ć or €, counts
 *   only by the letter it typed, so it never sets off a Ctrl or Ctrl+Alt shortcut by accident.
 * - On a layout for another alphabet (Cyrillic, Greek) a letter is matched by the physical key, as
 *   the browser's own shortcuts are, so Ctrl+K and j work in Russian as in English.
 * - In a text field, keys without Ctrl or Alt type, and the field keeps its own edit keys (Ctrl+A,
 *   C, V, X, Z, Y, Ctrl+Shift+V, Ctrl+Shift+Z); other Ctrl and Alt keys still act, and so do the
 *   function keys (F1), which type nothing.
 * - Ctrl+C leaves text highlighted on the page to the browser.
 * - Enter and Space press a focused button or link, as they always do.
 * - Inside a dialog or a menu, which keeps its own keys, only bindings marked `dialog` act.
 * - A held key acts once, unless its binding is marked `repeat` (moving through a list).
 */

export type KeyPress = Readonly<{
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}>;

export type KeyContext = Readonly<{
  /** Focus is in a field that takes text: a text input, a textarea, a select or editable content. */
  typing: boolean;
  /** Text is highlighted on the page. */
  selection?: boolean;
  /** The key was pressed inside a dialog or a menu. */
  dialog?: boolean;
  /** Focus is on a button, link or other control, which Enter and Space press. */
  control?: boolean;
}>;

export type Binding<A extends string = string> = Readonly<{
  action: A;
  /** As a tooltip writes them; the first is the one a tooltip shows. */
  keys: readonly string[];
  /** Also act while typing in a field. Defaults: Ctrl and Alt keys yes, except a field's edit keys; other keys no. */
  field?: boolean;
  /** Also act inside a dialog or a menu. Default no. */
  dialog?: boolean;
  /** Act on every repeat while the key is held. Default no: a held key acts once. */
  repeat?: boolean;
}>;

/**
 * The keys every app gives the same job. An app binds the ones it has a use for, never gives one of
 * these keys another job, and lists each in its command palette and its Keyboard shortcuts dialog
 * with the key beside it. A control that runs one names the key in its tooltip (withHotkey).
 */
export const STANDARD = {
  /** The command palette. */
  palette: { keys: ["Ctrl+K", "Ctrl+Shift+P", "/"] },
  /** The Keyboard shortcuts dialog. F1 also works while typing, where ? types a question mark. */
  help: { keys: ["?", "F1"] },
  /** Open a file: the app's main input. The browser's Open file means nothing in these apps. */
  open: { keys: ["Ctrl+O"], dialog: true },
  /** Download the app's main output. The browser's Save page means nothing in these apps. */
  save: { keys: ["Ctrl+S"], dialog: true },
  /** Copy the selected item, or the main output, when no text is highlighted. */
  copy: { keys: ["Ctrl+C"] },
  /** Take the clipboard as new input. */
  paste: { keys: ["Ctrl+Shift+V"] },
  /** The next and previous item of the app's main list. */
  next: { keys: ["j"], repeat: true },
  previous: { keys: ["k"], repeat: true },
  /** Undo and redo the app's own changes. A field keeps these keys for its text. */
  undo: { keys: ["Ctrl+Z"], repeat: true },
  redo: { keys: ["Ctrl+Y", "Ctrl+Shift+Z"], repeat: true },
  /** Find and replace across the app's content. Ctrl+F stays the browser's find in page. */
  replace: { keys: ["Ctrl+H"] },
  /** Close the open dialog, menu or panel, or clear a filter or selection. */
  close: { keys: ["Escape"] },
} as const satisfies Record<string, Omit<Binding, "action">>;

type Spec = Readonly<{ ctrl: boolean; alt: boolean; shift: boolean; key: string }>;

/** "Ctrl+Shift+V" → ctrl, shift, "v". A letter is kept lower case; a named key ("Enter") as written. */
function parse(spec: string): Spec {
  const parts = spec.split("+");
  const key = parts.pop() ?? "";
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  return {
    ctrl: mods.has("ctrl"),
    alt: mods.has("alt"),
    shift: mods.has("shift"),
    key: /^[a-z]$/i.test(key) ? key.toLowerCase() : key === "Space" ? " " : key,
  };
}

/**
 * The Latin letter a press stands for, or "". On a layout for another alphabet `key` is that
 * alphabet's letter, so the physical key decides; a symbol (Dvorak's ' on the Q key) stays a symbol.
 */
function letterOf({ key, code }: KeyPress): string {
  if (/^[a-z]$/i.test(key)) return key.toLowerCase();
  if (/^\p{L}$/u.test(key) && /^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  return "";
}

/** Whether a press is the key a spec names, modifiers included. */
export function matches(press: KeyPress, spec: string): boolean {
  const s = parse(spec);
  const ctrl = press.ctrlKey || press.metaKey;
  if (ctrl !== s.ctrl || press.altKey !== s.alt) return false;
  if (/^[a-z]$/.test(s.key)) {
    // AltGr (Ctrl+Alt) counts only the character it typed: AltGr+C on a Polish keyboard is ć, not C.
    const letter = ctrl && press.altKey ? (/^[a-z]$/i.test(press.key) ? press.key.toLowerCase() : "") : letterOf(press);
    return letter === s.key && press.shiftKey === s.shift;
  }
  // A symbol is matched by the character, whatever Shift it took to type (? is Shift+/ in the US).
  if (s.key.length === 1 && s.key !== " ") return press.key === s.key && (!s.shift || press.shiftKey);
  // A named key: Enter, Escape, ArrowUp, Space…
  return press.key === s.key && press.shiftKey === s.shift;
}

/** A field's own edit keys, which it keeps while focused. */
const FIELD_KEYS = new Set(["a", "c", "v", "x", "z", "y"]);

/** F1 to F12: they type nothing, so a field has no use for them. */
const isFunctionKey = (key: string) => /^F([1-9]|1[0-2])$/.test(key);

function allowed(binding: Binding, s: Spec, context: KeyContext): boolean {
  if (context.dialog && !binding.dialog) return false;
  if (context.typing) {
    const field =
      binding.field ?? (isFunctionKey(s.key) || ((s.ctrl || s.alt) && !(s.ctrl && !s.alt && FIELD_KEYS.has(s.key))));
    if (!field) return false;
  }
  // Ctrl+C copies text highlighted on the page, as on any page.
  if (s.ctrl && !s.alt && !s.shift && s.key === "c" && context.selection) return false;
  // Enter and Space press the focused control.
  if (!s.ctrl && !s.alt && (s.key === "Enter" || s.key === " ") && context.control) return false;
  return true;
}

/** The binding a press asks for in this context, or null to leave the press to the page and the browser. */
export function hotkeyFor<A extends string>(
  press: KeyPress,
  context: KeyContext,
  bindings: readonly Binding<A>[],
): Binding<A> | null {
  for (const binding of bindings) {
    for (const spec of binding.keys) {
      if (matches(press, spec) && allowed(binding, parse(spec), context)) return binding;
    }
  }
  return null;
}

const SYMBOLS: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc" };

/** How a tooltip or the palette writes a key: "Alt+ArrowUp" → "Alt+↑", "Escape" → "Esc". */
export function keyLabel(spec: string): string {
  const parts = spec.split("+");
  const key = parts.pop() ?? "";
  return [...parts, SYMBOLS[key] ?? key].join("+");
}

/** The key a tooltip or the palette shows for a binding's keys: the first, as keyLabel writes it. */
export const shortcutLabel = (keys: readonly string[]): string => (keys.length ? keyLabel(keys[0]) : "");

/**
 * The palette lists only the commands that have a shortcut while its query starts with "?". Returns the rest of the query to filter those commands by, or null for
 * an ordinary query.
 */
export function shortcutsQuery(query: string): string | null {
  const q = query.trimStart();
  return q.startsWith("?") ? q.slice(1) : null;
}

/** Every key a binding takes, as a list writes them: ["?", "F1"] → "? or F1", three → "Ctrl+K, Ctrl+Shift+P or /". */
export function allKeysLabel(keys: readonly string[]): string {
  const labels = keys.map(keyLabel);
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}` : (labels[0] ?? "");
}

export type ShortcutItem = Readonly<{ group: string; label: string; hotkey?: string }>;

/**
 * What the Keyboard shortcuts dialog lists: the commands that have a shortcut, by group, groups and
 * commands in the order given (the palette's, commonest first). A label and key listed twice, as by
 * two commands for one action, shows once.
 */
export function shortcutGroups<T extends ShortcutItem>(items: readonly T[]): { group: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.hotkey) continue;
    const id = `${item.label}\u0000${item.hotkey}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const list = groups.get(item.group) ?? [];
    list.push(item);
    groups.set(item.group, list);
  }
  return [...groups].map(([group, list]) => ({ group, items: list }));
}

/** Every key as aria-keyshortcuts writes it: "Control+K Control+Shift+P /". */
export function ariaShortcuts(keys: readonly string[]): string {
  return keys.map((spec) => spec.replace(/\bCtrl\+/g, "Control+")).join(" ");
}

/** A control's description with its shortcut, as every app's tooltips give it: "Open a file (Ctrl+O)". */
export function withHotkey(tip: string, keys: readonly string[]): string {
  return keys.length ? `${tip} (${shortcutLabel(keys)})` : tip;
}

/* ---------------------------------------------------------------- the page */

const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "file", "range", "color", "image"]);
const DIALOG = '[role="dialog"], [role="alertdialog"], [role="menu"], dialog, [aria-modal="true"]';
const CONTROL = 'button, a[href], summary, select, input, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="switch"]';

/**
 * Where a key was pressed. The element is the first in the event's path: a key typed in a shadow
 * root (the header's notebook) reaches the window retargeted to the shadow host, which is no field.
 */
export function contextOf(event: KeyboardEvent): KeyContext {
  const path = event.composedPath();
  const origin = path[0] ?? event.target;
  const typing =
    origin instanceof HTMLElement &&
    (origin.isContentEditable ||
      origin instanceof HTMLTextAreaElement ||
      origin instanceof HTMLSelectElement ||
      (origin instanceof HTMLInputElement && !NOT_TEXT.has(origin.type)));
  const selection = window.getSelection();
  return {
    typing,
    selection: Boolean(selection && !selection.isCollapsed && selection.toString().trim() !== ""),
    dialog: path.some((node) => node instanceof Element && node.matches(DIALOG)),
    control: origin instanceof Element && origin.matches(CONTROL),
  };
}

/**
 * Runs an app's shortcuts from key presses on the window, and returns the function that stops.
 * `bindings` is read on every press, so it may change with the app's state. `run` returns false
 * when the action had nothing to act on; the press then keeps its default.
 */
export function listenForHotkeys<A extends string>(
  bindings: () => readonly Binding<A>[],
  run: (action: A, event: KeyboardEvent) => boolean | void,
): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const binding = hotkeyFor(event, contextOf(event), bindings());
    if (!binding) return;
    // A held key acts once; its repeats are still kept from the browser.
    if (event.repeat && !binding.repeat) {
      event.preventDefault();
      return;
    }
    if (run(binding.action, event) !== false) event.preventDefault();
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
