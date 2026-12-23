import type { Product } from '@/catalog/schema'
import type { Draft } from '../draft'
import type { DPartition, DProtection } from '../types'

/** "PowerHA" is one name for two products, one for AIX and one for IBM i. The system it runs on tells which of them the client has. */
export function settleEditions(d: Draft) {
  for (const p of d.protections) p.productId = fitting(d, p.productId, p.origin, systemsOf(d, p))
  for (const x of d.software) {
    const on = x.on, near = on.kind === 'partition' ? [on.at] : on.kind === 'device' ? d.partitions.filter((p) => p.device === on.at) : d.partitions
    x.productId = fitting(d, x.productId, x.origin, systems(near)) ?? x.productId
  }
}

const systems = (parts: DPartition[]) => [...new Set(parts.filter((p) => p.kind !== 'vios').map((p) => p.osId).filter((x): x is string => !!x))]
/** The systems on both ends of a copy or cluster, or all there are when it names no machine. */
function systemsOf(d: Draft, p: DProtection): string[] {
  const own = systems(p.reach.partitions), ends = systems(d.partitions.filter((x) => x.device && (x.device === p.from || x.device === p.to)))
  return own.length ? own : ends.length ? ends : systems(d.partitions)
}
/** "PowerHA SystemMirror for i" without its last part. */
const family = (p: Product) => { const m = /^(?:IBM )?(.+) for (.+)$/.exec(p.name); return m ? { base: m[1]!, system: m[2]! } : undefined }
const runsOn = (p: Product, os: string[]) => p.compat.some((c) => os.includes(c.with) && c.support !== 'unsupported')

function fitting(d: Draft, id: string | undefined, said: string | undefined, os: string[]): string | undefined {
  const p = d.catalog.product(id), own = p && family(p)
  if (!p || !own || !os.length || runsOn(p, os) || new RegExp(`\\bfor ${own.system.replace(/[^\w ]/g, '.')}\\b`, 'i').test(said ?? '')) return id
  const others = [...d.catalog.products.values()].filter((x) => x !== p && x.vendor === p.vendor && x.category === p.category && family(x)?.base === own.base && runsOn(x, os))
  return others.length === 1 ? others[0]!.id : id
}
