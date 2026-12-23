import type { Device } from '@/model/environment'
import { isSynchronous } from '../drills-protection'
import { facilities } from '../facilities'
import { connection } from '../connect'
import { crossing, siteDistanceKm } from '../graph'
import { isGuess, isProposed, type Ctx } from './context'
import { brief, count, list, num, percent, verb } from './text'
import type { Draft } from './types'

/** Capacity, network, day-to-day running, and the room it all stands in. */

export const FULL = 0.8
export const fullArrays = (c: Ctx) => c.env.devices.filter((d) => c.isStorage(d) && d.config.usableTB && d.config.usedTB !== undefined && d.config.usedTB / d.config.usableTB >= FULL).map((d) => ({ d, share: d.config.usedTB! / d.config.usableTB! }))

export function storageFull(c: Ctx): Draft[] {
  const all = fullArrays(c).sort((a, b) => b.share - a.share)
  if (!all.length) return []
  const ws = c.workloadsOf(all.flatMap((x) => c.usersOf(x.d.id))), first = all[0]!
  const what = list(ws.map((w) => w.name)) || 'everything stored there'
  return [{
    id: 'storage-full', area: 'capacity', explain: 'data-reduction', impact: c.ids(ws), confidence: 'certain', severity: 'medium',
    title: all.length < 3 ? list(all.map((x) => `${x.d.name} is ${percent(x.share)} full`)) : `${all[0]!.d.name} is ${percent(all[0]!.share)} full, and ${count(all.length - 1, '', 'more machines')} are nearly full`,
    consequence: `${num(first.d.config.usableTB! - first.d.config.usedTB!)} TB is left on ${first.d.name}. Month-end, an upgrade or a round of snapshots can use that quickly, and when an array runs out of space writes fail and ${what} ${verb(ws.map((w) => w.id), 'stops', 'stop')}. It also leaves no room to keep protected copies.`,
    evidence: all.map((x) => c.ev('device', x.d.id, `${x.d.name}: ${num(x.d.config.usedTB!)} of ${num(x.d.config.usableTB!)} TB used`)),
  }]
}

export function serverFull(c: Ctx): Draft[] {
  const all = c.env.devices.filter((d) => c.isServer(d) && d.config.memoryGB).map((d) => ({ d, used: c.on(d.id).reduce((n, p) => n + (p.memoryGB ?? 0), 0) })).filter((x) => x.used / x.d.config.memoryGB! > 0.95)
  if (!all.length) return []
  const ws = c.workloadsOf(all.flatMap((x) => c.on(x.d.id))), over = all.some((x) => x.used > x.d.config.memoryGB!)
  return [{
    id: 'server-full', area: 'capacity', explain: 'lpar', impact: c.ids(ws), confidence: over ? 'ask' : 'certain', severity: 'medium', title: `${brief(all.map((x) => x.d.name))} ${verb(all.map((x) => x.d.id), 'has', 'have')} no memory left to give`,
    ...(over ? { question: `The systems listed on ${list(all.map((x) => x.d.name))} add up to more memory than the machine has. Are they all running at once?` } : {}),
    consequence: `There is no room to add a second I/O server, take over work from another machine, or give ${list(ws.map((w) => w.name)) || 'a busy system'} more at month-end.`,
    evidence: all.map((x) => c.ev('device', x.d.id, `${x.d.name}: ${num(x.used)} of ${num(x.d.config.memoryGB!)} GB of memory assigned`)),
  }]
}

