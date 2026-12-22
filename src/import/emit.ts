import { checkReferences, Environment, type EnvironmentInput } from '@/model/environment'
import type { Draft } from './draft'
import type { DObject, ImportResult } from './types'
import { cap, listing, quote } from './text'

/** Turns the draft into a finished environment: ids, references and the words for the review panel. */

/** The same rule as `newId` in the editor, with a set so that thousands of machines stay quick. */
function allocator() {
  const taken = new Set<string>()
  return (name: string) => {
    const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    taken.add(id)
    return id
  }
}
const drop = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]; return o }
const whole = (n: number | undefined) => (n === undefined ? undefined : Math.max(1, Math.round(n)))

export function emit(d: Draft): Pick<ImportResult, 'env' | 'understood' | 'assumed'> {
  const order = ['production', 'ha', 'dr', 'backup', 'branch', 'cloud']
  d.sites.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
  const next = allocator(), seen = new Map<DObject, string>()
  const id = (o: DObject): string => seen.get(o)!
  const give = (o: DObject, name: string) => seen.set(o, next(name))
  for (const s of d.sites) give(s, s.name)
  for (const r of d.racks) give(r, r.name)
  for (const x of d.devices) give(x, x.name)
  for (const p of d.partitions) give(p, p.name)
  for (const w of d.workloads) give(w, w.name)
  for (const l of d.links) give(l, `${l.a.name} ${l.b.name}`)
  for (const p of d.protections) give(p, p.name)
  for (const s of d.software) give(s, s.label ?? d.catalog.product(s.productId)?.id ?? 'software')
  const about = (o: DObject) => ({ origin: o.origin ? quote(o.origin, 240) : undefined, assumed: o.assumed })

  const input: EnvironmentInput = {
    schema: 1, name: d.clientName ?? 'New client', industry: d.industry, notes: d.notes.length ? d.notes.join('\n') : undefined,
    sites: d.sites.map((s) => drop({ id: id(s), name: s.name, role: s.role, kind: s.kind, providerId: s.providerId, region: s.region, location: s.location, distanceKm: s.distanceKm, powerFeeds: s.powerFeeds, ups: s.ups, generator: s.generator, ...about(s) })),
    racks: d.racks.map((r) => drop({ id: id(r), siteId: id(r.site), name: r.name, units: r.units, ...about(r) })),
    devices: d.devices.map((x) => drop({
      id: id(x), name: x.name, siteId: id(x.site!), productId: x.productId, label: x.productId ? undefined : x.label ?? x.name, category: x.productId ? undefined : x.category, rackId: x.rack && x.rack.site === x.site ? id(x.rack) : undefined, u: x.rack && x.rack.site === x.site ? x.u : undefined, role: x.role,
      config: drop({ ...x.config, powerFeeds: x.config.powerFeeds === undefined ? undefined : Math.min(2, Math.max(1, x.config.powerFeeds)) }), ...about(x),
    })),
    partitions: d.partitions.map((p) => drop({
      id: id(p), name: p.name, deviceId: id(p.device!), kind: p.kind, osId: p.osId, osVersion: p.osVersion, cores: p.cores, virtualProcessors: p.virtualProcessors, memoryGB: p.memoryGB, mode: p.mode, purpose: p.purpose,
      storage: p.storage.map((s) => drop({ deviceId: id(s.device), via: s.via, usableTB: s.usableTB })), ...about(p),
    })),
    workloads: d.workloads.filter((w) => w.members.length).map((w) => drop({ id: id(w), name: w.name, productId: w.productId, criticality: w.criticality, members: w.members.map((m) => ({ partitionId: id(m.partition), tier: m.tier })), rpoTargetMin: w.rpoTargetMin, rtoTargetMin: w.rtoTargetMin, ...about(w) })),
    links: d.links.map((l) => drop({ id: id(l), a: id(l.a), b: id(l.b), kind: l.kind, purpose: l.purpose, count: whole(l.count), speedGb: l.speedGb, fabric: l.fabric, distanceKm: l.distanceKm, rttMs: l.rttMs, encrypted: l.encrypted, ...about(l) })),
    protections: d.protections.map((p) => drop({
      id: id(p), name: p.name, kind: p.kind, productId: p.productId, scope: { partitionIds: p.reach.partitions.map(id), deviceIds: p.reach.devices.map(id) }, fromDeviceId: p.from && id(p.from), toDeviceId: p.to && id(p.to), toSiteId: p.toSite && id(p.toSite),
      rpoMin: p.rpoMin, everyMin: p.everyMin, offsiteEveryMin: p.offsiteEveryMin, retentionDays: p.retentionDays, immutable: p.immutable, offline: p.offline, automated: p.automated, lastTested: p.lastTested, testTookMin: p.testTookMin, ...about(p),
    })),
    software: d.software.map((s) => drop({ id: id(s), productId: s.productId, label: s.productId ? undefined : s.label, version: s.version, on: 'at' in s.on ? { kind: s.on.kind, id: id(s.on.at) } : { kind: s.on.kind }, ...about(s) })),
  }
  const env = Environment.parse(input), broken = checkReferences(env)
  if (broken.length) throw new Error(`The paste could not be turned into a consistent picture: ${broken[0]}.`)

  // the same guess about several things reads as one line
  const groups = new Map<string, { names: string[]; first: string; field: string; value: string; why: string }>()
  for (const list of [d.sites, d.racks, d.devices, d.partitions, d.workloads, d.links, d.protections, d.software] as DObject[][]) for (const o of list) {
    if (o.what === 'workload' && !o.members.length) continue
    for (const a of o.assumed) {
      const name = 'name' in o ? o.name : o.what === 'link' ? [o.a.name, o.b.name].find((n) => a.value.startsWith(n)) ?? `The link from ${o.a.name} to ${o.b.name}` : 'Software'
      const own = a.value.replace(name, '*'), why = a.why.replace(/\.$/, ''), row = a.field === 'name' && /\d/.test(a.value), key = `${o.what}|${a.field}|${row ? a.value.replace(/\d+/g, '#') : own}|${why.replace(name, '*')}`, g = groups.get(key)
      if (g && (a.field !== 'name' || row)) { if (!g.names.includes(name)) g.names.push(name) } else groups.set(g ? `${key}|${name}` : key, { names: [name], first: id(o), field: a.field, value: a.value, why })
    }
  }
  const assumed: ImportResult['assumed'] = [...groups.values()].map((g) => ({ objectId: g.first, text: wording(g.names, g.field, g.value, g.why) }))
  const live = new Set<DObject>(([d.sites, d.racks, d.devices, d.partitions, d.workloads.filter((w) => w.members.length), d.links, d.protections, d.software] as DObject[][]).flat())
  return { env, understood: d.understood.map((u) => ({ line: u.line, text: u.text, as: u.as, objectIds: [...new Set(u.objects.filter((o) => live.has(o)).map(id))] })).sort((a, b) => a.line - b.line), assumed }
}

