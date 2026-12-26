/**
 * Display settings: the theme, header, density, text size and button size shared across the owner's apps,
 * with the same ids, labels and order. public/boot.js applies the saved choices before first paint
 * from the same keys; keep its allowlists in step with these.
 */
export const THEMES = [
  { id: "system", label: "System", tip: "Light or dark, following the device setting" },
  { id: "light", label: "Light", tip: "Dark text on a light background" },
  { id: "dark", label: "Dark", tip: "Light text on a dark background" },
  { id: "oled", label: "OLED", tip: "True black for AMOLED screens, with dimmed text" },
  { id: "contrast", label: "High contrast", tip: "Black on white, strong borders and focus rings" },
  { id: "terminal", label: "Terminal", tip: "md-notebook's original: blue-black with fixed-width type" },
  { id: "paper", label: "Paper", tip: "Warm paper with a rust accent" },
  { id: "fluent", label: "Fluent", tip: "Neutral gray with a violet accent, as in Teams" },
] as const;

export const HEADERS = [
  { id: "standard", label: "Standard", tip: "The app's name and every control at full size" },
  { id: "compact", label: "Compact", tip: "A slimmer bar with the connection and the buttons only" },
] as const;

export const DENSITIES = [
  { id: "compact", label: "Compact", tip: "Tighter spacing and type, more on screen" },
  { id: "normal", label: "Normal", tip: "The default spacing" },
  { id: "cozy", label: "Cozy", tip: "Roomier spacing and larger controls" },
] as const;

export const TEXT_SIZES = [
  { id: "75", label: "75%" },
  { id: "90", label: "90%" },
  { id: "100", label: "100%" },
  { id: "115", label: "115%" },
  { id: "130", label: "130%" },
] as const;

/**
 * How tall buttons and controls are. Auto leaves it to density and the pointer, which on a touch
 * screen means 44px; Medium and Small trade that finger-sized target for more on screen. Small stays
 * at 24px, the least WCAG 2.2 allows (2.5.8, AA). Set as `data-buttons` on <html> before first paint.
 */
