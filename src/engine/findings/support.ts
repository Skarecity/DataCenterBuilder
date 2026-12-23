import type { Product } from '@/catalog/schema'
import type { Device, Partition, SoftwareInstall } from '@/model/environment'
import { isContinuous } from '../drills-protection'
import type { Ctx } from './context'
import { addMonths, cannotRun, compareVersions, hardwareSupport, lookalike, normalVersion, osName, versionOf, versionSupport, type Support } from './lifecycle'
import { brief, capital, day, either, list, onDay, shortName, verb } from './text'
import type { Draft, Severity } from './types'

/** What the manufacturer still stands behind, and until when. */

export type HardwareClass = 'storage' | 'power' | 'x86' | 'mainframe' | 'san' | 'tape' | 'network' | 'console'
export function hardwareClass(c: Ctx, d: Device): HardwareClass | undefined {
  if (c.isServer(d)) return c.arch(d) === 'power' ? 'power' : c.arch(d) === 'z' ? 'mainframe' : 'x86'
  const k = c.category(d)
  if (c.isStorage(d) || k === 'expansion') return 'storage'
  if (k === 'san-switch' || k === 'san-director' || k === 'san-extension') return 'san'
  if (k === 'tape-library' || k === 'virtual-tape' || k === 'backup-appliance') return 'tape'
  if (k === 'lan-switch' || k === 'router' || k === 'firewall' || k === 'load-balancer' || k === 'wan-optical') return 'network'
  return k === 'management-console' ? 'console' : undefined
}
const RISK: Record<HardwareClass, string> = {
  storage: 'A failed controller waits for whatever parts can be found, and a fault in the firmware stays unfixed.',
  power: 'A failed board waits for whatever parts can be found, and firmware security holes stay open.',
  x86: 'A failed board waits for whatever parts can be found, and firmware security holes stay open.',
  mainframe: 'A failed part waits for whatever can be found, and microcode fixes stop.',
  san: 'A failed switch has to be found second hand, and security holes in its software stay open.',
  tape: 'A jammed robot or failed drive waits for parts, and until then neither backups nor restores run.',
  network: 'Security holes in its software stay open, and these are the devices attackers reach first.',
  console: 'Its software no longer gets security fixes, and newer server firmware will stop working with it.',
}
const RANK: Record<Support['state'], number> = { ended: 0, 'within-12': 1, 'within-24': 2, later: 3, unknown: 4 }

/** Hardware past or near its support date, grouped by what replaces it: the same kind of machine at the same kind of site. */
export function agedHardware(c: Ctx) {
  const groups = new Map<string, { id: string; cls: HardwareClass; recovery: boolean; items: { d: Device; p: Product; s: Support }[] }>()
  for (const d of c.env.devices) {
    const p = c.product(d), cls = p && hardwareClass(c, d)
    if (!p || !cls || c.onExtension(d.id)) continue
    const s = hardwareSupport(p, c.today)
    if (RANK[s.state] > 2) continue
    const recovery = c.homeSites.length > 0 && !c.homeSites.some((x) => x.id === d.siteId), id = `${cls}${recovery ? ':recovery' : ''}`
    const g = groups.get(id) ?? { id, cls, recovery, items: [] }
    g.items.push({ d, p, s }); groups.set(id, g)
  }
  return [...groups.values()].map((g) => ({ ...g, items: g.items.sort((a, b) => RANK[a.s.state] - RANK[b.s.state] || (a.s.date ?? '').localeCompare(b.s.date ?? '')) }))
}

/** When support ends, as a phrase that follows a name. */
function ends(s: Support, plural: boolean): string {
  if (s.state === 'ended') return s.date ? `${plural ? 'have' : 'has'} been out of support since ${day(s.date)}` : `${plural ? 'are' : 'is'} out of support`
  return `${plural ? 'lose' : 'loses'} support ${onDay(s.date!)}`
}
type Stake = 'vital' | 'some' | 'none'
/** One scale for machines, operating systems and software: what depends on it, and whether anyone still stands behind it. */
function weigh(c: Ctx, s: Support, stake: Stake): Severity {
  if (stake === 'none') return 'low'
  // With paid cover still on sale there is a way to stay safe while planning, so it can wait behind the things that cannot.
  if (s.state === 'ended') return stake === 'vital' && !s.extended ? 'high' : 'medium'
  return s.date && s.date <= addMonths(c.today, 6) ? 'medium' : 'low'
}
/** Test systems and machines that carry nothing we know of can wait. */
const stakeOf = (c: Ctx, parts: Partition[]): Stake => (c.isVital(c.workloadsOf(parts)) ? 'vital' : parts.some((p) => p.purpose === 'production' || c.workloadsOf([p]).length) ? 'some' : 'none')

