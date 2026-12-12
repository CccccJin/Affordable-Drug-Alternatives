/** A compact, build-time index for navigation only. Product evidence loads separately. */
declare const __FDA_NAMES__: { orange: string[]; purple: string[] };

const orange = new Set(__FDA_NAMES__.orange);
const purple = new Set(__FDA_NAMES__.purple);

export const indexKey = (name: string) => name.trim().toUpperCase().replace(/\s+/g, ' ');

export const nameSources = (name: string) => {
  const key = indexKey(name);
  return { orange: orange.has(key), purple: purple.has(key) };
};

const names = Array.from(new Set([...orange, ...purple])).sort(
  (left, right) => left.length - right.length || left.localeCompare(right)
);

/** A suggestion becomes a lookup only after an explicit selection. */
export const drugSuggestions = (query: string, limit = 6): string[] => {
  const key = indexKey(query);
  if (key.length < 2) return [];
  const prefix = names.filter(name => name.startsWith(key));
  const matches =
    prefix.length >= limit
      ? prefix
      : prefix.concat(names.filter(name => name.includes(key) && !name.startsWith(key)));
  return matches.slice(0, limit);
};
