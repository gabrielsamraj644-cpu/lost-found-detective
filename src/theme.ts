/**
 * Theme handling.
 *
 * Dark is the default for everyone. A visitor who picks light keeps it on the
 * next visit, and the choice is applied to <html data-theme> before first paint
 * (see index.html) so there is no flash.
 */
export type Theme = "light" | "dark";

export const THEME_KEY = "lfd-theme";

export function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private mode / blocked storage: the theme still applies for this page.
  }
}