export function speedMismatch(c: Ctx): Draft[] {
  const uneven: { d: Device; a: number; b: number }[] = [], speeds = new Map<string, { A: number; B: number }>()
  for (const l of c.env.links) if (l.kind === 'fc' && l.purpose === 'san' && l.speedGb && (l.fabric === 'A' || l.fabric === 'B')) for (const id of new Set([l.a, l.b])) { const s = speeds.get(id) ?? { A: 0, B: 0 }; s[l.fabric] += l.speedGb * l.count; speeds.set(id, s) }
  for (const d of c.env.devices) {
    const { A: a, B: b } = speeds.get(d.id) ?? { A: 0, B: 0 }
    if (a && b && Math.max(a, b) >= 2 * Math.min(a, b) && (c.isServer(d) || c.isStorage(d))) uneven.push({ d, a, b })
  }
  if (!uneven.length) return []
  const ws = c.workloadsOf(uneven.flatMap((x) => [...c.on(x.d.id), ...c.usersOf(x.d.id)]))
  return [{
    id: 'speed-mismatch', area: 'network', explain: 'buffer-credits', impact: c.ids(ws), severity: 'low', confidence: 'certain', title: `${brief(uneven.map((x) => x.d.name))} ${verb(uneven.map((x) => x.d.id), 'has', 'have')} one fast and one slow storage path`,
    consequence: `Traffic is shared over both fabrics, so the slow side holds back the fast one at busy times. If the fast fabric fails, ${list(ws.map((w) => w.name)) || 'the systems'} ${verb(ws.map((w) => w.id), 'runs', 'run')} on the slow one alone.`,
    evidence: uneven.map((x) => c.ev('device', x.d.id, `${x.d.name}: ${num(x.a)} Gb/s on fabric A, ${num(x.b)} Gb/s on fabric B`)),
  }]
}

/** Two machines on one Fibre Channel cable whose ports have no speed in common. */
export function noSharedSpeed(c: Ctx): Draft[] {
  const odd = c.env.links.filter((l) => l.kind === 'fc' || l.kind === 'ficon').map((l) => ({ l, x: connection(c.env, c.catalog, l) })).filter(({ x }) => x.sure && x.a.length > 0 && x.b.length > 0 && !x.shared.length)
  if (!odd.length) return []
  const name = (id: string) => c.devices.get(id)?.name ?? id, pairs = [...new Map(odd.map((o) => [[o.l.a, o.l.b].sort().join(), o])).values()], ws = c.workloadsOf(odd.flatMap(({ l }) => [l.a, l.b].flatMap((id) => [...c.on(id), ...c.usersOf(id)])))
  return [{
    id: 'no-shared-speed', area: 'network', explain: 'buffer-credits', impact: c.ids(ws), severity: 'medium', confidence: 'ask', title: `${list(pairs.map(({ l }) => `${name(l.a)} and ${name(l.b)}`))} have no port speed in common`,
    consequence: 'A Fibre Channel port runs at its own speed and the two below it. Without a shared speed the link never comes up, so either the ports are not what we think, or something sits between them.',
    question: 'Which adapters are in these machines, and what speed does the switch show for the port?',
    evidence: pairs.map(({ l, x }) => c.ev('link', l.id, `${name(l.a)}: ${x.a.join(', ')} Gb. ${name(l.b)}: ${x.b.join(', ')} Gb`)),
  }]
}

/** Round trip between two sites: measured if they told us, otherwise from the distance. */
export function roundTrip(c: Ctx, a: string, b: string): { ms: number; km?: number; measured: boolean } | undefined {
  const site = (id: string) => c.devices.get(id)?.siteId
  for (const l of c.env.links) {
    const ends = [site(l.a), site(l.b)]
    if (!ends.includes(a) || !ends.includes(b)) continue
    const x = crossing(c.env, l)
    if (x?.rttMs !== undefined) return { ms: x.rttMs, ...(x.km ? { km: x.km } : {}), measured: true }
    if (x?.km) return { ms: fibreMs(c, x.km), km: x.km, measured: false }
  }
  const km = siteDistanceKm(c.sites.get(a), c.sites.get(b))
  return km === undefined ? undefined : { ms: fibreMs(c, km), km, measured: false }
}
export const fibreMs = (c: Ctx, km: number) => (km * 2 * c.catalog.limit('fibre-latency-us-per-km-oneway', 5)) / 1000

