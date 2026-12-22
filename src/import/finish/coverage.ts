import type { Draft } from '../draft'
import { appName, placeApp, standIn, tierOf, type AppMention } from '../notes/apps'
import { familyOf, type Family } from '../notes/techniques'
import { squash } from '../text'
import type { DDevice, DPartition, DProtection, DSite } from '../types'
import { volumeFits } from './cabling'

/** Ties applications to partitions, and copies to what they cover. */

const running = (d: Draft) => d.partitions.filter((p) => p.kind !== 'vios')

/** Whether the library says a product runs on this partition's operating system. */
function suits(a: AppMention, p: DPartition): number {
  const c = a.product?.compat.find((x) => x.with === p.osId)
  return c ? (c.support === 'unsupported' ? -5 : 3) : 0
}
export function placeApps(d: Draft) {
  for (const { app: a, on, line, origin } of d.unplaced) {
    const w = a.kind === 'app' ? d.workload(a.name, a.product?.id, a.candidates) : undefined
    if (w?.members.length) continue
    if (a.kind !== 'app' && d.software.some((s) => s.on.kind === 'partition' && (a.product ? s.productId === a.product.id : s.label === a.name))) continue
    const pool = running(d).filter((p) => (on ? p.device === on : true) && p.purpose !== 'infrastructure'), key = keysOf(a)
    const score = (p: DPartition) => suits(a, p) + (key.some((k) => squash(p.name).includes(k)) ? 4 : 0) + (p.purpose === 'production' || !p.purpose ? 1 : -1) + (d.workloads.some((x) => x.members.some((m) => m.partition === p)) ? -0.5 : 0)
    const named = pool.filter((p) => key.some((k) => squash(p.name).includes(k)))
    if (named.length) { // several partitions carry its name, so each does part of the job
      for (const p of named) placeApp(d, { ...a, tier: tierOf(p.name) }, [p], line, origin)
      if (w) d.assume(w, 'members', `runs on ${named.length > 4 ? `${named.length} partitions` : named.map((p) => p.name).join(', ')}`, 'the names match')
      continue
    }
    const ranked = pool.map((p) => ({ p, n: score(p) })).sort((x, y) => y.n - x.n), top = ranked[0], server = on ?? pickServer(d, a)
    const target = top && top.n > 0 ? top.p : !pool.length && server ? standIn(d, server, line, origin) : undefined
    if (!target) { d.ask(3, `Which server or partition runs ${a.name}?`); d.adrift.push({ name: a.name, line: line.n, origin }); continue }
    placeApp(d, a, [target], line, origin)
    const sure = pool.length === 1 || !!on
    if (w) d.assume(w, 'members', `runs on ${target.name}`, pool.length === 1 ? 'it is the only partition described' : on ? `it is on ${on.name}` : 'it is the likeliest place, given the operating system')
    if (!sure && ranked.filter((r) => r.n === top!.n).length > 1) d.ask(4, `Which partition runs ${a.name}? It is shown on ${target.name} for now.`)
  }
  joinByName(d)
  databases(d)
}
const keysOf = (a: AppMention) => (a.product ? [a.text, ...a.product.aliases] : [a.name, a.text]).map((x) => squash(x)).filter((x) => x.length > 2 && x.length < 9 && !/^\d/.test(x))
function pickServer(d: Draft, a: AppMention): DDevice | undefined {
  const servers = d.devices.filter((x) => d.is(x, 'server', 'mainframe') && x.site?.role === 'production'), arch = (x: DDevice) => d.archOf(x)
  const names = (a.product?.compat ?? []).filter((c) => c.support !== 'unsupported').map((c) => d.catalog.nameOf(c.with)).join(' ')
  const want = /\bIBM i\b|\bAIX\b/.test(names) ? 'power' : /windows/i.test(names) ? 'x86' : undefined
  return servers.find((x) => want && arch(x) === want) ?? (servers.length === 1 ? servers[0] : undefined)
}

