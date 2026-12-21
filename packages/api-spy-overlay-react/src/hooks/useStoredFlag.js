// useStoredFlag.js — a boolean that survives reloads, kept in localStorage and shared by every
// component using the same key (and every tab), so flipping it in one place updates all of them.
import { useSyncExternalStore, useCallback } from 'react'
import { createFlagStore } from '../lib/storedFlag.js'

const store = createFlagStore(() => window.localStorage)

function subscribe (listener) {
  const off = store.subscribe(listener)
  window.addEventListener('storage', listener) // another tab changed it
  return () => {
    off()
    window.removeEventListener('storage', listener)
  }
}

/**
 * @param {string} key localStorage key
 * @returns {[boolean, (value: boolean) => void]}
 */
export function useStoredFlag (key) {
  const flag = useSyncExternalStore(subscribe, () => store.read(key), () => false)
  const set = useCallback((value) => store.write(key, value), [key])
  return [flag, set]
}
