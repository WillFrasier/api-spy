// useStoredFlag.js — a boolean that survives reloads, kept in localStorage and shared by every
// component using the same key, so flipping it in one place updates all of them at once.
import { useSyncExternalStore, useCallback } from 'react'

const listeners = new Set()
const notify = () => listeners.forEach(l => l())
const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function read (key) {
  try { return window.localStorage.getItem(key) === '1' } catch { return false } // storage blocked
}

/**
 * @param {string} key localStorage key
 * @returns {[boolean, (value: boolean) => void]}
 */
export function useStoredFlag (key) {
  const flag = useSyncExternalStore(subscribe, () => read(key), () => false)
  const set = useCallback((value) => {
    try { window.localStorage.setItem(key, value ? '1' : '0') } catch { /* storage blocked */ }
    notify()
  }, [key])
  return [flag, set]
}
