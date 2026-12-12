import { deviceStore } from './deviceStore';

const favorites = deviceStore('chemical-search-favorites', raw => {
  const ids = Array.isArray(raw)
    ? raw.filter((id): id is string => typeof id === 'string' && /^CHEMBL\d+$/.test(id))
    : [];
  return [...new Set(ids)];
});

export const toggleFavorite = (id: string) =>
  favorites.update(ids => (ids.includes(id) ? ids.filter(item => item !== id) : [id, ...ids]));

export const useFavorites = () => favorites.useSnapshot().value;
export const useFavoriteStorage = favorites.useSnapshot;
