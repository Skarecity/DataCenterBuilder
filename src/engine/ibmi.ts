import type { Product } from '@/catalog/schema'
import type { Partition } from '@/model/environment'

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10 }

/** What the catalog says about IBM i on a small server: "at most four cores per partition", "capped at 4 cores, 64 GB". */
export function ibmiCap(p: Product | undefined, coresInstalled?: number): { each?: number; all?: number; gb?: number } {
  const rule = (p?.compat ?? []).find((x) => x.with === 'ibm-i')
  if (rule?.support !== 'limited') return {}
  const note = rule.note ?? '', n = (s: string | undefined) => (s ? WORDS[s.toLowerCase()] ?? (Number(s) || undefined) : undefined)
  const native = coresInstalled === 8 && /two 4-core modules/i.test(note), // the layout that runs IBM i without a Virtual I/O Server
    each = native ? undefined : n(/(?:at most|and) (\w+) cores (?:per|for each) partition/i.exec(note)?.[1] ?? /partitions of at most (\w+) cores/i.exec(note)?.[1]), all = n(/capped at (\w+) cores/i.exec(note)?.[1]), gb = Number(/capped at [^.]*?(\d+) GB/i.exec(note)?.[1] ?? 0)
  return { ...(each ? { each } : {}), ...(all ? { all } : {}), ...(gb ? { gb } : {}) }
}

/** Why the IBM i partitions among these cannot run together on this model, however large the box is. */
export function overCap(p: Product | undefined, parts: Partition[], coresInstalled?: number): { limit: string; use: string } | undefined {
  if (!parts.some((x) => x.osId === 'ibm-i')) return undefined
  const cap = ibmiCap(p, coresInstalled), ibmi = parts.filter((x) => x.osId === 'ibm-i'), sum = (k: 'cores' | 'memoryGB') => ibmi.reduce((n, x) => n + (x[k] ?? 0), 0)
  const cores = sum('cores'), gb = sum('memoryGB'), wide = ibmi.find((x) => (x.cores ?? 0) > (cap.each ?? Infinity))
  if (gb > (cap.gb ?? Infinity)) return { limit: `IBM i can use at most ${cap.gb} GB of memory on this model`, use: `${gb} GB` }
  if (cores > (cap.all ?? Infinity)) return { limit: `IBM i can use at most ${cap.all} cores on this model`, use: `${cores}` }
  return wide && { limit: `one IBM i partition can use at most ${cap.each} cores on this model`, use: `${wide.cores}` }
}
