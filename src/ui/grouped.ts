export interface Told { on: string; field: string; value: string; why: string }

/** The same assumption about sixteen machines is one thing to check, not sixteen. */
export function grouped(items: Told[]): Told[] {
  const by = new Map<string, Told & { names: string[] }>()
  for (const x of items) { const k = `${x.field}|${x.value}|${x.why}`, had = by.get(k); if (had) had.names.push(x.on); else by.set(k, { ...x, names: [x.on] }) }
  const sentence = (s: string) => `${/^[a-z]+[A-Z]/.test(s) ? s.charAt(0) : s.charAt(0).toUpperCase()}${s.slice(1).replace(/\.$/, '')}.` // vSphere keeps its small letter
  return [...by.values()].map(({ names, ...x }) => ({ ...x, on: names.length <= 3 ? names.join(' and ').replace(/ and (?=.* and )/g, ', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`, why: sentence(x.why) }))
}
