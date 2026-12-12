import { indexKey, matchingNames, nameOrder } from './nameMatches';

/** A compact, build-time index for navigation only. Product evidence loads separately. */
declare const __FDA_NAMES__: { orange: string[]; purple: string[] };

const orange = new Set(__FDA_NAMES__.orange);
const purple = new Set(__FDA_NAMES__.purple);
const names = Array.from(new Set([...orange, ...purple])).sort(nameOrder);

export const nameSources = (name: string) => {
  const key = indexKey(name);
  return { orange: orange.has(key), purple: purple.has(key) };
};

export const drugSuggestions = (query: string, limit = 6) => matchingNames(names, query, limit);
