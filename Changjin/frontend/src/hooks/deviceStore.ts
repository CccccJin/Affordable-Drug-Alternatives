import { useSyncExternalStore } from 'react';

/** A browser preference or list shared by all views and tabs on this device. */
export function deviceStore<T>(key: string, parse: (raw: unknown) => T) {
  const listeners = new Set<() => void>();
  let serialized: string | null | undefined;
  let snapshot = { value: parse(null), temporary: false };

  function sync() {
    let raw: string | null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      if (!snapshot.temporary) snapshot = { ...snapshot, temporary: true };
      return;
    }
    if (raw === serialized) return;
    serialized = raw;
    let stored: unknown = null;
    try {
      if (raw !== null) stored = JSON.parse(raw);
    } catch {
      // An interrupted write or obsolete format must not prevent rendering.
    }
    snapshot = { value: parse(stored), temporary: false };
  }

  function changed(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    sync();
    listeners.forEach(listener => listener());
  }

  function subscribe(listener: () => void) {
    if (!listeners.size) {
      window.addEventListener('storage', changed);
      sync();
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) window.removeEventListener('storage', changed);
    };
  }

  function update(change: (value: T) => T) {
    // The user may have cleared the list in another tab while this view
    // was unmounted. Never merge the new entry into that stale copy.
    sync();
    const value = change(snapshot.value);
    try {
      const raw = JSON.stringify(value);
      localStorage.setItem(key, raw);
      serialized = raw;
      snapshot = { value, temporary: false };
    } catch {
      snapshot = { value, temporary: true };
    }
    listeners.forEach(listener => listener());
  }

  sync();
  const useSnapshot = () => useSyncExternalStore(subscribe, () => snapshot);
  function read() {
    sync();
    return snapshot.value;
  }
  return { update, useSnapshot, read };
}