export function syncDistance(c: Ctx): Draft[] {
  return c.env.protections.filter(isSynchronous).flatMap((x): Draft[] => {
    const parts = c.guests.filter((p) => c.protections(p).includes(x)), home = c.siteOf(parts[0] ?? c.devices.get(x.fromDeviceId ?? ''))
    const to = c.sites.get(x.toSiteId ?? '') ?? c.siteOf(c.devices.get(x.toDeviceId ?? '')), array = c.devices.get(x.fromDeviceId ?? '') ?? (parts[0] && c.storageOf(parts[0])[0])
    if (!home || !to || home.id === to.id || /ds8/.test(array?.productId ?? '')) return [] // the DS8000 family has its own, longer limits
    const trip = roundTrip(c, home.id, to.id), limit = x.kind === 'active-active' ? c.catalog.limit('sync-rtt-max-ms-hyperswap', 1) : c.catalog.limit('sync-rtt-max-ms-metro-mirror', 3), practical = c.catalog.limit('sync-practical-km', 100)
    if (!trip) return []
    const ws = c.workloadsOf(parts), over = trip.ms > limit, far = (trip.km ?? 0) > practical
    if (!over && !far) return []
    const ms = `${num(Math.max(trip.ms, 0.1))} ms`
    return [{
      id: `sync-distance:${x.id}`, area: 'network', explain: 'sync-vs-async', impact: c.ids(ws), severity: 'medium', confidence: trip.measured ? 'certain' : 'likely',
      question: `What round-trip time do you measure between ${home.name} and ${to.name}?`,
      title: over ? `${x.name} is stretched further than its supported limit` : `${x.name} makes every write wait for ${to.name}`,
      consequence: `Each write goes to ${to.name} and back before ${list(ws.map((w) => w.name)) || 'the application'} can go on: about ${ms}${trip.measured ? '' : ' from the distance alone'}${over ? `, and the published limit is ${num(limit)} ms. The manufacturer may decline a support case` : ''}. Batch jobs that write one record at a time feel it most.`,
      evidence: [c.ev('protection', x.id, `${x.name} waits for the second copy`), c.ev('site', to.id, `${to.name}${trip.km ? ` is ${num(trip.km)} km away` : ''}, a round trip of ${trip.measured ? '' : 'at least '}${ms}`)],
    }]
  })
}

export function singleCarrier(c: Ctx): Draft[] {
  const out: Draft[] = []
  const targets = new Set(c.important.flatMap((p) => c.liveAway(p).map((x) => `${c.siteOf(p)?.id}|${c.targetSite(x, p)?.id}`)))
  for (const pair of targets) {
    const [a, b] = pair.split('|') as [string, string], across = c.env.links.filter((l) => { const e = [c.devices.get(l.a)?.siteId, c.devices.get(l.b)?.siteId]; return e.includes(a) && e.includes(b) })
    if (across.length !== 1 || across[0]!.count > 1) continue
    // A line that the client described is theirs, even if we had to work out which machines sit at its ends.
    const untold = across.filter((l) => isGuess(l) && !l.origin), ws = c.workloadsOf(c.important.filter((p) => c.siteOf(p)?.id === a)), names = `${c.sites.get(a)!.name} and ${c.sites.get(b)!.name}`
    out.push({
      id: `single-carrier:${b}`, area: 'network', explain: 'dwdm', impact: c.ids(ws), severity: 'medium', confidence: 'likely', question: `Is there a second line between ${names}, from another carrier or by another road?`, guessed: untold, title: `${names} ${untold.length ? 'may be' : 'are'} joined by one line`,
      consequence: `When a backhoe or a carrier fault cuts it, copying stops and the second copy falls behind. Nothing looks wrong to the people using the systems. A failure at ${c.sites.get(a)!.name} during that time loses everything since the cut.`,
      evidence: [c.ev('link', across[0]!.id, `The only link recorded between ${names}`)],
    })
  }
  const plain = c.env.links.filter((l) => l.encrypted === false && ['replication', 'wan', 'cloud'].includes(l.purpose))
  if (plain.length) {
    const ws = c.workloadsOf(c.important.filter((p) => c.liveAway(p).length))
    out.push({
      id: 'open-line', area: 'network', impact: c.ids(ws), severity: 'medium', confidence: 'certain', title: 'Data crosses between sites without encryption',
      consequence: 'Anyone with access to the line or to the carrier\'s equipment can read what passes. For personal or card data that is usually a finding in an audit.', evidence: plain.map((l) => c.ev('link', l.id, 'Recorded as not encrypted')),
    })
  }
  return out
}