export function hardware(c: Ctx): Draft[] {
  return agedHardware(c).map((g) => {
    const worst = g.items[0]!, names = g.items.filter((x) => x.s.state === worst.s.state && x.s.date === worst.s.date).map((x) => x.d.name), rest = g.items.filter((x) => !names.includes(x.d.name))
    const ws = c.workloadsOf(g.items.flatMap((x) => [...c.on(x.d.id), ...c.usersOf(x.d.id)])), past = worst.s.state === 'ended', sure = g.items.every((x) => x.p.lifecycle?.confidence === 'verified')
    // Only the box that runs the work or holds its data takes it down for good. Around it, there is usually another way.
    const own = stakeOf(c, g.items.filter((x) => x.s.state === worst.s.state).flatMap((x) => [...c.on(x.d.id), ...c.usersOf(x.d.id)])), bearing = ['power', 'x86', 'mainframe', 'storage'].includes(g.cls)
    const stake: Stake = g.recovery ? 'some' : bearing ? own : g.cls === 'console' && !past ? 'none' : 'some'
    const twin = g.items.find((x) => !x.d.config.machineType && lookalike(c.catalog, x.p))
    const site = g.recovery ? ` at ${list(g.items.map((x) => c.sites.get(x.d.siteId)!.name))}` : ''
    return {
      id: `hw-support:${g.id}`, area: 'support', explain: 'hardware-lifecycle', impact: c.ids(ws), severity: weigh(c, worst.s, stake), confidence: sure && !twin ? 'certain' : 'likely',
      ...(twin ? { question: `Which machine type is on the label of ${twin.d.name}: ${either([...twin.p.machineTypes.slice(0, 1), ...lookalike(c.catalog, twin.p)!.machineTypes.slice(0, 1)])}? Both are sold as ${shortName(twin.p.name)}, and their support dates differ.` } : {}),
      title: `${brief(names)}${site} ${ends(worst.s, names.length > 1)}${rest.length ? `, and ${brief(rest.map((x) => x.d.name))} ${verb(rest.map((x) => x.d.id), 'follows', 'follow')}` : ''}`,
      consequence: `${past ? 'The manufacturer no longer promises parts or fixes.' : 'After that date the manufacturer no longer promises parts or fixes.'} ${RISK[g.cls]}${ws.length ? ` ${list(ws.map((w) => w.name))} ${verb(ws.map((w) => w.id), 'depends', 'depend')} on ${g.items.length > 1 ? 'them' : 'it'}.` : ''}${g.recovery ? ' This is equipment you would lean on during a disaster.' : ''}`,
      evidence: g.items.map((x) => c.ev('device', x.d.id, `${x.d.name}, ${x.p.name}: support ${x.s.state === 'ended' ? 'ended' : 'ends'}${x.s.date ? ` ${day(x.s.date)}` : ''}`)),
      src: g.items.flatMap((x) => c.lifecycleSource(x.p.id)).filter((s, i, a) => a.findIndex((o) => o.owner === s.owner) === i),
    }
  })
}

