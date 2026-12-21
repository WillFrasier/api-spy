// storedFlag.js — boolean settings kept in a Storage (localStorage), shared by everyone who
// reads the same key. Framework-free: the hook in hooks/useStoredFlag.js wraps it for React.

/**
 * @param {() => Storage} getStorage called on every access, because touching `window.localStorage`
 *   itself can throw when storage is blocked
 */
export function createFlagStore (getStorage) {
  const listeners = new Set()
  const memory = new Map() // the value for this page view when storage is blocked or full

  return {
    /** @returns {boolean} */
    read (key) {
      try {
        const raw = getStorage().getItem(key)
        if (raw !== null) return raw === '1'
      } catch { /* storage blocked */ }
      return memory.get(key) ?? false
    },
    write (key, value) {
      memory.set(key, value)
      try { getStorage().setItem(key, value ? '1' : '0') } catch { /* storage blocked: memory still holds it */ }
      listeners.forEach(listener => listener())
    },
    /** @returns {() => void} unsubscribe */
    subscribe (listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
  }
}