export function noCabling(c: Ctx): Draft[] {
  if (c.env.links.some((l) => !isProposed(l)) || c.env.devices.length < 2) return [] // cables we added ourselves tell us nothing about theirs
  return [{
    id: 'no-cabling', area: 'network', severity: 'low', confidence: 'ask', impact: c.ids(c.env.workloads), explain: 'dual-fabric', title: 'We do not know how the equipment is connected',
    question: 'Which switches do the servers and storage plug into, and is there a second path for each?', consequence: 'Without the cabling we cannot tell whether one failed switch or cable would stop everything, and that is a common surprise in reviews like this one.',
    evidence: c.env.sites.map((s) => c.ev('site', s.id, `${count(c.env.devices.filter((d) => d.siteId === s.id).length, 'machine')} at ${s.name}, no connections listed`)),
  }]
}

export const hasAutomation = (c: Ctx) => c.hasSoftware((p, text) => p?.category === 'automation' || /ansible|terraform|puppet|\bchef\b|saltstack/i.test(text))
/** What they build and change systems with, by name. */
export const automationTools = (c: Ctx) => [...new Set(c.env.software.map((s) => c.catalog.product(s.productId)?.name ?? s.label ?? '').filter((name) => /ansible|terraform|puppet|\bchef\b|saltstack/i.test(name)))]
export const hasMonitoring = (c: Ctx) => c.hasSoftware((p, text) => p?.category === 'observability' || /instana|nagios|zabbix|datadog|dynatrace|solarwinds|prtg|splunk|grafana|prometheus|storage-insights/i.test(text))

export function operations(c: Ctx): Draft[] {
  const out: Draft[] = [], all = c.ids(c.env.workloads), vios = c.env.partitions.filter((p) => p.kind === 'vios').length
  if (!c.env.devices.length) return out
  if (!hasMonitoring(c)) out.push({
    id: 'monitoring-unknown', area: 'operations', severity: 'low', confidence: 'ask', impact: all, explain: 'observability-signals', title: 'We do not know what tells you that something is wrong',
    question: 'When something slows down or fails at night, who finds out first: you or your users?', consequence: `If users call first, every incident starts late. For ${list(c.env.workloads.map((w) => w.name)) || 'your systems'} the cause can sit in storage, the server or the network, and without shared data each team looks at its own part.`, evidence: c.homeSites.map((s) => c.ev('site', s.id, `No monitoring recorded at ${s.name}`)),
  })
  const systems = c.env.partitions.filter((p) => !isProposed(p)).length
  if (!hasAutomation(c) && systems > 2) out.push({
    id: 'automation-unknown', area: 'operations', severity: 'low', confidence: 'ask', impact: all, explain: 'ansible-how', title: `We do not know how ${count(systems, 'system')} are patched and kept alike`,
    question: 'When a security fix comes out, how long is it before it is on every system, and how do you know it is?', consequence: `Done by hand, each round costs evenings, and one system is always forgotten.${vios ? ' Virtual I/O Servers, consoles and arrays are the ones that usually wait longest.' : ''}`, evidence: c.homeSites.map((s) => c.ev('site', s.id, `No automation recorded at ${s.name}`)),
  })
  const strange = c.env.devices.filter((d) => !c.product(d))
  const named = strange.filter((d) => !d.productId), dark = named.filter((d) => !d.category).map((d) => d.name), dim = named.filter((d) => d.category).map((d) => d.name)
  if (named.length) out.push({
    id: 'unrecognised', area: 'operations', severity: 'low', confidence: 'ask', impact: c.ids(c.workloadsOf(named.flatMap((d) => [...c.on(d.id), ...c.usersOf(d.id)]))), title: [dark.length ? `We could not identify ${brief(dark)}` : '', dim.length ? `${dark.length ? 'do' : 'We do'} not know the model of ${brief(dim)}` : ''].filter(Boolean).join(', and we ').replace('We do not know the model', 'We do not know the exact model'),
    question: `What make and model ${verb(named.map((d) => d.id), 'is', 'are')} ${list(named.map((d) => d.name))}, and what ${verb(named.map((d) => d.id), 'does it', 'do they')} do?`, consequence: 'Support dates, limits and weak points are missing from this review until we know what they are.', evidence: named.map((d) => c.ev('device', d.id, `Listed as "${d.label ?? d.name}"`)),
  })
  return out
}

