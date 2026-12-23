import { num } from './text'
import type { Shape } from './shape'

/** Harmless repairs to an answer that is nearly right: numbers written as text, near-miss words, stray fields. Each one is reported. */

const SAME: Record<string, string> = {
  primary: 'production', main: 'production', prod: 'production', 'disaster-recovery': 'dr', 'disaster recovery': 'dr', secondary: 'dr', recovery: 'dr', 'high-availability': 'ha', colocation: 'colo', 'co-location': 'colo', owned: 'own', 'on-premises': 'own', 'on-prem': 'own',
  virtual: 'vm', 'virtual-machine': 'vm', partition: 'lpar', 'logical-partition': 'lpar', physical: 'bare-metal', dev: 'development', qa: 'test', uat: 'test', infra: 'infrastructure', 'mission-critical': 'mission', 'business-critical': 'business', critical: 'mission', high: 'mission', medium: 'business', low: 'support',
  ethernet: 'eth', 'fibre-channel': 'fc', 'fiber-channel': 'fc', 'dark-fiber': 'dark-fibre', mpls: 'wan', vpn: 'internet', management: 'mgmt', network: 'lan', storage: 'san', database: 'db', application: 'app',
  'global-mirror': 'async-mirror', 'metro-mirror': 'sync-mirror', hyperswap: 'active-active', async: 'async-mirror', sync: 'sync-mirror', 'safeguarded-copy': 'immutable-snapshot', snapshots: 'snapshot', tape: 'backup-tape', disk: 'backup-disk', cloud: 'backup-cloud', vtl: 'backup-vtl', replication: 'async-mirror', cluster: 'cluster-ha',
}
export interface Repairs { changed: string[]; dropped: { path: string; text: string }[] }

export function repair(v: unknown, s: Shape, path: string, out: Repairs): unknown {
  if (v === null || v === undefined || v === '') return undefined
  if (s.const !== undefined) return s.const
  if (s.enum) {
    const key = String(v).trim().toLowerCase(), dash = key.replace(/[\s_]+/g, '-'), fits = (x?: string) => (x !== undefined && s.enum!.includes(x) ? x : undefined)
    const good = fits(String(v)) ?? s.enum.find((x) => String(x).toLowerCase() === key) ?? fits(dash) ?? fits(SAME[key]) ?? fits(SAME[dash])
    if (good !== undefined) { if (good !== v) out.changed.push(`${path}: read "${String(v)}" as "${String(good)}"`); return good }
    if (s.default !== undefined) { out.dropped.push({ path, text: `${path}: "${String(v)}" is not a known value` }); return undefined }
    return v
  }
  if (s.type === 'array') {
    const list = Array.isArray(v) ? v : typeof v === 'object' && s.items?.type === 'object' && Object.values(v).every((x) => x && typeof x === 'object') ? Object.values(v) : [v]
    return list.map((x, i) => repair(x, s.items ?? {}, `${path}[${i + 1}]`, out)).filter((x) => x !== undefined)
  }
  if (s.properties) {
    if (typeof v !== 'object' || Array.isArray(v)) return v
    const made: Record<string, unknown> = {}, src = v as Record<string, unknown>
    for (const [k, x] of Object.entries(src)) {
      const own = s.properties[k] ? k : Object.keys(s.properties).find((p) => p.toLowerCase() === k.toLowerCase().replace(/[_\s-]/g, ''))
      if (!own) { if (x !== null && x !== '') out.dropped.push({ path: `${path}.${k}`, text: `${k}: ${typeof x === 'object' ? JSON.stringify(x) : String(x)}`.slice(0, 200) }); continue }
      const want = s.properties[own]!
      if (x === '' && want.type === 'string' && !want.minLength && s.required?.includes(own)) { made[own] = ''; continue } // blank, but it has to be there
      const y = repair(x, want, path ? `${path}.${own}` : own, out)
      if (y !== undefined) made[own] = y
    }
    return made
  }
  if (s.type === 'number' || s.type === 'integer') {
    let n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*~?\s*[\d.,]+\s*[A-Za-z%]*\s*$/.test(v) ? num(v) : undefined
    if (n === undefined) { out.dropped.push({ path, text: `${path}: "${String(v)}" is not a number` }); return undefined }
    if (typeof v !== 'number') out.changed.push(`${path}: read "${String(v)}" as ${n}`)
    if (s.type === 'integer') n = Math.round(n)
    if ((s.minimum !== undefined && n < s.minimum) || (s.exclusiveMinimum !== undefined && n <= s.exclusiveMinimum) || (s.maximum !== undefined && n > s.maximum)) { out.dropped.push({ path, text: `${path}: ${n} is out of range` }); return undefined }
    return n
  }
  if (s.type === 'boolean') { if (typeof v === 'boolean') return v; const t = /^(?:yes|true|y|1)$/i.test(String(v)) ? true : /^(?:no|false|n|0)$/i.test(String(v)) ? false : undefined; if (t === undefined) out.dropped.push({ path, text: `${path}: "${String(v)}" is neither yes nor no` }); return t }
  if (s.type === 'string') return typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)
  return v
}
