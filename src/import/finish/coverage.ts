import type { Draft } from '../draft'
import { appName, placeApp, standIn, tierOf, type AppMention } from '../notes/apps'
import { CHANGED } from '../notes/later'
import { familyOf, type Family } from '../notes/techniques'
import { span, squash } from '../text'
import type { DDevice, DPartition, DProtection, DSite } from '../types'
import { tapeOwner } from './cabling'
import { volumeFits } from './storage'

/** Ties applications to partitions, and copies to what they cover. */

const running = (d: Draft) => d.partitions.filter((p) => p.kind !== 'vios')

/** Whether the library says a product runs on this partition's operating system. */
function suits(a: AppMention, p: DPartition): number {
  const c = a.product?.compat.find((x) => x.with === p.osId)
  return c ? (c.support === 'unsupported' ? -5 : 3) : 0
}
export function placeApps(d: Draft) {
  for (const { app: a, on, own, line, origin } of d.unplaced) {
    const w = a.kind === 'app' ? d.workload(a.name, a.product?.id, a.candidates) : undefined
    if (w?.members.length) continue
    if (a.kind !== 'app' && d.software.some((s) => s.on.kind === 'partition' && (a.product ? s.productId === a.product.id : s.label === a.name))) continue
    const busy = (p: DPartition) => d.workloads.some((x) => x !== w && x.members.some((m) => m.partition === p)) || d.software.some((x) => x.on.kind === 'partition' && x.on.at === p && isApp(x.productId, d))
    const pool = running(d).filter((p) => (on ? p.device === on : true) && p.purpose !== 'infrastructure' && !((own || (on && a.kind === 'database')) && busy(p))), key = keysOf(a)
    const holds = (p: DPartition) => (d.software.some((x) => x.on.kind === 'partition' && x.on.at === p && d.catalog.product(x.productId)?.category === 'database' && a.product?.compat.some((c) => c.with === x.productId && c.support === 'supported')) ? 3 : 0)
    const score = (p: DPartition) => suits(a, p) + holds(p) + (/^(?:web|edi|archive|batch|reporting)\b/i.test(p.name) ? -2 : 0) + (key.some((k) => squash(p.name).includes(k)) ? 4 : 0) + (p.purpose === 'production' || !p.purpose ? 1 : -1) + (d.workloads.some((x) => x.members.some((m) => m.partition === p)) ? -0.5 : 0)
    const named = pool.filter((p) => key.some((k) => squash(p.name).includes(k)))
    if (named.length) { // several partitions carry its name, so each does part of the job
      for (const p of named) placeApp(d, { ...a, tier: tierOf(p.name) }, [p], line, origin)
      if (w) d.assume(w, 'members', `runs on ${named.length > 4 ? `${named.length} partitions` : named.map((p) => p.name).join(', ')}`, 'the names match')
      continue
    }
    const ranked = pool.map((p) => ({ p, n: score(p) })).sort((x, y) => y.n - x.n), top = ranked[0], server = on ?? pickServer(d, a, origin)
    const target = top && top.n > 0 ? top.p : !pool.length && server ? standIn(d, server, line, origin, own || (on && running(d).some((p) => p.device === on)) ? a.name : undefined) : undefined
    if (!target) { d.ask(3, `Which server or partition runs ${a.name}?`); d.adrift.push({ name: a.name, line: line.n, origin }); continue }
    placeApp(d, a, [target], line, origin)
    const sure = pool.length === 1 || !!on
    if (w) d.assume(w, 'members', `runs on ${target.name}`, pool.length === 1 ? 'it is the only partition described' : on ? `it is on ${on.name}` : 'it is the likeliest place, given the operating system')
    if (!sure && ranked.filter((r) => r.n === top!.n).length > 1) d.ask(4, `Which partition runs ${a.name}? It is shown on ${target.name} for now.`)
  }
  oneFamily(d)
  joinByName(d)
  databases(d)
}
/** "The SAP landscape" and "S/4HANA" are not two applications. The general word goes when a product of that family is there. */
function oneFamily(d: Draft) {
  for (const w of [...d.workloads]) {
    const own = w.productId ? [] : d.workloads.filter((x) => x !== w && x.productId && x.members.length && x.name.startsWith(`${w.name} `))
    if (!own.length) continue
    const main = own.find((x) => w.candidates?.includes(x.productId!)) ?? own[0]!
    if (own.length === 1 || !own.some((x) => x.members.some((m) => w.members.some((y) => y.partition === m.partition)))) for (const m of w.members) d.join(main, m.partition, m.tier)
    for (const t of d.targets) t.workloads = t.workloads.map((x) => (x === w ? main : x))
    d.workloads.splice(d.workloads.indexOf(w), 1)
  }
}
const isApp = (id: string | undefined, d: Draft) => /^(?:application|database|middleware)$/.test(d.catalog.product(id)?.category ?? '')
const keysOf = (a: AppMention) => (a.product ? [a.text, ...a.product.aliases] : [a.name, a.text]).map((x) => squash(x)).filter((x) => x.length > 2 && x.length < 9 && !/^\d/.test(x))
/** A server for an application nobody placed: where the words point, else where a system it works with already runs, else x86 when it runs there at all. */
function pickServer(d: Draft, a: AppMention, said: string): DDevice | undefined {
  const servers = d.devices.filter((x) => d.is(x, 'server', 'mainframe') && x.site?.role === 'production'), of = (arch: string | undefined) => servers.filter((x) => arch && d.archOf(x) === arch)
  const works = (a.product?.compat ?? []).filter((c) => c.support !== 'unsupported' && d.catalog.product(c.with)?.category === 'os'), names = works.map((c) => d.catalog.nameOf(c.with)).join(' ')
  const x86 = /windows|linux|suse|ubuntu|debian/i.test(names), only = names && !x86 ? (/\bIBM i\b|\bAIX\b/.test(names) ? 'power' : /z\/OS/.test(names) ? 'z' : undefined) : undefined
  const words = /\b(?:power|aix|ibm i|lpars?|as\/?400|iseries)\b/i.test(said) ? 'power' : /\b(?:windows|linux|rhel|red ?hat|sles|suse|ubuntu|vms?|vmware|hyper-v|x86|intel)\b/i.test(said) ? 'x86' : /\b(?:mainframe|z\/os)\b/i.test(said) ? 'z' : undefined
  const there = servers.filter((x) => running(d).some((p) => p.device === x && works.some((c) => c.with === p.osId))), alike = (xs: DDevice[]) => (new Set(xs.map((x) => x.productId ?? x.label)).size === 1 ? xs[0] : undefined)
  return only ? of(only)[0] : of(words)[0] ?? there[0] ?? (x86 ? of('x86')[0] : undefined) ?? alike(servers)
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
  for (const p of d.protections.filter((x) => x.standIn)) { // the copy it starts may be described elsewhere
    const real = d.protections.find((x) => x !== p && !x.standIn && /^(?:active-active|sync-mirror|async-mirror)$/.test(x.kind) && (!x.toSite || !p.toSite || x.toSite === p.toSite))
    if (real) { d.protections.splice(d.protections.indexOf(p), 1); real.automated ??= true } else d.ask(2, 'What copies the data for Site Recovery Manager: vSphere Replication, or the storage itself?')
  }
  for (const p of d.protections.filter((x) => /^gdps$/i.test(x.name) && x.kind === 'cluster-ha')) { // GDPS drives a mirror; without one there is nothing to fail over to
    const real = d.protections.filter((x) => /^(?:active-active|sync-mirror|async-mirror)$/.test(x.kind))
    if (!real.length) { d.ask(2, 'What copies the data for GDPS: Metro Mirror, Global Mirror or both, and to which array?'); continue }
    d.protections.splice(d.protections.indexOf(p), 1)
    d.install({ productId: p.productId, label: p.productId ? undefined : p.name, on: { kind: 'environment' }, origin: p.origin, line: p.line })
    const run = real.find((x) => x.kind !== 'async-mirror') ?? real[0]!
    run.automated ??= true; run.productId ??= p.productId
  }
  for (const p of [...d.protections].sort((a, b) => Number(a.kind === 'cluster-ha') - Number(b.kind === 'cluster-ha'))) {
    const home = p.reach.site && p.reach.site.role !== 'dr' ? p.reach.site : main
    if (/removable/.test(p.name) && !p.reach.said && !p.reach.partitions.length && !p.reach.devices.length) { // the drive is part of one server, so it cannot hold a copy of the others
      const x = tapeOwner(d, home, p.to)
      if (x) { p.from ??= x; p.reach = d.reach({ devices: [x], said: true }); d.assume(p, 'scope', x.name, 'a removable disk drive is plugged into one server') }
    }
    scope(d, p, home)
    aim(d, p, home)
    if (/^(?:sync-mirror|active-active)$/.test(p.kind)) p.rpoMin ??= 0 // the write is confirmed only when both sides hold it
    if (p.kind === 'backup-tape') {
      if (p.toSite?.kind === 'cloud') p.toSite = undefined // cartridges cannot go to a cloud
      if (p.offline && !p.keeper && !p.toSite) { d.assume(p, 'offline', 'the tapes go to an off-site store', 'the text says they leave the building, but not where they go'); d.ask(5, 'Where do the tapes go when they leave the building, and how long does it take to get them back?') }
    }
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
  if (r.said && r.devices.length) { const on = running(d).filter((x) => r.devices.includes(x.device!)); if (on.length) { r.partitions = on; r.devices = [] } return }
  const found = new Set<DPartition>()
  for (const w of r.workloads) for (const m of w.members) if (p.kind !== 'db-replication' && p.kind !== 'db-active-active' ? true : m.tier === 'db' || m.tier === 'all') found.add(m.partition)
  for (const f of r.os) for (const x of local) if (familyOf(d, x) === f) found.add(x)
  if (r.vms) for (const x of local) if (x.kind === 'vm') found.add(x)
  if (p.app && !found.size) for (const s of d.software) if (s.on.kind === 'partition' && p.app.test(`${d.catalog.nameOf(s.productId)} ${s.label ?? ''}`) && s.on.at.device?.site === home) found.add(s.on.at)
  if (p.app && found.size && !r.workloads.length && !r.os.size && !r.vms) { r.partitions = [...found]; d.assume(p, 'scope', brief(r.partitions), `that is what ${p.name} works on`); return }
  const asked = r.workloads.length || r.os.size || r.vms
  if (asked && found.size) { r.partitions = [...found].filter((x) => r.said || x.purpose !== 'test' && x.purpose !== 'development' || /^backup/.test(p.kind)); if (!r.partitions.length) r.partitions = [...found]; if (!r.said) d.assume(p, 'scope', brief(r.partitions), `that is what ${p.name.replace(/ to .*/, '')} works on`); return }
  if (asked) { // the machines are known but not what runs in them
    const arch: (string | undefined)[] = r.vms ? ['x86'] : [...r.os].map((f) => FAMILY_ARCH[f])
    r.devices = d.devices.filter((x) => x.site === home && d.is(x, 'server', 'mainframe') && (arch.includes(undefined) || arch.includes(d.archOf(x))))
    if (r.devices.length) return
  }
  const onArrays = p.from && d.is(p.from, 'storage-array', 'storage-virtualizer'), backs = /^backup/.test(p.kind)
  const without = /^(?:snapshot|immutable-snapshot)$/.test(p.kind) ? [] : local.filter((x) => d.uncovered.some((u) => u.backup === backs && (u.partitions.length ? u.partitions.includes(x) : u.devices.includes(x.device!)))), kept = local.filter((x) => !without.includes(x))
  if (without.length && kept.length) { // the notes rule some of them out
    r.partitions = kept
    d.assume(p, 'scope', `everything at ${home.name} except ${brief(without)}`, `the text says ${without.length === 1 ? 'it is' : 'they are'} not ${backs ? 'backed up' : 'replicated'}`)
    return
  }
  d.assume(p, 'scope', onArrays ? `everything on ${p.from!.name}` : `everything at ${home.name}`, 'the text does not say what is covered')
  if (/^backup/.test(p.kind) && new Set(local.map((x) => familyOf(d, x))).size > 1) d.ask(3, `Does ${/^(?:Backup|Nightly|Weekly|Hourly)\b/.test(p.name) ? `the ${p.name.charAt(0).toLowerCase()}${p.name.slice(1)}` : p.name.replace(/ to (?:disk|tape|virtual tape|the cloud)$/, '')} cover everything, or only some of the servers?`)
}
const brief = (ps: DPartition[]) => (ps.length > 6 ? `${ps.length} partitions` : ps.map((x) => x.name).join(', '))

const ARRAY = ['storage-array', 'storage-virtualizer'] as const
function aim(d: Draft, p: DProtection, home: DSite) {
  // the system that receives the copy is not one of those being copied
  const gets = /^(?:async-mirror|sync-mirror|logical-replication|db-replication|host-mirror)$/.test(p.kind) ? p.toSite ?? d.sites.find((x) => x.role === 'dr') : undefined, sends = gets ? p.reach.partitions.filter((x) => x.device?.site !== gets) : []
  if (sends.length) p.reach.partitions = sends
  const first = p.reach.partitions[0], here = (...c: string[]) => d.devices.filter((x) => x.site === (p.from?.site ?? home) && d.is(x, ...c))
  const other = d.sites.find((s) => s !== home && (s.role === 'dr' || s.role === 'ha')) ?? d.sites.filter((s) => s !== home && s.kind !== 'cloud')[0]
  if (!p.to && d.copying.has(p) && p.from) { // the policy names no second array, but a partner may
    const ha = p.kind === 'active-active', partners = d.links.filter((l) => l.purpose === 'replication' && (l.a === p.from || l.b === p.from)).map((l) => (l.a === p.from ? l.b : l.a)), fit = partners.length > 1 ? partners.filter((x) => /[-_]HA\b/i.test(x.name) === ha) : partners
    if (fit.length === 1) { p.to = fit[0]; d.assume(p, 'to', fit[0]!.name, `it is ${partners.length > 1 && ha ? 'the partner named for high availability' : 'the partner that fits'}`) } else return
  }
  const array = /^(?:active-active|sync-mirror|async-mirror|snapshot|immutable-snapshot)$/.test(p.kind), remote = /^(?:active-active|sync-mirror|async-mirror|logical-replication|db-replication|db-active-active|host-mirror)$/.test(p.kind)
  if (array) p.from ??= first?.storage[0]?.device ?? here(...ARRAY)[0] ?? (p.reach.vms ? first?.device ?? p.reach.devices[0] : undefined)
  else if (remote || /-ha$/.test(p.kind)) p.from ??= first?.device
  else if (!p.from) {
    p.from = /^backup-(?:tape|vtl)$/.test(p.kind) ? tapeWriter(d, p, home) : undefined
    p.from ??= first?.device ?? p.reach.devices[0] ?? here('server', 'mainframe')[0]
  }
  if (p.kind === 'cluster-ha' && !p.to && !p.toSite) { // the cluster moves the work to where the data already goes
    const data = d.protections.find((x) => x !== p && x.line === p.line && x.to && x.from === p.from && /^(?:db-replication|sync-mirror|active-active|logical-replication|host-mirror)$/.test(x.kind) && d.is(x.to, 'server', 'mainframe'))
    if (data) { p.to = data.to; p.toSite = data.toSite; d.assume(p, 'to', data.to!.name, `${data.name} keeps the copy there`) }
  }
  if (remote || (p.kind === 'cluster-ha' && p.toSite)) {
    if (!p.to && !p.toSite) {
      const spare = array ? here(...ARRAY).find((x) => x !== p.from) : here('server', 'mainframe').find((x) => x !== p.from && p.from && d.archOf(x) === d.archOf(p.from))
      if (other) { p.toSite = other; d.assume(p, 'toSite', other.name, 'it is the other site described') } else if (spare) { p.to = spare; d.assume(p, 'to', spare.name, 'it is the only other machine that could hold the copy') } else d.ask(2, `${p.name} makes a second copy, but where does it go? No second machine or site is described.`)
    }
    if (!p.to && p.toSite) {
      const there = d.devices.filter((x) => x.site === p.toSite && (array ? d.is(x, ...ARRAY) : d.is(x, 'server', 'mainframe', 'cloud-compute') && (!p.from || !d.archOf(x) || d.archOf(x) === d.archOf(p.from))))
      if (there.length) p.to = there.find((x) => p.from?.productId && x.productId === p.from.productId) ?? there[0]
      else if (array && p.toSite.kind !== 'cloud' && !(p.from && d.is(p.from, 'server'))) d.ask(3, `What storage at ${p.toSite.name} receives the copy?`)
    }
  }
  if (p.kind === 'cluster-ha' && !p.to && p.from) { const others = here('server', 'mainframe').filter((x) => x !== p.from && d.archOf(x) === d.archOf(p.from!)), spare = others.find((x) => x.productId === p.from!.productId) ?? others[0]; if (spare) { p.to = spare; d.assume(p, 'to', spare.name, 'it is the other server of the same kind') } }
  if (/^backup/.test(p.kind) && !p.to) target(d, p, home)
  if (p.to && !p.toSite && p.to.site !== p.from?.site) p.toSite = p.to.site
  if (p.to && p.toSite?.kind === 'cloud' && p.to.site !== p.toSite && !/^backup/.test(p.kind)) p.to = undefined // a copy sent to a cloud does not end on a server in the building
}
/** The machine that writes the tapes. The cable and the backup both follow this one choice. */
function tapeWriter(d: Draft, p: DProtection, home: DSite): DDevice | undefined {
  const tape = p.to?.beside, servers = d.devices.filter((x) => x.site === (p.to?.site ?? home) && d.is(x, 'server', 'mainframe') && (!p.reach.devices.length || p.reach.devices.includes(x)))
  if (tape && (!p.reach.devices.length || p.reach.devices.includes(tape))) return tape
  const named = servers.find((x) => /\bbackup\b/i.test(`${x.role ?? ''} ${x.label ?? ''} ${x.name}`))
  if (named || servers.length < 2) return named ?? servers[0]
  const covered = (x: DDevice) => d.partitions.filter((y) => y.device === x && y.kind !== 'vios' && (!p.reach.partitions.length || p.reach.partitions.includes(y))), ibmi = servers.find((x) => covered(x).some((y) => familyOf(d, y) === 'i' && (y.purpose ?? 'production') === 'production'))
  const pick = ibmi ?? servers.find((x) => d.archOf(x) !== 'x86' && covered(x).length) ?? servers.find((x) => covered(x).length)
  if (pick) d.assume(p, 'from', `written from ${pick.name}`, `no backup server is named${ibmi ? ', and IBM i production runs there' : ''}`)
  return pick
}
function target(d: Draft, p: DProtection, home: DSite) {
  const want = p.kind === 'backup-tape' ? 'tape-library' : p.kind === 'backup-vtl' ? 'virtual-tape' : 'backup-appliance', sites = [p.toSite && p.toSite.kind !== 'cloud' ? p.toSite : home]
  if (/removable/.test(p.name)) return
  const found = p.kind === 'backup-cloud' ? undefined : sites.map((s) => d.devices.find((x) => x.site === s && d.is(x, want))).find(Boolean)
  if (found) { p.to = found; return }
  if (p.kind !== 'backup-tape') return
  const site = p.toSite && p.toSite.kind !== 'cloud' ? p.toSite : home, x: DDevice = { what: 'device', name: 'Tape drive or library', named: false, site, label: 'Tape drive or library', category: 'tape-library', config: {}, assumed: [], origin: p.origin, generic: true }
  d.devices.push(x)
  d.assume(x, 'product', 'a tape drive or library', 'backups go to tape, so there must be one, but no model is given')
  const lto = /\bLTO[\s-]?(\d+)\b/i.exec(p.origin ?? '')?.[1]
  if (lto) d.configure(x, { notes: `LTO-${lto}` })
  d.ask(5, lto ? `Which tape drive or library writes the LTO-${lto} tapes?` : 'Which tape drive or library is in use, and which LTO generation?')
  p.to = x
}

export function settleTests(d: Draft) {
  const copy = (p: DProtection) => /^(?:backup|snapshot|immutable|vault)/.test(p.kind)
  for (const t of [...d.tests].sort((a, b) => Number(b.protections.length > 0) - Number(a.protections.length > 0))) {
    const fail = d.protections.filter((p) => !copy(p)), on = t.protections.length ? t.protections : t.about === 'restore' ? d.protections.filter((p) => /^backup|vault/.test(p.kind)) : t.about === 'failover' ? (fail.length ? fail : d.protections.filter((p) => p.toSite)) : fail.length ? fail : d.protections
    // "nobody has restored that server" says nothing about the copies of the others
    const about = t.servers?.length ? on.filter((p) => (p.reach.partitions.length ? p.reach.partitions.some((x) => t.servers!.includes(x.device!)) : p.reach.devices.length ? p.reach.devices.some((x) => t.servers!.includes(x)) : true)) : on
    const far = t.away ? about.filter((p) => p.toSite && p.toSite !== p.from?.site) : [] // a recovery test at the other site says nothing about a takeover inside this one
    for (const p of far.length ? far : about) if (p.lastTested === undefined) { p.lastTested = t.at; if (t.at !== 'never') p.testTookMin = t.tookMin }
  }
  const from = new Map<string, { own: boolean }>()
  // what is said about one application counts before what is said about all of them
  for (const t of [...d.targets].sort((a, b) => Number(b.workloads.length > 0) - Number(a.workloads.length > 0))) for (const w of (t.workloads.length ? t.workloads : d.workloads)) {
    const own = t.workloads.length > 0
    if (!t.workloads.length && t.rpoMin !== undefined && w.rpoTargetMin === undefined && d.workloads.length > 1) d.assume(w, 'rpoTargetMin', 'the same recovery targets as everything else', 'the text gives one set of targets for the business')
    for (const [key, value, what] of [['rpoTargetMin', t.rpoMin, 'lose at most'], ['rtoTargetMin', t.rtoMin, 'be back within']] as const) {
      const at = `${d.workloads.indexOf(w)} ${key}`, had = w[key], before = from.get(at)
      if (value === undefined) continue
      if (had === undefined) { w[key] = value; from.set(at, { own }) } else if (had !== value && before?.own === own) { if (CHANGED.test(t.origin)) w[key] = value; else d.ask(2, `Two sources disagree about ${w.name}: one says ${what} ${span(had)}, another says ${span(value)}. Which is right?`) }
    }
  }
}