/** Still in support, but two generations behind what is sold. Nothing is wrong today; the choices are narrowing. */
export function oldGeneration(c: Ctx): Draft[] {
  const groups = new Map<HardwareClass, Device[]>()
  for (const d of c.env.devices) {
    const p = c.product(d), cls = p && hardwareClass(c, d), next = c.catalog.product(p?.successor)
    if (!p || !cls || p.status !== 'withdrawn' || !next || next.status === 'current' || c.onExtension(d.id) || !['later', 'unknown'].includes(hardwareSupport(p, c.today).state)) continue
    groups.set(cls, [...(groups.get(cls) ?? []), d])
  }
  return [...groups].map(([cls, ds]) => {
    const ws = c.workloadsOf(ds.flatMap((d) => [...c.on(d.id), ...c.usersOf(d.id)])), names = ds.map((d) => d.name)
    const newest = (osId: string | undefined) => (c.catalog.product(osId)?.versions ?? []).filter((v) => v.status === 'current' || v.status === 'supported').sort((a, b) => compareVersions(b.version, a.version))[0]
    const shut = [...new Set(ds.flatMap((d) => c.on(d.id).map((p) => p.osId).filter((o) => { const v = newest(o); return !!v && !!cannotRun(c.catalog, o, v.version, d) }).map((o) => `${shortName(c.catalog.nameOf(o))} ${newest(o)!.version}`)))]
    const undated = ds.every((d) => !c.product(d)!.lifecycle?.endOfSupport)
    return {
      id: `old-generation:${cls}`, area: 'support', explain: 'hardware-lifecycle', impact: c.ids(ws), severity: 'low', confidence: 'certain',
      title: `${brief(names)} ${verb(names, 'is', 'are')} two generations old${shut.length ? ` and cannot run ${list(shut)}` : ''}`,
      consequence: `${verb(names, 'It is', 'They are')} no longer sold.${undated ? ' No end of support has been announced, so there is no rush, and there is time to plan it properly.' : ''}${shut.length ? ` The next operating system upgrade after this one will need new hardware, so the two are best planned together.` : ''}`,
      evidence: ds.map((d) => c.ev('device', d.id, `${d.name} is a ${c.model(d)}`)), src: ds.flatMap((d) => c.lifecycleSource(c.product(d)!.id)).filter((s, i, a) => a.findIndex((o) => o.owner === s.owner) === i),
    }
  })
}

/** Operating systems past or near their date: one entry for each level, however many partitions run it. */
export function agedLevels(c: Ctx) {
  const groups = new Map<string, { osId: string; version: string; parts: Partition[]; s: Support; exact: boolean; src: string[] }>()
  for (const p of c.env.partitions) {
    const found = versionOf(c.catalog.product(p.osId), p.osVersion)
    if (!found || c.onExtension(p.id)) continue
    const s = versionSupport(found.v, c.today)
    if (RANK[s.state] > 2) continue
    const key = `${p.osId}:${found.v.version}`, g = groups.get(key) ?? { osId: p.osId!, version: found.v.version, parts: [], s, exact: found.exact, src: found.v.src ?? [] }
    g.parts.push(p); g.exact &&= found.exact; groups.set(key, g)
  }
  return [...groups.values()]
}

export function levels(c: Ctx): Draft[] {
  return agedLevels(c).map((g) => {
    const os = shortName(c.catalog.nameOf(g.osId)), ws = c.workloadsOf(g.parts), names = list(g.parts.map((p) => p.name)), short = brief(g.parts.map((p) => p.name), 'systems'), level = `${os} ${g.exact ? shortest(g.parts) : g.version}`, ended = g.s.state === 'ended', io = g.osId === 'ibm-vios'
    const hosted = io ? c.workloadsOf(g.parts.flatMap((p) => c.on(p.deviceId))) : ws
    const paid = g.s.extended ? ` Paid extended support ${ended ? 'is' : 'will be'} available until ${day(g.s.extended)}, and it covers less than the normal contract.${ended ? ' Check whether you have it.' : ''}` : ended ? ' No extended support is sold any more.' : ''
    return {
      id: `os-support:${g.osId}:${g.version}`, area: 'support', impact: c.ids(hosted), severity: weigh(c, g.s, io ? 'some' : stakeOf(c, g.parts)), confidence: g.exact ? 'certain' : 'likely', explain: g.osId === 'ibm-aix' ? 'aix-technology-levels' : 'patch-pipeline',
      ...(g.exact ? {} : { question: `Which technology level or service pack ${verb(g.parts.map((p) => p.id), 'is', 'are')} ${names} on? The support date depends on it.` }),
      title: ended ? `${short} ${verb(g.parts.map((p) => p.id), 'runs', 'run')} ${level}, which left normal support ${g.s.date ? `${onDay(g.s.date)}` : 'some time ago'}` : `${level} on ${short} leaves normal support ${onDay(g.s.date!)}`,
      consequence: `${ended ? 'New security holes are no longer fixed under a normal contract' : 'After that date new security holes are no longer fixed under a normal contract'}, and that is one of the first things auditors and insurers check${hosted.length ? ` on systems that run ${list(hosted.map((w) => w.name))}` : ''}.${paid}`,
      evidence: g.parts.map((p) => c.ev('partition', p.id, `${p.name} runs ${osName(c.catalog, p)}`)),
      src: g.src.length ? [{ owner: g.osId, ids: g.src }] : [],
    }
  })
}
const shortest = (parts: Partition[]) => [...new Set(parts.map((p) => normalVersion(p.osVersion!)))].sort((a, b) => a.length - b.length)[0]!

