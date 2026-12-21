// storedFlag.js — boolean settings kept in a Storage (localStorage), shared by everyone who
// reads the same key. Framework-free: the hook in hooks/useStoredFlag.js wraps it for React.

/**
 * @param {() => Storage} getStorage called on every access, because touching `window.localStorage`
 *   itself can throw when storage is blocked
 */
export function createFlagStore (getStorage) {
  const listeners = new Set()
  const memory = new Map() // what was last written, for keys whose write to storage failed
  const unsaved = new Set() // keys whose last write failed: storage is out of date for them

  return {
    /** @returns {boolean} */
    read (key) {
      if (unsaved.has(key)) return memory.get(key) ?? false
      try {
        return getStorage().getItem(key) === '1' // working storage is the truth, even after it was cleared
      } catch {
        return memory.get(key) ?? false // storage blocked: the value held for this page view
      }
    },
    write (key, value) {
      memory.set(key, value)
      try {
        getStorage().setItem(key, value ? '1' : '0')
        unsaved.delete(key)
      } catch {
        unsaved.add(key) // quota or blocked: keep the value for this page view
      }
      listeners.forEach(listener => listener())
    },
    /** @returns {() => void} unsubscribe */
    subscribe (listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
  }
}
