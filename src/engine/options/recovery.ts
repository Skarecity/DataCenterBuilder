import type { Device, Partition, Site } from '@/model/environment'
import type { Ctx } from '../findings/context'
import { uncovered } from '../findings/recovery'
import { roundTrip } from '../findings/surroundings'
import { list, num, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import type { Build } from './build'
import { arrayModel, keepable, limitOf } from './landing'
import { archOfPart, byArch, dataOf, ensureArray, ensureCloudSite, ensureRecoverySite, ensureServer, ensureStandby, goodServer, recoverySiteOf, replaceArray, serverFor, sized, sleeper } from './place'
import type { Prerequisite, Proposal } from './types'
import { an, are, few, gapOf, levelsFirst, model, names, what } from './words'

/** A second place to run. Each proposal here covers everything important at the site, because half a recovery is none. */

const PVS = 'ibm-power-virtual-server', VPC = 'ibm-cloud-vpc'
const SCRIPTED = { automated: 'The steps for switching over are scripted as part of the project.', rpoMin: 'A usual result with a line of the right size. A slow line makes it worse.' }

/** Virtual machines are copied by the virtualization layer, whatever storage they sit on. */
export function copyMachines(b: Build, vmIds: string[], siteId: string, targetId: string) {
  const vms = b.parts(vmIds), target = b.device(targetId)!, site = b.site(siteId)!
  if (!vms.length) return
  // A cloud service has no processor family on record in every catalog, and then only a server-to-server copy can land on it.
  const kind = b.c.isStorage(target) || b.c.arch(target) ? 'async-mirror' as const : 'db-replication' as const
  b.addProtection({
    name: b.freeName(`Virtual machine copies to ${site.name}`), kind, ...(b.env.software.some((s) => s.productId === 'vmware-vsphere') ? { productId: 'vmware-vsphere' } : {}),
    scope: { partitionIds: vms.map((p) => p.id) }, toDeviceId: targetId, toSiteId: siteId, rpoMin: 15, automated: true, why: SCRIPTED,
  })
}
const crossing = (b: Build, siteId: string) => { const km = b.site(siteId)?.distanceKm; return km ? { distanceKm: km } : {} }
const small = (d: Device | undefined, c: Ctx) => (d ? `${d.name} is ${c.product(d) && c.product(d)!.status !== 'current' ? 'too old or too small' : 'too small'} for this and is replaced.` : undefined)

interface Plan { c: Ctx; home: { id: string; name: string }; parts: Partition[]; there: { id?: string; name: string; km?: number } }
function plans(c: Ctx, found: Raised[]): Plan[] {
  const lost = [...new Set(found.filter((f) => f.ruleId === 'site-loss').map((f) => f.id.slice('site-loss:'.length).replace(/:servers$/, '')))]
  return lost.flatMap((id) => {
    const home = c.sites.get(id), parts = home ? uncovered(c, home.id) : [], site = home && recoverySiteOf(c, home.id)
    return home && parts.length ? [{ c, home, parts, there: site ? { id: site.id, name: site.name, ...(site.distanceKm ? { km: site.distanceKm } : {}) } : { name: 'a rented recovery site' } }] : []
  })
}
/** The servers a plan has to place at the other site, in words. */
function serversNeeded(p: Plan, images = p.parts): { arch: 'power' | 'x86' | 'z'; parts: Partition[]; text: string; productId: string; have?: Device; old?: Device }[] {
  return [...byArch(p.c, p.parts)].map(([arch, parts]) => {
    const have = p.there.id ? goodServer(p.c, p.there.id, arch, parts, images) ?? sleeper(p.c, p.there.id, arch, parts, images) : undefined, m = serverFor(p.c, arch, parts), old = have ? undefined : p.c.env.devices.find((d) => d.siteId === p.there.id && p.c.isServer(d) && p.c.arch(d) === arch && !p.c.on(d.id).some((x) => x.purpose === 'production'))
    return { arch, parts, productId: m.productId, ...(have ? { have } : {}), ...(old ? { old } : {}), text: have ? `${have.name} is there already and can carry ${names(parts)}` : `${an(model(p.c, m.productId))} ${m.open.length ? '' : `with ${num(m.memoryGB)} GB of memory `}for ${names(parts)}${m.open.length ? ', once its size is known' : ''}` }
  })
}
const siteReady = (p: Plan): Prerequisite[] => [p.there.id ? { text: `${p.there.name} has the power, cooling and rack space for the added equipment.`, met: 'unknown' } : { text: 'A room is rented, far enough away that one event does not take both.', met: false }]
const lineReady: Prerequisite = { text: 'The line between the sites can carry the busiest hour of changes. Measure the change rate before ordering it.', met: 'unknown' }

/** Why live storage at both sites is not on the list, when distance is the reason. */
export function tooFar(c: Ctx, a: string, b: string | undefined): string | undefined {
  const trip = b ? roundTrip(c, a, b) : undefined, limit = c.catalog.limit('sync-rtt-max-ms-hyperswap', 1), km = c.catalog.limit('sync-practical-km', 100)
  if (!trip || (trip.ms <= limit && (trip.km ?? 0) <= km)) return undefined
  return `Storage that is live at both sites is not possible here: ${c.sites.get(b!)!.name} is ${trip.km ? `${num(trip.km)} km away, ` : ''}a round trip of ${trip.measured ? '' : 'at least '}${num(trip.ms)} ms, and the limit is ${num(limit)} ms`
}

function replicateAsync(p: Plan): Proposal[] {
  const { c, parts, home, there } = p
  const arrays = new Map<string, Partition[]>()
  for (const x of parts) for (const d of c.storageOf(x)) arrays.set(d.id, [...(arrays.get(d.id) ?? []), x])
  const big = parts.filter((x) => archOfPart(c, x) !== 'x86')
  if (!arrays.size || parts.some((x) => !c.storageOf(x).length && archOfPart(c, x) !== 'x86') || home.id === there.id) return []
  // Arrays that hold Power or Z data replicate themselves. Virtual machines can ride along, or be copied by their own software.
  const weight = (id: string) => dataOf(arrays.get(id)!.filter((x) => !big.length || big.includes(x)))
  const lead = [...arrays.keys()].filter((id) => !big.length || arrays.get(id)!.some((x) => big.includes(x))).sort((a, b) => weight(b) - weight(a))
  const mirrored = (big.length ? lead : lead.slice(0, 1)).map((id) => c.devices.get(id)!), rest = parts.filter((x) => !mirrored.some((d) => arrays.get(d.id)!.includes(x)))
  const swap = mirrored.filter((d) => !keepable(c, d, 'async-replication')), to = new Map(mirrored.map((d) => [d.id, swap.includes(d) ? arrayModel(c, d, 'async-replication') : c.product(d)!.id]))
  const servers = serversNeeded(p), fresh = servers.filter((s) => !s.have), far = tooFar(c, home.id, there.id), targetModel = model(c, to.get(mirrored[0]!.id))
  return [{
    id: 'replicate-async', area: 'recovery', effort: 'months', vendorNeutral: false, products: [...new Set([...to.values(), ...servers.map((s) => s.productId)])], adds: ['async-replication', 'offsite-backup'],
    title: `Keep a running copy at ${there.name}, made by the storage itself`,
    pitch: `${names(mirrored)} ${verb(mirrored.map((d) => d.id), 'sends', 'send')} every change on to a matching array at ${there.name} a few minutes behind, and servers there are ready to start ${what(c, parts)}.${swap.length ? ` ${names(swap)} ${are(swap)} replaced as part of it, because both ends need equipment that can work together.` : ''}`,
    gains: ['The copy is made below the operating system, so it is complete: programs, settings and data together, whatever runs on the servers.', `Nothing is installed on ${names(parts)}, and the application does not wait for the copy.`],
    tradeoffs: [
      `It means buying ${list([`a second ${targetModel}`, ...fresh.map((s) => s.text.replace(/, once its size is known$/, ' of a size still to be worked out'))])}, then paying for support, power and a line for all of it.`,
      'It copies mistakes and encryption as faithfully as good data. Locked copies are still needed beside it.',
      'The copy cannot be used for reports or anything else while it is being kept up to date.',
      ...(big.some((x) => x.osId === 'ibm-i') ? ['IBM i software for the recovery server needs its own licenses or a backup designation. Settle that before ordering.'] : []),
      ...(rest.length ? [`${names(rest)} ${verb(rest.map((x) => x.id), 'is', 'are')} copied by the virtualization software instead, so there are two methods to watch.`] : []),
    ],
    prerequisites: [...siteReady(p), ...swap.map((d) => ({ text: `${d.name} is replaced with ${an(model(c, to.get(d.id)))}, or its maker confirms that it can copy to one.`, met: false as const })), ...servers.flatMap((s) => (s.have ? [] : levelsFirst(c, s.parts, s.productId))), lineReady],
    disruption: `Copying starts while everything runs.${swap.length ? ` Moving off ${names(swap)} needs a short stop for each system, or none where the operating system can mirror to the new array.` : ''} The first full test needs a weekend.`,
    alternatives: [{ id: 'logical-replication' }, { id: 'database-replication' }, { id: 'powervs-recovery' }, ...(far ? [far] : [{ id: 'active-active-storage' }])],
    build(b) {
      const site = ensureRecoverySite(b, home.id), ids = parts.map((x) => x.id), landed = new Map<string, string>()
      for (const d of mirrored) {
        if (!b.device(d.id)) continue
        if (!keepable(b.c, b.device(d.id)!, 'async-replication')) replaceArray(b, d.id, to.get(d.id)!)
        const mine = b.parts(arrays.get(d.id)!.map((x) => x.id)), extra = landed.size ? [] : b.parts(rest.map((x) => x.id)), target = ensureArray(b, site, b.c.product(b.device(d.id))!.id, dataOf([...mine, ...extra]), d.id)
        landed.set(d.id, target)
        b.addLink({ a: d.id, b: target, kind: 'wan', purpose: 'replication', count: 2, speedGb: 1, encrypted: true, ...crossing(b, site), why: { speedGb: 'A starting point. The real figure comes from how much data changes in the busiest hour.' } })
        b.addProtection({ name: b.freeName(`Storage copy to ${b.site(site)!.name}`), kind: 'async-mirror', scope: { partitionIds: mine.map((x) => x.id) }, fromDeviceId: d.id, toDeviceId: target, toSiteId: site, rpoMin: 5, automated: true, why: SCRIPTED })
      }
      for (const [arch, group] of byArch(b.c, b.parts(ids))) ensureServer(b, site, arch, group.map((x) => x.id), `${arch === 'x86' ? 'ESX' : arch === 'z' ? 'Z' : 'POWER'}-DR`)
      if (landed.size) copyMachines(b, rest.map((x) => x.id), site, [...landed.values()][0]!)
      b.joinSites(home.id, site)
    },
  }]
}

const DATABASES = ['oracle-database', 'sap-hana', 'ibm-db2', 'sap-s4hana', 'sap-ecc', 'microsoft-sql-server', 'postgresql', 'mysql', 'mariadb', 'mongodb', 'epic-ehr']
/** The database on a partition, when we were told of one. */
export function databaseOn(c: Ctx, p: Partition): string | undefined {
  const own = c.env.software.find((s) => s.on.kind === 'partition' && s.on.id === p.id && DATABASES.includes(s.productId ?? ''))?.productId
  if (own) return own
  const w = c.env.workloads.find((x) => DATABASES.includes(x.productId ?? '') && x.members.some((m) => m.partitionId === p.id && (m.tier === 'db' || m.tier === 'all')))
  return w && (/^sap-/.test(w.productId!) ? 'sap-hana' : w.productId)
}
const METHOD: Record<string, string> = { 'oracle-database': 'Oracle Data Guard', 'sap-hana': 'HANA system replication', 'ibm-db2': 'Db2 HADR', 'microsoft-sql-server': 'Always On availability groups', postgresql: 'PostgreSQL streaming replication', mysql: 'MySQL replication', mariadb: 'MariaDB replication', mongodb: 'A MongoDB replica set' }
const REPLICATORS = ['precisely-assure-mimix', 'maxava-ha', 'rocket-icluster']
const replicator = (c: Ctx) => REPLICATORS.find((x) => c.installed(x).length) ?? REPLICATORS[0]!

/** One protection for each partition that runs a live second copy, with the standby partition it needs. */
export function copyDatabases(b: Build, ids: string[], hostId: string, siteId: string, purpose: 'ha' | 'dr') {
  for (const p of b.parts(ids)) {
    ensureStandby(b, p, hostId, purpose)
    const db = databaseOn(b.c, p), ibmi = p.osId === 'ibm-i', where = purpose === 'ha' ? b.device(hostId)!.name : b.site(siteId)!.name
    b.addProtection({ name: b.freeName(`${ibmi ? 'Journal replication' : METHOD[db ?? ''] ?? 'Replication by the operating system'} of ${p.name} to ${where}`), kind: ibmi ? 'logical-replication' : db ? 'db-replication' : 'async-mirror', ...(ibmi ? { productId: replicator(b.c) } : db ? { productId: db } : {}), scope: { partitionIds: [p.id] }, fromDeviceId: p.deviceId, toDeviceId: hostId, toSiteId: siteId, rpoMin: 5, automated: true, why: SCRIPTED })
  }
}

function replicateSoftware(p: Plan): Proposal[] {
  const { c, parts, home, there } = p, big = parts.filter((x) => archOfPart(c, x) !== 'x86' || databaseOn(c, x)), ibmi = big.filter((x) => x.osId === 'ibm-i'), plain = big.filter((x) => x.osId !== 'ibm-i' && !databaseOn(c, x)), data = big.filter((x) => !plain.includes(x))
  if (!data.length || plain.some((x) => x.osId !== 'ibm-aix')) return [] // AIX can mirror a volume group to another machine by itself
  const vms = parts.filter((x) => !big.includes(x)), servers = serversNeeded(p, vms), fresh = servers.filter((s) => !s.have), tool = replicator(c), dbs = [...new Set(big.map((x) => databaseOn(c, x)).filter((x): x is string => !!x))], old = fresh.map((s) => small(s.old, c)).filter(Boolean)
  return [{
    id: ibmi.length ? 'logical-replication' : 'database-replication', area: 'recovery', effort: 'months', vendorNeutral: true, products: [...(ibmi.length ? [tool] : []), ...dbs, ...servers.map((s) => s.productId)], adds: ['logical-replication', 'dr-orchestration'],
    title: ibmi.length ? `Keep a live second IBM i at ${there.name}, fed from the journals` : `Let the database keep its own live copy at ${there.name}`,
    pitch: `${ibmi.length ? 'Software' : list(dbs.map((d) => METHOD[d] ?? c.catalog.nameOf(d)))} reads each change to ${names(data)} as it is made and repeats it on a running copy at ${there.name}. The storage at the two sites can be of any make.`,
    gains: ['The copy is a running system, so it can take reports and saves off the main one.', ibmi.length ? `The operating system on the copy can be upgraded and tested first, and then users move across. That shortens the stop for an upgrade to minutes.` : 'Block damage on one side is noticed instead of copied.', 'Only changed records cross the line, so it needs far less of it than copying whole disks.'],
    tradeoffs: [
      `It means ${list([...fresh.map((s) => s.text.replace(/, once its size is known$/, '')), 'a second set of software licenses'])}.${fresh.some((s) => /once its size is known$/.test(s.text)) ? ' The size of the server is still to be worked out.' : ''}`, ...old as string[],
      ibmi.length ? 'What is not journaled is not copied. Someone has to check every week that nothing was left out, and fix what fell behind.' : 'Only the database is copied. Programs, files and settings beside it need a copy of their own.',
      'A deleted table is deleted on the copy a moment later. Locked copies are still needed beside it.',
      ...(plain.length ? [`${names(plain)} ${verb(plain.map((x) => x.id), 'has', 'have')} no database to do this, so AIX itself copies ${plain.length > 1 ? 'their' : 'its'} files. That is a second method to watch.`] : []),
      ...(vms.length ? [`${names(vms)} ${verb(vms.map((x) => x.id), 'is', 'are')} copied by the virtualization software, which is a second method to watch.`] : []),
      ...(ibmi.length ? limitOf(c.catalog, tool, /processor, memory/i) : []),
    ],
    prerequisites: [...siteReady(p), ...(ibmi.length ? [{ text: `Everything that matters on ${names(ibmi)} is journaled.`, met: 'unknown' as const }] : [{ text: 'The database edition in use includes this kind of replication.', met: 'unknown' as const }]), ...fresh.flatMap((s) => [...levelsFirst(c, s.parts.filter((x) => vms.includes(x)), s.productId), ...gapOf(c, s.parts.filter((x) => big.includes(x)), s.productId)]), lineReady],
    disruption: 'The first copy is loaded from a backup while users work. A planned switch, with users on the second system for a day, proves it.',
    alternatives: [{ id: 'replicate-async' }, { id: 'powervs-recovery' }, ...(ibmi.length ? ['MIMIX, Maxava HA and Rocket iCluster do the same job. Compare them on your own objects before choosing'] : [])],
    build(b) {
      const site = ensureRecoverySite(b, home.id)
      for (const [arch, group] of byArch(b.c, b.parts(parts.map((x) => x.id)))) {
        const ids = group.map((x) => x.id), host = ensureServer(b, site, arch, ids, `${arch === 'x86' ? 'ESX' : arch === 'z' ? 'Z' : 'POWER'}-DR`, ids.filter((x) => vms.some((y) => y.id === x)))
        copyDatabases(b, ids.filter((x) => big.some((y) => y.id === x)), host, site, 'dr')
        copyMachines(b, ids.filter((x) => vms.some((y) => y.id === x)), site, host)
      }
      b.joinSites(home.id, site)
    },
  }]
}

/** The cloud where the data of these systems already has a live copy. */
function landing(p: Plan): Site | undefined {
  const mates = p.c.workloadsOf(p.parts).flatMap((w) => w.members.map((m) => p.c.partitions.get(m.partitionId)).filter((x): x is Partition => !!x))
  return mates.flatMap((x) => p.c.liveAway(x).map((y) => p.c.targetSite(y, x))).find((s) => s?.kind === 'cloud' && p.c.env.devices.some((d) => d.siteId === s.id && d.productId === PVS))
}
/** `into`: a cloud that is in use for recovery already, and only lacks some of the systems. */
function cloudRecovery(p: Plan, into?: Site): Proposal[] {
  const { c, parts, home } = p, groups = byArch(c, parts), power = groups.get('power') ?? [], vms = groups.get('x86') ?? []
  if (!power.length || groups.has('z')) return []
  const ibmi = power.filter((x) => x.osId === 'ibm-i'), images = power.filter((x) => x.osId !== 'ibm-i' && !databaseOn(c, x)), lifts = [...levelsFirst(c, images, PVS), ...gapOf(c, power.filter((x) => !images.includes(x)), PVS)]
  return [{
    id: 'powervs-recovery', area: 'recovery', effort: 'weeks', vendorNeutral: false, products: [PVS, 'ibm-cloud', ...(vms.length ? [VPC] : []), ...(ibmi.length ? [replicator(c)] : [])], adds: ['cloud-dr', 'logical-replication', 'capacity-on-demand'],
    title: into ? `Add ${few(parts, 'systems')} to the recovery at ${into.name}` : 'Recover in IBM Power Virtual Server instead of a second building',
    pitch: `${into ? `The data of ${what(c, parts)} is there already. ` : ''}Small copies of ${names(power)} run on Power servers in IBM's cloud and take in every change. On the day they are needed, they are raised to full size.${vms.length ? ` ${names(vms)} ${verb(vms.map((x) => x.id), 'waits', 'wait')} beside them on x86 in the same cloud.` : ''}`,
    gains: [into ? 'Everything needed on the day is in one place, and nothing has to be built from memory.' : 'No second set of hardware to buy, house and replace every few years.', 'A test can run on full-size copies for a day and then be shrunk again, so testing twice a year is affordable.', ...(lifts.length || !levelsFirst(c, power, serverFor(c, 'power', power).productId).length ? [] : [`It still runs ${[...new Set(power.map((x) => x.osVersion))].join(' and ')}, so the copy can run the same operating system as today.`])],
    tradeoffs: [
      'The monthly bill never stops, and it rises sharply for as long as you run there. Ask for the price of a full month in recovery, not just of standing by.',
      ...limitOf(c.catalog, PVS, /no storage replication from a client array/i), ...limitOf(c.catalog, PVS, /nothing is backed up unless/i),
      `Users reach it over a line to the cloud. Programs that make many small round trips to ${what(c, power)} from the office will feel the distance.`,
      ...(p.there.id && !into ? [`${p.there.name} no longer has a part in the recovery, unless its people and network are used as the way in.`] : []),
    ],
    prerequisites: [{ text: 'A region can be chosen that suits your rules on where data may be kept.', met: 'unknown' }, ...lifts, ...(ibmi.length ? [{ text: `Everything that matters on ${names(ibmi)} is journaled.`, met: 'unknown' as const }] : []), { text: 'Licenses for your applications allow them to run on a cloud server.', met: 'unknown' }, lineReady],
    disruption: 'None for users while it is set up. The first copy can travel on tape or a storage device if the line is thin. A planned switch proves it.',
    alternatives: [{ id: 'logical-replication' }, { id: 'replicate-async' }, 'A provider that runs Power servers in its own data center works the same way'],
    build(b) {
      const site = into?.id ?? ensureCloudSite(b, 'IBM Cloud', 'ibm-cloud'), group = (ids: Partition[]) => b.parts(ids.map((x) => x.id)), power2 = group(power), vms2 = group(vms)
      const host = (productId: string, name: string, on: Partition[], arch: 'power' | 'x86') => b.env.devices.find((d) => d.siteId === site && d.productId === productId)?.id ?? (() => { const m = serverFor(b.c, arch, on); return b.addDevice({ name: b.freeName(name), siteId: site, productId, category: 'cloud-compute', role: 'Recovery capacity', ...sized(m.open, { coresInstalled: m.coresInstalled, memoryGB: m.memoryGB }, { memoryGB: `What ${names(on)} would be raised to on the day. Until then only the small copies are paid for.` }) }) })()
      const link = (id: string) => { const edge = b.networkEdge(home.id); if (edge) b.addLink({ a: edge, b: id, kind: 'wan', purpose: 'cloud', count: 2, speedGb: 1, encrypted: true, why: { speedGb: 'A starting point. The real figure comes from how much data changes in the busiest hour.' } }) }
      if (power2.length) { const id = host(PVS, 'Power Virtual Server', power2, 'power'); link(id); b.liftFor(images.map((x) => x.id), PVS); copyDatabases(b, power2.map((x) => x.id), id, site, 'dr') }
      if (vms2.length) { const id = host(VPC, 'IBM Cloud VPC', vms2, 'x86'); link(id); copyMachines(b, vms2.map((x) => x.id), site, id) }
    },
  }]
}

function recoveryServers(c: Ctx, found: Raised[]): Proposal[] {
  return found.filter((f) => f.ruleId === 'recovery-server').flatMap((f): Proposal[] => {
    const [, siteId, arch] = f.id.split(':') as [string, string, 'power' | 'x86' | 'z'], site = c.sites.get(siteId)!, parts = c.important.filter((p) => archOfPart(c, p) === arch && c.isVital(c.workloadsOf([p])) && c.siteOf(p)?.id !== siteId), m = serverFor(c, arch, parts), old = c.env.devices.find((d) => d.siteId === siteId && c.isServer(d) && c.arch(d) === arch)
    if (sleeper(c, siteId, arch, parts)) return [] // the cores are there already: see activate.ts
    return [{
      id: `recovery-server:${siteId}:${arch}`, area: 'recovery', effort: 'weeks', vendorNeutral: arch === 'x86', products: [m.productId], adds: [],
      title: `Put a server at ${site.name} that can carry ${few(parts, 'systems')}`,
      pitch: `${an(model(c, m.productId)).replace(/^a/, 'A')} with ${num(m.memoryGB)} GB of memory${m.coresActive ? ` and ${m.coresActive} active cores` : ''}${old ? ` takes the place of ${old.name}` : ''}, sized for ${what(c, parts)} as ${c.workloadsOf(parts).length > 1 ? 'they run' : 'it runs'} today.`,
      gains: [`${what(c, parts)} could run at ${site.name} at normal speed, not just start.`, 'Between emergencies it can carry test and development systems, so it is not idle money.'],
      tradeoffs: ['It is only a place to run. Without a current copy of the data beside it, recovery still starts from tapes or backups.', 'It needs the same upgrades and patches as production, or it will not be able to take over when it matters.', 'Operating system and application licenses for a second server are often the larger part of the cost.'],
      prerequisites: [{ text: `${site.name} has the power, cooling and rack space for it.`, met: 'unknown' }, ...levelsFirst(c, parts, m.productId)],
      disruption: 'None for users. Test systems on the old machine are stopped while they move.', alternatives: [{ id: 'powervs-recovery' }, ...(arch === 'power' ? ['A used Power10 server costs less and still runs older operating system levels, but it can no longer be ordered new'] : [])],
      build: (b) => void ensureServer(b, siteId, arch, parts.map((p) => p.id), `${arch === 'x86' ? 'ESX' : arch === 'z' ? 'Z' : 'POWER'}-DR`),
    }]
  })
}

export const recovery = (c: Ctx, found: Raised[]): Proposal[] => [
  // Most clients have one site to protect. A second one gets its own set, told apart by its name.
  ...plans(c, found).flatMap((p, i) => (landing(p) ? cloudRecovery(p, landing(p)) : [...replicateAsync(p), ...replicateSoftware(p), ...cloudRecovery(p)]).map((x) => (i ? { ...x, id: `${x.id}:${p.home.id}`, title: `${x.title}, for ${p.home.name}` } : x))),
  ...recoveryServers(c, found),
]