/** Who is affected by a piece of installed software. */
export function reach(c: Ctx, s: SoftwareInstall): Partition[] {
  if (s.on.kind === 'partition') return c.env.partitions.filter((p) => p.id === s.on.id)
  if (s.on.kind === 'device') return c.on(s.on.id!)
  const here = s.on.kind === 'site' ? c.guests.filter((p) => c.hostOf(p)?.siteId === s.on.id) : c.guests
  return c.catalog.product(s.productId)?.category === 'hypervisor' ? here.filter((p) => p.kind === 'vm') : here
}
export function agedSoftware(c: Ctx) {
  const groups = new Map<string, { product: Product; version: string; installs: SoftwareInstall[]; parts: Partition[]; s: Support; src: string[] }>()
  for (const x of c.env.software) {
    const product = c.catalog.product(x.productId), found = versionOf(product, x.version)
    if (!product || !found || c.onExtension(x.id)) continue
    const s = versionSupport(found.v, c.today)
    // Some products are replaced every few months. Being on the newest release with a year to go is as good as it gets.
    const newest = !(product.versions ?? []).some((v) => v.status !== 'announced' && compareVersions(v.version, found.v.version) > 0)
    if (RANK[s.state] > 2 || (newest && s.state === 'within-24')) continue
    const key = `${product.id}:${found.v.version}`, g = groups.get(key) ?? { product, version: found.v.version, installs: [], parts: [], s, src: found.v.src ?? [] }
    g.installs.push(x); g.parts.push(...reach(c, x)); groups.set(key, g)
  }
  return [...groups.values()]
}

export function software(c: Ctx): Draft[] {
  const out: Draft[] = agedSoftware(c).map((g) => {
    const parts = [...new Set(g.parts)], ws = c.workloadsOf(parts), name = `${shortName(g.product.name)} ${g.version}`, ended = g.s.state === 'ended', under = g.product.category === 'hypervisor'
    const where = g.installs.map((x) => x.on).map((o) => (o.kind === 'site' ? c.sites.get(o.id ?? '')?.name : o.kind === 'device' ? c.devices.get(o.id ?? '')?.name : o.kind === 'partition' ? c.partitions.get(o.id ?? '')?.name : undefined)).filter((x): x is string => !!x)
    return {
      id: `sw-support:${g.product.id}:${g.version}`, area: 'support', explain: 'patch-pipeline', impact: c.ids(ws), confidence: 'certain', severity: weigh(c, g.s, under && c.isVital(ws) ? 'vital' : 'some'),
      title: ended ? `${name} left normal support${g.s.date ? ` ${onDay(g.s.date)}` : ''}` : `${name} leaves normal support ${onDay(g.s.date!)}`,
      consequence: under ? `It sits under every virtual machine${where.length ? ` at ${list(where)}` : ''}, so an unfixed hole in it exposes ${list(ws.map((w) => w.name)) || 'all of them'} at once.${g.s.extended ? ` Limited guidance or paid support runs until ${day(g.s.extended)}.` : ''}`
        : `Faults and security holes in it are no longer fixed under a normal contract${ws.length ? `, and ${list(ws.map((w) => w.name))} ${verb(ws.map((w) => w.id), 'relies', 'rely')} on it` : ''}.${g.s.extended ? ` Extended support is available until ${day(g.s.extended)}.` : ''}`,
      evidence: [...g.installs.flatMap((x) => (x.on.id && x.on.kind !== 'environment' ? [c.ev(x.on.kind, x.on.id, `${name} is installed here`)] : [])), ...parts.slice(0, 6).map((p) => c.ev('partition', p.id, `${p.name} runs on it`))],
      src: g.src.length ? [{ owner: g.product.id, ids: g.src }] : [],
    }
  })
  for (const p of new Set(c.env.workloads.map((w) => w.productId))) {
    const product = c.catalog.product(p), s = product && hardwareSupport(product, c.today)
    if (!product || !s || RANK[s.state] > 2) continue
    const ws = c.env.workloads.filter((w) => w.productId === p && !c.onExtension(w.id))
    if (!ws.length) continue
    out.push({
      id: `app-support:${product.id}`, area: 'support', impact: c.ids(ws), confidence: 'certain', severity: weigh(c, s, 'some'), title: `${product.name} ${ends(s, false)}`,
      consequence: `The vendor ${s.state === 'ended' ? 'no longer makes' : 'will no longer make'} fixes or legal and tax updates. It also ties you to the operating system levels that were certified when it stopped, which limits every hardware choice around it.`,
      evidence: ws.map((w) => c.ev('workload', w.id, `${w.name} is ${product.name}`)), src: c.lifecycleSource(product.id),
    })
  }
  return out
}