function wording(names: string[], field: string, value: string, why: string): string {
  const who = names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : listing(names)
  if (field === 'name' && names.length > 1) return `${names.length > 3 ? `"${names[0]}" to "${names.at(-1)}"` : listing(names.map((n) => `"${n}"`))} are names given here, because ${why}.`
  if (field === 'name') return `${/^one /.test(value) ? cap(value) : `"${value}"`} is a name given here, because ${why}.`.replace(/^(One [^"]*?) is a name given here/, '$1 was added')
  if (field === 'site') return `${who} ${names.length > 1 ? 'are' : 'is'} placed at ${value}, because ${why}.`
  if (names.length > 1 && value.startsWith(names[0]!)) { const rest = value.slice(names[0]!.length).trim(); return `${who}${rest.startsWith('is ') ? ` are ${rest.slice(3)}` : `: ${rest}`}, because ${why}.` }
  if (names.length > 1 && value.startsWith('keeps its data')) return `${who}: these keep their data${value.slice('keeps its data'.length)}, because ${why}.`
  if (names.length > 1 && value.startsWith('reaches ')) return `${who}: these reach ${value.slice(8)}, because ${why}.`
  return value.startsWith(who) ? `${value}, because ${why}.` : `${who}: ${value}, because ${why}.`
}