/** JDEWEB01 is part of JD Edwards, whether or not the notes say so. */
function joinByName(d: Draft) {
  for (const w of d.workloads) {
    const p = d.catalog.product(w.productId), keys = [...new Set([w.name, ...(p?.aliases ?? [])].map(squash))].filter((k) => k.length > 2 && k.length < 7 && /^[a-z]/.test(k))
    if (!keys.length) continue
    const more = running(d).filter((x) => x.named && !w.members.some((m) => m.partition === x) && keys.some((k) => squash(x.name).startsWith(k) || new RegExp(`[-_]${k}`, 'i').test(x.name)))
    if (!more.length || more.length > 40) continue
    const live = more.filter((x) => !x.purpose || x.purpose === 'production')
    for (const x of live) d.join(w, x, tierOf(x.name))
    if (live.length) d.assume(w, 'members', `also uses ${live.length > 4 ? `${live.length} partitions named after it` : live.map((x) => x.name).join(', ')}`, 'the names match')
  }
}
/** A database nobody tied to an application is still something the business depends on. */
function databases(d: Draft) {
  // S/4HANA needs HANA: when one application here needs a database that nothing else claims, the two belong together
  for (const w of d.workloads) {
    const needs = new Set(d.catalog.product(w.productId)?.compat.filter((c) => c.support === 'supported').map((c) => c.with))
    if (!needs.size || w.members.some((m) => m.tier === 'db' || m.tier === 'all')) continue
    const free = d.software.flatMap((s) => (s.on.kind === 'partition' && s.productId && needs.has(s.productId) && d.catalog.product(s.productId)?.category === 'database' ? [{ p: s.on.at, id: s.productId }] : [])).filter(({ p }) => (!p.purpose || p.purpose === 'production') && !d.workloads.some((x) => x.members.some((m) => m.partition === p)))
    if (!free.length || d.workloads.some((x) => x !== w && x.members.length && !x.members.some((m) => m.tier === 'db' || m.tier === 'all') && d.catalog.product(x.productId)?.compat.some((c) => c.with === free[0]!.id && c.support === 'supported'))) continue
    for (const { p } of free) d.join(w, p, 'db')
    d.assume(w, 'members', `keeps its data on ${free.map(({ p }) => p.name).join(', ')}`, `it works with ${d.catalog.nameOf(free[0]!.id)}, and no other application claims that database`)
  }
  for (const s of d.software) {
    const p = d.catalog.product(s.productId)
    if (s.on.kind !== 'partition' || (p ? p.category !== 'database' : !/sql server|database/i.test(s.label ?? ''))) continue
    const at = s.on.at
    if (d.workloads.some((w) => w.members.some((m) => m.partition === at)) || at.purpose === 'ha' || at.purpose === 'dr') continue
    const w = d.workload(p ? appName(p) : s.label!, p?.id)
    w.origin ??= s.origin; w.line ??= s.line
    d.join(w, at, 'db')
  }
}

const FAMILY_ARCH: Record<Family, 'power' | 'x86' | 'z' | undefined> = { i: 'power', aix: 'power', linux: undefined, windows: 'x86', z: 'z' }

export function settleCopies(d: Draft, main: DSite) {
  volumeCopies(d)
  for (const p of d.protections) {
    const home = p.reach.site && p.reach.site.role !== 'dr' ? p.reach.site : main
    scope(d, p, home)
    aim(d, p, home)
  }
}

/** Array listings count the snapshots on each volume, which shows that copies are taken but not how often. */
function volumeCopies(d: Draft) {
  for (const array of new Set(d.volumes.map((v) => v.array))) {
    const vols = d.volumes.filter((v) => v.array === array && !v.receiving)
    for (const [kind, key, name] of [['immutable-snapshot', 'safeguarded', 'Safeguarded snapshots'], ['snapshot', 'snapshots', 'Snapshots']] as const) {
      const with_ = vols.filter((v) => (v[key] ?? 0) > (key === 'snapshots' ? v.safeguarded ?? 0 : 0))
      if (!with_.length || d.protections.some((p) => p.kind === kind)) continue
      const p = d.protect({ name, kind, from: array, reach: d.reach(), immutable: kind === 'immutable-snapshot', origin: `${with_.length} volumes on ${array.name} have snapshots`, line: with_[0]!.line })
      d.copying.set(p, with_.map((v) => v.name))
      d.ask(5, `${array.name} holds snapshots. How often are they taken, how long are they kept, and can an administrator delete them?`)
    }
  }
}

