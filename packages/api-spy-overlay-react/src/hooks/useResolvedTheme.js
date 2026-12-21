// useResolvedTheme.js — the theme to render, following the OS setting when `theme` is 'auto'.
import { useEffect, useState } from 'react'
import { resolveTheme } from '../lib/theme.js'

const DARK_QUERY = '(prefers-color-scheme: dark)'

/** @param {string | undefined} theme @returns {'dark' | 'light'} */
export function useResolvedTheme (theme) {
  const [prefersDark, setPrefersDark] = useState(() => window.matchMedia(DARK_QUERY).matches)

  useEffect(() => {
    if (theme !== 'auto') return undefined
    const query = window.matchMedia(DARK_QUERY)
    const update = () => setPrefersDark(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [theme])

  return resolveTheme(theme, prefersDark)
}
