import { splitStrength } from './strengthQuery.ts';

/** Keys used by the regulatory indexes. Structure strings must keep their case. */
export const indexKey = (name: string) => name.trim().toUpperCase().replace(/\s+/g, ' ');

export const nameOrder = (a: string, b: string) => a.length - b.length || a.localeCompare(b);

/** One insertion, deletion, substitution or adjacent transposition in a plain word. */
function spellingNeighbor(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1 || !/^[A-Z]{5,40}$/.test(b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  if (b.length < a.length) return a.slice(i + 1) === b.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && b[i] === a[i + 1] && a.slice(i + 2) === b.slice(i + 2))
  );
}

/** Names are already sorted. Spelling checks are only for a submitted no-match,
 * never used to retrieve products, silently change the query or remove a dose. */
export function matchingNames(
  names: string[],
  query: string,
  limit: number,
  checkSpelling = false
) {
  const key = indexKey(query);
  if (key.length < 2 || limit < 1) return [];
  const prefix = names.filter(name => name.startsWith(key));
  const matches =
    prefix.length >= limit
      ? prefix
      : prefix.concat(names.filter(name => name.includes(key) && !name.startsWith(key)));
  if (matches.length || !checkSpelling || !/^[A-Z]{5,40}$/.test(key))
    return matches.slice(0, limit);
  return names.filter(name => spellingNeighbor(key, name)).slice(0, limit);
}

/** Display only. Keep all presentations and the original order within each set. */
export function namedFirst<T extends { tradeName: string }>(rows: T[], query = '') {
  const full = indexKey(query);
  if (!full) return rows;
  const target = rows.some(row => indexKey(row.tradeName) === full)
    ? full
    : splitStrength(full)?.name ?? full;
  const selected: T[] = [];
  const rest: T[] = [];
  for (const row of rows) {
    (indexKey(row.tradeName) === target ? selected : rest).push(row);
  }
  return [...selected, ...rest];
}