function scope(d: Draft, p: DProtection, home: DSite) {
  const r = p.reach, parts = running(d).filter((x) => x.device?.site === home || x.device?.site?.kind === 'cloud'), local = parts.filter((x) => x.device?.site === home)
  const names = d.copying.get(p)
  if (names) { // the array knows volumes, not servers, so names have to match
    const vols = d.volumes.filter((v) => names.includes(v.name) || (v.group && names.includes(`group:${v.group}`))).map((v) => v.name).concat(names.filter((n) => !n.startsWith('group:')))
    r.partitions = running(d).filter((x) => vols.some((v) => volumeFits(v, x, d.partitions)))
    if (!r.partitions.length) { r.devices = p.from ? [p.from] : []; d.assume(p, 'scope', `everything on ${p.from?.name ?? 'the array'}`, 'the volume names do not match any server name'); d.ask(4, `Which servers do the copied volumes on ${p.from?.name ?? 'the array'} belong to?`) } else d.assume(p, 'scope', r.partitions.map((x) => x.name).join(', '), 'the volume names match')
    return
  }
  if (r.partitions.length) return
  const found = new Set<DPartition>()
  for (const w of r.workloads) for (const m of w.members) if (p.kind !== 'db-replication' && p.kind !== 'db-active-active' ? true : m.tier === 'db' || m.tier === 'all') found.add(m.partition)
  for (const f of r.os) for (const x of local) if (familyOf(d, x) === f) found.add(x)
  if (r.vms) for (const x of local) if (x.kind === 'vm') found.add(x)
  const asked = r.workloads.length || r.os.size || r.vms
  if (asked && found.size) { r.partitions = [...found].filter((x) => r.said || x.purpose !== 'test' && x.purpose !== 'development' || /^backup/.test(p.kind)); if (!r.partitions.length) r.partitions = [...found]; if (!r.said) d.assume(p, 'scope', brief(r.partitions), `that is what ${p.name.replace(/ to .*/, '')} works on`); return }
  if (asked) { // the machines are known but not what runs in them
    const arch: (string | undefined)[] = r.vms ? ['x86'] : [...r.os].map((f) => FAMILY_ARCH[f])
    r.devices = d.devices.filter((x) => x.site === home && d.is(x, 'server', 'mainframe') && (arch.includes(undefined) || arch.includes(d.archOf(x))))
    if (r.devices.length) return
  }
  const onArrays = p.from && d.is(p.from, 'storage-array', 'storage-virtualizer')
  d.assume(p, 'scope', onArrays ? `everything on ${p.from!.name}` : `everything at ${home.name}`, 'the text does not say what is covered')
  if (/^backup/.test(p.kind) && new Set(local.map((x) => familyOf(d, x))).size > 1) d.ask(3, `Does ${/^[A-Z]{2}/.test(p.name) ? p.name : p.name.charAt(0).toLowerCase() + p.name.slice(1)} cover everything, or only some of the servers?`)
}
const brief = (ps: DPartition[]) => (ps.length > 6 ? `${ps.length} partitions` : ps.map((x) => x.name).join(', '))

