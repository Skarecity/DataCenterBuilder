/**
 * Finds a machine, site or system by its id without walking the whole list. Large clients have hundreds of each, and the
 * drills ask millions of times. Lists are replaced when something changes, never edited, so each keeps its own index.
 */
const indexes = new WeakMap<readonly { id: string }[], Map<string, number>>()

export function byId<T extends { id: string }>(list: readonly T[], id: string | undefined): T | undefined {
  if (id === undefined) return undefined
  let index = indexes.get(list)
  if (!index) { index = new Map(); for (let i = list.length - 1; i >= 0; i--) index.set(list[i]!.id, i); indexes.set(list, index) }
  const at = index.get(id), hit = at === undefined ? undefined : list[at]
  return hit?.id === id ? hit : list.find((x) => x.id === id)
}