export const BUTTON_SIZES = [
  { id: "auto", label: "Auto", tip: "Set by density and the screen: 44px tall on a touch screen" },
  { id: "medium", label: "Medium", tip: "No taller than about 32px, even on a touch screen or at Cozy" },
  { id: "small", label: "Small", tip: "About 24px tall, the smallest target the accessibility guidelines allow" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
export type ShownTheme = Exclude<ThemeId, "system">;
export type HeaderId = (typeof HEADERS)[number]["id"];
export type DensityId = (typeof DENSITIES)[number]["id"];
export type TextSizeId = (typeof TEXT_SIZES)[number]["id"];
export type ButtonSizeId = (typeof BUTTON_SIZES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "system";
export const DEFAULT_HEADER: HeaderId = "standard";
export const DEFAULT_DENSITY: DensityId = "normal";
export const DEFAULT_TEXT_SIZE: TextSizeId = "100";
export const DEFAULT_BUTTON_SIZE: ButtonSizeId = "auto";

export const THEME_KEY = "lzs:theme";
export const LEGACY_THEME_KEY = "localzerosql.theme";
export const HEADER_KEY = "lzs:header";
export const DENSITY_KEY = "lzs:density";
export const TEXT_SIZE_KEY = "lzs:text-size";
export const BUTTON_SIZE_KEY = "lzs:button-size";

export interface Display {
  theme: ThemeId;
  header: HeaderId;
  density: DensityId;
  text: TextSizeId;
  buttons: ButtonSizeId;
}

export const DEFAULTS: Display = {
  theme: DEFAULT_THEME,
  header: DEFAULT_HEADER,
  density: DEFAULT_DENSITY,
  text: DEFAULT_TEXT_SIZE,
  buttons: DEFAULT_BUTTON_SIZE,
};

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}

export function isHeaderId(value: unknown): value is HeaderId {
  return HEADERS.some((h) => h.id === value);
}

export function isDensityId(value: unknown): value is DensityId {
  return DENSITIES.some((d) => d.id === value);
}

export function isTextSizeId(value: unknown): value is TextSizeId {
  return TEXT_SIZES.some((t) => t.id === value);
}

export function isButtonSizeId(value: unknown): value is ButtonSizeId {
  return BUTTON_SIZES.some((b) => b.id === value);
}

export function prefersDarkScheme(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(DARK_QUERY).matches
  );
}

/** The resolved theme on screen: System shows Light or Dark following the device. */
export function shownTheme(theme: ThemeId, prefersDark = prefersDarkScheme()): ShownTheme {
  if (theme !== "system") return theme;
  return prefersDark ? "dark" : "light";
}

export function isDarkTheme(theme: ShownTheme): boolean {
  return theme === "dark" || theme === "oled" || theme === "terminal" || theme === "fluent";
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string, fallback: string): void {
  try {
    // A default is stored as no key at all, so Reset leaves storage clean.
    if (value === fallback) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts until the window closes.
  }
}

export function loadDisplay(): Display {
  let rawTheme = readStorage(THEME_KEY);
  if (!isThemeId(rawTheme)) {
    const legacy = readStorage(LEGACY_THEME_KEY);
    if (legacy === "light" || legacy === "dark") {
      rawTheme = legacy;
      writeStorage(THEME_KEY, legacy, DEFAULT_THEME);
      try {
        window.localStorage.removeItem(LEGACY_THEME_KEY);
      } catch {
        // Ignore storage restrictions
      }
    }
  }
  const rawHeader = readStorage(HEADER_KEY);
  const rawDensity = readStorage(DENSITY_KEY);
  const rawText = readStorage(TEXT_SIZE_KEY);
  const rawButtons = readStorage(BUTTON_SIZE_KEY);
  return {
    theme: isThemeId(rawTheme) ? rawTheme : DEFAULT_THEME,
    header: isHeaderId(rawHeader) ? rawHeader : DEFAULT_HEADER,
    density: isDensityId(rawDensity) ? rawDensity : DEFAULT_DENSITY,
    text: isTextSizeId(rawText) ? rawText : DEFAULT_TEXT_SIZE,
    buttons: isButtonSizeId(rawButtons) ? rawButtons : DEFAULT_BUTTON_SIZE,
  };
}

export function saveDisplay(display: Display): void {
  writeStorage(THEME_KEY, display.theme, DEFAULT_THEME);
  writeStorage(HEADER_KEY, display.header, DEFAULT_HEADER);
  writeStorage(DENSITY_KEY, display.density, DEFAULT_DENSITY);
  writeStorage(TEXT_SIZE_KEY, display.text, DEFAULT_TEXT_SIZE);
  writeStorage(BUTTON_SIZE_KEY, display.buttons, DEFAULT_BUTTON_SIZE);
  try {
    window.localStorage.removeItem(LEGACY_THEME_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Sets `data-theme` (always the resolved theme, so CSS and Monaco stay in sync), `data-header`,
 * `data-density`, `data-text`, and `data-buttons` on `<html>`. Defaults omit their attribute (except `data-theme`).
 */
export function applyDisplay(display: Display, prefersDark = prefersDarkScheme()): ShownTheme {
  const shown = shownTheme(display.theme, prefersDark);
  if (typeof document === "undefined") return shown;
  const root = document.documentElement;
  root.setAttribute("data-theme", shown);
  root.classList.toggle("light", !isDarkTheme(shown));
  root.classList.toggle("dark", isDarkTheme(shown));

  const setOrRemove = (name: string, value: string, fallback: string) => {
    if (value === fallback) root.removeAttribute(name);
    else root.setAttribute(name, value);
  };
  setOrRemove("data-header", display.header, DEFAULT_HEADER);
  setOrRemove("data-density", display.density, DEFAULT_DENSITY);
  setOrRemove("data-text", display.text, DEFAULT_TEXT_SIZE);
  setOrRemove("data-buttons", display.buttons, DEFAULT_BUTTON_SIZE);
  return shown;
}

/** Calls back when the device switches between light and dark. Returns the unsubscribe function. */
export function onSchemeChange(cb: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(DARK_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