const ARRAY = ['storage-array', 'storage-virtualizer'] as const
function aim(d: Draft, p: DProtection, home: DSite) {
  const first = p.reach.partitions[0], here = (...c: string[]) => d.devices.filter((x) => x.site === (p.from?.site ?? home) && d.is(x, ...c))
  const other = d.sites.find((s) => s !== home && (s.role === 'dr' || s.role === 'ha')) ?? d.sites.filter((s) => s !== home && s.kind !== 'cloud')[0]
  if (!p.to && d.copying.has(p) && p.from) { // the policy names no second array, but a partner may
    const ha = p.kind === 'active-active', partners = d.links.filter((l) => l.purpose === 'replication' && (l.a === p.from || l.b === p.from)).map((l) => (l.a === p.from ? l.b : l.a)), fit = partners.length > 1 ? partners.filter((x) => /[-_]HA\b/i.test(x.name) === ha) : partners
    if (fit.length === 1) { p.to = fit[0]; d.assume(p, 'to', fit[0]!.name, `it is ${partners.length > 1 && ha ? 'the partner named for high availability' : 'the partner that fits'}`) } else return
  }
  const array = /^(?:active-active|sync-mirror|async-mirror|snapshot|immutable-snapshot)$/.test(p.kind), remote = /^(?:active-active|sync-mirror|async-mirror|logical-replication|db-replication|db-active-active|host-mirror)$/.test(p.kind)
  if (array) p.from ??= first?.storage[0]?.device ?? here(...ARRAY)[0]
  else if (remote || /-ha$/.test(p.kind)) p.from ??= first?.device
  else p.from ??= first?.device ?? p.reach.devices[0] ?? here('server', 'mainframe')[0]
  if (remote || (p.kind === 'cluster-ha' && p.toSite)) {
    if (!p.to && !p.toSite) {
      const spare = array ? here(...ARRAY).find((x) => x !== p.from) : here('server', 'mainframe').find((x) => x !== p.from && p.from && d.archOf(x) === d.archOf(p.from))
      if (other) { p.toSite = other; d.assume(p, 'toSite', other.name, 'it is the other site described') } else if (spare) { p.to = spare; d.assume(p, 'to', spare.name, 'it is the only other machine that could hold the copy') } else d.ask(2, `${p.name} makes a second copy, but where does it go? No second machine or site is described.`)
    }
    if (!p.to && p.toSite) {
      const there = d.devices.filter((x) => x.site === p.toSite && (array ? d.is(x, ...ARRAY) : d.is(x, 'server', 'mainframe', 'cloud-compute') && (!p.from || !d.archOf(x) || d.archOf(x) === d.archOf(p.from))))
      if (there.length) p.to = there.find((x) => p.from?.productId && x.productId === p.from.productId) ?? there[0]
      else if (array && p.toSite.kind !== 'cloud') d.ask(3, `What storage at ${p.toSite.name} receives the copy?`)
    }
  }
  if (p.kind === 'cluster-ha' && !p.to && p.from) { const spare = here('server', 'mainframe').find((x) => x !== p.from && d.archOf(x) === d.archOf(p.from!)); if (spare) { p.to = spare; d.assume(p, 'to', spare.name, 'it is the other server of the same kind') } }
  if (/^backup/.test(p.kind) && !p.to) target(d, p, home)
  if (p.to && !p.toSite && p.to.site !== p.from?.site) p.toSite = p.to.site
}
function target(d: Draft, p: DProtection, home: DSite) {
  const want = p.kind === 'backup-tape' ? 'tape-library' : p.kind === 'backup-vtl' ? 'virtual-tape' : 'backup-appliance', sites = [p.toSite, home].filter((s): s is DSite => !!s)
  const found = p.kind === 'backup-cloud' ? undefined : sites.map((s) => d.devices.find((x) => x.site === s && d.is(x, want))).find(Boolean)
  if (found) { p.to = found; return }
  if (p.kind !== 'backup-tape') return
  const site = p.toSite && p.toSite.kind !== 'cloud' ? p.toSite : home, x: DDevice = { what: 'device', name: 'Tape drive or library', named: false, site, label: 'Tape drive or library', category: 'tape-library', config: {}, assumed: [], origin: p.origin, generic: true }
  d.devices.push(x)
  d.assume(x, 'product', 'a tape drive or library', 'backups go to tape, so there must be one, but no model is given')
  d.ask(5, 'Which tape drive or library is in use, and which LTO generation?')
  p.to = x
}

export function settleTests(d: Draft) {
  const copy = (p: DProtection) => /^(?:backup|snapshot|immutable|vault)/.test(p.kind)
  for (const t of [...d.tests].sort((a, b) => Number(b.protections.length > 0) - Number(a.protections.length > 0))) {
    const fail = d.protections.filter((p) => !copy(p)), on = t.protections.length ? t.protections : t.about === 'restore' ? d.protections.filter((p) => /^backup|vault/.test(p.kind)) : t.about === 'failover' ? (fail.length ? fail : d.protections.filter((p) => p.toSite)) : fail.length ? fail : d.protections
    // "nobody has restored that server" says nothing about the copies of the others
    const about = t.servers?.length ? on.filter((p) => (p.reach.partitions.length ? p.reach.partitions.some((x) => t.servers!.includes(x.device!)) : p.reach.devices.length ? p.reach.devices.some((x) => t.servers!.includes(x)) : true)) : on
    for (const p of about) p.lastTested ??= t.at
  }
  for (const t of d.targets) for (const w of (t.workloads.length ? t.workloads : d.workloads)) {
    if (!t.workloads.length && t.rpoMin !== undefined && w.rpoTargetMin === undefined && d.workloads.length > 1) d.assume(w, 'rpoTargetMin', 'the same recovery targets as everything else', 'the text gives one set of targets for the business')
    if (t.rpoMin !== undefined) w.rpoTargetMin ??= t.rpoMin
    if (t.rtoMin !== undefined) w.rtoTargetMin ??= t.rtoMin
  }
}