/** Work running, or meant to start after a disaster, on a machine its operating system does not support. */
export function levelOnHardware(c: Ctx): Draft[] {
  const found: { p: Partition; d: Device; why: string; later: boolean }[] = []
  for (const p of c.env.partitions) {
    const d = c.hostOf(p), why = cannotRun(c.catalog, p.osId, p.osVersion, d)
    if (why && d) found.push({ p, d, why, later: false })
  }
  for (const p of c.important) for (const x of c.protections(p).filter(isContinuous)) {
    const site = c.targetSite(x, p)
    if (!site || x.kind === 'logical-replication' || x.kind === 'db-replication') continue
    const hosts = c.env.devices.filter((d) => d.siteId === site.id && d.id !== p.deviceId && c.isServer(d) && c.arch(d) === c.arch(c.hostOf(p)))
    const whys = hosts.map((d) => cannotRun(c.catalog, p.osId, p.osVersion, d))
    if (hosts.length && whys.every(Boolean)) found.push({ p, d: hosts[0]!, why: whys[0]!, later: true })
  }
  if (!found.length) return []
  const ws = c.workloadsOf(found.map((x) => x.p)), first = found[0]!
  return [{
    id: 'level-on-hardware', area: 'support', impact: c.ids(ws), severity: found.some((x) => x.later && c.isVital(c.workloadsOf([x.p]))) ? 'high' : 'medium', confidence: 'likely', explain: 'hardware-lifecycle',
    question: `Can you confirm the operating system level of ${list(found.map((x) => x.p.name))} and the model of ${list(found.map((x) => x.d.name))}?`,
    title: `${brief(found.map((x) => x.p.name), 'systems')} ${verb(found.map((x) => x.p.id), 'is', 'are')} at a level that ${brief(found.map((x) => x.d.name))} ${verb(found.map((x) => x.d.id), 'does', 'do')} not support`,
    consequence: `${capital(first.why)}. ${first.later ? 'The copy of the data would arrive after a disaster and then refuse to start.' : 'Nobody will take a support call for that combination.'}`,
    evidence: found.flatMap((x) => [c.ev('partition', x.p.id, x.why), c.ev('device', x.d.id, `${x.d.name} is a ${c.model(x.d)}`)]),
  }]
}

/** A bought extension settles the date, and leaves something to keep an eye on. */
export function onExtension(c: Ctx): Draft[] {
  const ds = c.env.devices.filter((d) => c.onExtension(d.id)), ps = c.env.partitions.filter((p) => c.onExtension(p.id)), apps = c.env.workloads.filter((w) => c.onExtension(w.id)), names = [...ds, ...ps, ...apps].map((x) => x.name)
  if (!names.length) return []
  const ws = [...new Set([...apps, ...c.workloadsOf([...ps, ...ds.flatMap((d) => [...c.on(d.id), ...c.usersOf(d.id)])])])]
  return [{
    id: 'on-extension', area: 'support', explain: 'hardware-lifecycle', impact: c.ids(ws), severity: 'low', confidence: 'certain', title: `${brief(names)} ${verb(names, 'depends', 'depend')} on an extended support contract`,
    consequence: `Repairs are covered while the contract runs. New features and most new fixes are not, the price usually rises each year, and the replacement still has to be planned.`,
    evidence: [...ds.map((d) => c.ev('device', d.id, `${d.name} is on extended support`)), ...ps.map((p) => c.ev('partition', p.id, `${p.name} is on extended support`)), ...apps.map((w) => c.ev('workload', w.id, `${w.name} is on independent support`))],
  }]
}

export const support = { hardware, oldGeneration, levels, software, levelOnHardware, onExtension }
