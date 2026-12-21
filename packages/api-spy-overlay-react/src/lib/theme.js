// theme.js — which colour theme the overlay renders.
// Framework-free.

export const THEMES = ['dark', 'light', 'auto']
export const DEFAULT_THEME = 'dark'

/**
 * `auto` follows the operating system; anything unrecognised falls back to the default.
 * @param {string | undefined} theme
 * @param {boolean} prefersDark whether the OS asks for a dark colour scheme
 * @returns {'dark' | 'light'}
 */
export function resolveTheme (theme, prefersDark) {
  if (theme === 'auto') return prefersDark ? 'dark' : 'light'
  return theme === 'light' ? 'light' : DEFAULT_THEME
}
