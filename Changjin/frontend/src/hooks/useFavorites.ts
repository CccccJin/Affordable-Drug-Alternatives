import { useSyncExternalStore } from 'react';

const key = 'chemical-search-favorites';
const listeners = new Set<() => void>();
const read = (): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && /^CHEMBL\d+$/.test(id)) : [];
  } catch {
    return [];
  }
};
let ids = read();
const notify = () => listeners.forEach(listener => listener());
const changed = (event: StorageEvent) => {
  if (event.key === key || event.key === null) {
    ids = read();
    notify();
  }
};

const subscribe = (listener: () => void) => {
  if (!listeners.size) window.addEventListener('storage', changed);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', changed);
  };
};

export const toggleFavorite = (id: string) => {
  ids = ids.includes(id) ? ids.filter(item => item !== id) : [id, ...ids];
  try {
    localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Private browsing can make storage unavailable. Keep this session usable.
  }
  notify();
};

export const useFavorites = () => useSyncExternalStore(subscribe, () => ids);
