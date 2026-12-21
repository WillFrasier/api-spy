// useStoredFlag.js — a boolean that survives reloads, kept in localStorage.
import { useState, useCallback } from 'react'

/**
 * @param {string} key localStorage key
 * @returns {[boolean, (value: boolean) => void]}
 */
export function useStoredFlag (key) {
  const [flag, setFlag] = useState(() => {
    try { return window.localStorage.getItem(key) === '1' } catch { return false } // storage blocked
  })
  const set = useCallback((value) => {
    setFlag(value)
    try { window.localStorage.setItem(key, value ? '1' : '0') } catch { /* storage blocked */ }
  }, [key])
  return [flag, set]
}