export function room(c: Ctx): Draft[] {
  return facilities(c.env, c.catalog).flatMap((s) => {
    const loud = s.racks.flatMap((r) => r.warnings.filter((w) => !/power feed/.test(w)).map((w) => ({ r, w }))), site = c.sites.get(s.siteId)!
    if (!loud.length) return []
    const devices = c.env.devices.filter((d) => loud.some((x) => x.r.rackId === d.rackId)), known = c.env.racks.filter((r) => loud.some((x) => x.r.rackId === r.id))
    return [{
      id: `rack-limits:${site.id}`, area: 'facility' as const, severity: 'medium' as const, confidence: 'likely' as const, explain: 'heat-to-cooling', impact: c.ids(c.workloadsOf(devices.flatMap((d) => [...c.on(d.id), ...c.usersOf(d.id)]))), question: `Which cooling and floor loading was the room at ${site.name} built for?`,
      title: `${brief(known.map((r) => r.name), 'racks') || 'A rack'} at ${site.name} ${verb(known.map((r) => r.id), 'is', 'are')} beyond what a rack should carry or cool`, consequence: `${loud.map((x) => x.w).join(' ')} Hot machines slow down first and then switch themselves off.`,
      evidence: known.map((r) => c.ev('rack', r.id, loud.find((x) => x.r.rackId === r.id)!.w)),
    }]
  })
}

/** An application tier that still has its own servers to look after, beside a cluster that could take it. */
export function besideCluster(c: Ctx): Draft[] {
  const nodes = c.env.partitions.filter((p) => p.kind === 'container-node')
  if (!nodes.length) return []
  const found = c.env.workloads.flatMap((w) => {
    const ok = !w.productId || (c.catalog.product(w.productId)?.compat ?? []).some((x) => (x.with === 'red-hat-openshift' || x.with === 'kubernetes') && x.support === 'supported')
    const parts = w.members.filter((m) => m.tier === 'web' || m.tier === 'app').map((m) => c.partitions.get(m.partitionId)!).filter((p) => p && p.kind !== 'container-node' && !['ibm-i', 'ibm-zos'].includes(p.osId ?? ''))
    return ok && parts.length ? [{ w, parts }] : []
  })
  if (!found.length) return []
  const names = list(found.map((x) => x.w.name)), parts = found.flatMap((x) => x.parts)
  return [{
    id: 'beside-cluster', area: 'operations', severity: 'low', confidence: 'likely', impact: c.ids(found.map((x) => x.w)), explain: 'containers-vs-vms', question: `Does the vendor or team behind ${names} support running it in containers?`,
    title: `The application servers of ${brief(found.map((x) => x.w.name), 'applications')} are kept apart from the container cluster you already run`, consequence: `${list(parts.map((p) => p.name))} each ${parts.length > 1 ? 'have' : 'has'} an operating system to patch, back up and watch. The cluster already does that work once for everything on it.`,
    evidence: [...parts.map((p) => c.ev('partition', p.id, `${p.name} is a separate server`)), ...nodes.slice(0, 3).map((p) => c.ev('partition', p.id, `${p.name} is part of the container cluster`))],
  }]
}

export const surroundings = { storageFull, serverFull, syncDistance, singleCarrier, speedMismatch, noSharedSpeed, operations, room, besideCluster, noCabling }
