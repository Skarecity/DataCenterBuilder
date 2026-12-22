import { Device, Environment, Link, Partition, Protection, Site, Workload } from './environment'

export type Kind = 'sites' | 'devices' | 'partitions' | 'workloads' | 'links' | 'protections'

/** An id nobody else uses, readable enough to recognise in a saved file. */
export function newId(env: Environment, name: string): string {
  const used = new Set([env.sites, env.racks, env.devices, env.partitions, env.workloads, env.links, env.protections, env.software].flat().map((x) => x.id))
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}

/** Removes something and everything that cannot exist without it, so nothing is left pointing at a hole. */
export function remove(env: Environment, kind: Kind, id: string): Environment {
  const gone = {
    sites: new Set(kind === 'sites' ? [id] : []), devices: new Set(kind === 'devices' ? [id] : []), partitions: new Set(kind === 'partitions' ? [id] : []),
  }
  for (const d of env.devices) if (gone.sites.has(d.siteId)) gone.devices.add(d.id)
  for (const p of env.partitions) if (gone.devices.has(p.deviceId)) gone.partitions.add(p.id)
  const partitions = env.partitions.filter((p) => !gone.partitions.has(p.id)).map((p) => ({ ...p, storage: p.storage.filter((s) => !gone.devices.has(s.deviceId)) }))
  const workloads = env.workloads.filter((w) => !(kind === 'workloads' && w.id === id)).map((w) => ({ ...w, members: w.members.filter((m) => !gone.partitions.has(m.partitionId)) })).filter((w) => w.members.length)
  const protections = env.protections.filter((p) => {
    if (kind === 'protections' && p.id === id) return false
    if ([p.fromDeviceId, p.toDeviceId].some((d) => d && gone.devices.has(d)) || (p.toSiteId && gone.sites.has(p.toSiteId))) return false
    const scoped = p.scope.partitionIds.length + p.scope.deviceIds.length
    const left = p.scope.partitionIds.filter((x) => !gone.partitions.has(x)).length + p.scope.deviceIds.filter((x) => !gone.devices.has(x)).length
    return !scoped || left > 0
  }).map((p) => ({ ...p, scope: { partitionIds: p.scope.partitionIds.filter((x) => !gone.partitions.has(x)), deviceIds: p.scope.deviceIds.filter((x) => !gone.devices.has(x)) } }))
  return {
    ...env, partitions, workloads, protections,
    sites: env.sites.filter((s) => !gone.sites.has(s.id)), racks: env.racks.filter((r) => !gone.sites.has(r.siteId)), devices: env.devices.filter((d) => !gone.devices.has(d.id)),
    links: env.links.filter((l) => !(kind === 'links' && l.id === id) && !gone.devices.has(l.a) && !gone.devices.has(l.b)),
    software: env.software.filter((s) => !(s.on.kind === 'site' && gone.sites.has(s.on.id ?? '')) && !(s.on.kind === 'device' && gone.devices.has(s.on.id ?? '')) && !(s.on.kind === 'partition' && gone.partitions.has(s.on.id ?? ''))),
  }
}

/** The names an assumption about a field goes by: `toDeviceId` is recorded as "to", `speedGb` as "speed". */
const ALSO: Record<string, string> = { a: 'from', b: 'to', label: 'product', osVersion: 'version', deviceId: 'host' }
const namesOf = (f: string) => {
  const short = f.replace(/(Id|Gb|GB|TB|Km|Ms|Min|Days)$/, '')
  return [f, short, short.replace(/^(to|from)Device$/, '$1'), ALSO[f] ?? f].map((x) => x.toLowerCase())
}

/** Replaces one item. What the user sets by hand is no longer an assumption; everything else that was guessed still is. */
export function patch(env: Environment, kind: Kind, id: string, change: object): Environment {
  const list = (env[kind] as { id: string; assumed: { field: string }[]; config?: Record<string, unknown> }[]).map((x) => {
    if (x.id !== id) return x
    const config = 'config' in change ? (change.config as Record<string, unknown>) : undefined
    const set = new Set([...Object.keys(change), ...Object.keys(config ?? {}).filter((k) => config![k] !== x.config?.[k])].flatMap(namesOf))
    return { ...x, ...change, assumed: x.assumed.filter((a) => !set.has(a.field.toLowerCase())) }
  })
  const next = { ...env, [kind]: list } as Environment
  if (kind === 'devices' && 'siteId' in change) { // moving to another site means leaving the rack
    const d = next.devices.find((x) => x.id === id)!
    if (d.rackId && next.racks.find((r) => r.id === d.rackId)?.siteId !== d.siteId) return patch(next, 'devices', id, { rackId: undefined, u: undefined })
  }
  return next
}

const SHAPE = { sites: Site, devices: Device, partitions: Partition, workloads: Workload, links: Link, protections: Protection }
/** Amounts the schema leaves open, that still cannot be less than nothing. */
const AMOUNTS = ['cores', 'virtualProcessors', 'memoryGB', 'usableTB', 'coresInstalled', 'coresActive', 'usedTB', 'effectiveTB']
/** Why an item cannot be kept as it stands, said to the person who typed it. Null when it is fine. */
export function problem(kind: Kind, item: object): string | null {
  const amounts = [item, (item as { config?: object }).config ?? {}, ...((item as { storage?: object[] }).storage ?? [])] as Record<string, unknown>[]
  if (amounts.some((o) => AMOUNTS.some((k) => typeof o[k] === 'number' && o[k] < 0))) return 'Has to be 0 or more.'
  const issues = SHAPE[kind].safeParse(item).error?.issues
  if (!issues?.length) return null
  if (issues.some((i) => i.code === 'invalid_type')) return issues.some((i) => 'format' in i && i.format === 'safeint') || issues.some((i) => 'expected' in i && i.expected === 'int') ? 'Has to be a whole number.' : 'That does not fit here.'
  const i = issues[0]!
  return i.code === 'too_small' ? (i.inclusive ? `Has to be ${i.minimum} or more.` : `Has to be more than ${i.minimum}.`) : i.code === 'too_big' ? `Has to be ${i.maximum} or less.` : 'That does not fit here.'
}

const blank: Record<Kind, (env: Environment, id: string) => object | null> = {
  sites: (e, id) => Site.parse({ id, name: e.sites.length ? `Site ${e.sites.length + 1}` : 'Production', role: e.sites.length ? 'dr' : 'production' }),
  devices: (e, id) => (e.sites[0] ? Device.parse({ id, name: 'New machine', siteId: e.sites[0].id }) : null),
  partitions: (e, id) => (e.devices[0] ? Partition.parse({ id, name: 'NEWLPAR', deviceId: e.devices[0].id, kind: 'lpar' }) : null),
  workloads: (e, id) => (e.partitions[0] ? Workload.parse({ id, name: 'New application', members: [{ partitionId: e.partitions[0].id }] }) : null),
  links: (e, id) => (e.devices[1] ? Link.parse({ id, a: e.devices[0]!.id, b: e.devices[1].id, kind: 'eth', purpose: 'lan' }) : null),
  protections: (e, id) => (e.devices[0] ? Protection.parse({ id, name: 'New protection', kind: 'snapshot', scope: {} }) : null),
}
export function add(env: Environment, kind: Kind): { env: Environment; id: string } | null {
  const id = newId(env, kind.slice(0, -1))
  const item = blank[kind](env, id)
  return item ? { env: { ...env, [kind]: [...env[kind], item] } as Environment, id } : null
}
export const emptyEnvironment = (): Environment => Environment.parse({ schema: 1, name: 'New client', sites: [{ id: 'production', name: 'Production', role: 'production' }] })
