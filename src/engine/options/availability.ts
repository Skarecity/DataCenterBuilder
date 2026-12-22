import type { Device, Partition } from '@/model/environment'
import { hasHostCover, thinPaths } from '../findings/availability'
import type { Ctx } from '../findings/context'
import { bestLevel } from '../findings/lifecycle'
import { either, list, num, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import type { Build } from './build'
import { limitOf, roundMemory } from './landing'
import { addVios, ensureServer, ensureStandby, serverFor, sized } from './place'
import { copyDatabases, copyMachines, databaseOn } from './recovery'
import type { Prerequisite, Proposal } from './types'
import { an, few, gapOf, levelsFirst, lowFirst, model, names, tooLow, unsized, what } from './words'

/** A second one of whatever stops the business when it fails. */

type Arch = 'power' | 'x86' | 'z'
const outside = (c: Ctx, p: Partition) => c.storageOf(p).length > 0
const peersOf = (c: Ctx, d: Device) => c.env.devices.filter((o) => o.id !== d.id && o.siteId === d.siteId && c.isServer(o) && c.arch(o) === c.arch(d))
/** Hosts with important work that nothing would restart elsewhere. */
function exposed(c: Ctx): { d: Device; arch: Arch; parts: Partition[]; peers: Device[] }[] {
  return c.env.devices.filter((d) => c.isServer(d) && c.sites.get(d.siteId)?.kind !== 'cloud').map((d) => ({ d, arch: c.arch(d) ?? 'x86' as Arch, parts: c.important.filter((p) => p.deviceId === d.id && !hasHostCover(c, p)), peers: peersOf(c, d) })).filter((x) => x.parts.length)
}
const HYPERVISORS = ['vmware-vsphere', 'microsoft-hyper-v', 'nutanix-ahv', 'openshift-virtualization']
const restarter = (c: Ctx, arch: Arch) => (arch === 'power' ? 'ibm-vmrm-ha' : arch === 'x86' ? HYPERVISORS.find((x) => c.installed(x).length) : undefined)
const restartName = (c: Ctx, arch: Arch) => (arch === 'power' ? model(c, 'ibm-vmrm-ha') : arch === 'z' ? 'Automatic restart' : restarter(c, arch) ? `${model(c, restarter(c, arch))} restart` : 'Hypervisor restart')
function restartOn(b: Build, arch: Arch, ids: string[], to?: string) {
  const id = restarter(b.c, arch)
  b.addProtection({ name: b.freeName(restartName(b.c, arch)), kind: arch === 'z' ? 'cluster-ha' : 'restart-ha', ...(id ? { productId: id } : {}), scope: { partitionIds: ids }, ...(to ? { toDeviceId: to } : {}), automated: true, why: { automated: 'The software notices the failure and restarts by itself.' } })
}

function restart(c: Ctx): Proposal[] {
  const all = exposed(c).filter((x) => x.peers.length && x.arch !== 'z').map((x) => ({ ...x, parts: x.parts.filter((p) => outside(c, p)) })).filter((x) => x.parts.length)
  if (!all.length) return []
  const parts = all.flatMap((x) => x.parts), arches = [...new Set(all.map((x) => x.arch))], peers = [...new Set(all.flatMap((x) => x.peers))], mutual = peers.every((d) => all.some((x) => x.d.id === d.id)), ids = arches.map((a) => restarter(c, a)).filter((x): x is string => !!x)
  return [{
    id: 'restart-ha', area: 'availability', effort: 'weeks', vendorNeutral: !arches.includes('power'), products: ids, title: `Let ${few(parts, 'systems')} restart by ${parts.length > 1 ? 'themselves' : 'itself'} ${mutual ? (peers.length < 3 ? `when ${either(peers.map((d) => d.name))} fails` : 'when a server fails') : `on ${few(peers)}`}`,
    pitch: `${list(arches.map((a) => restartName(c, a)))} watches the servers. When one stops, it starts the same systems on another, from the same storage, usually within minutes.`,
    gains: ['It uses servers you already have.', 'The same function moves running systems away before maintenance, so firmware updates no longer need a planned stop.', 'There is only one copy of each system to patch, unlike a cluster.'],
    tradeoffs: [...ids.flatMap((id) => limitOf(c.catalog, id, /boot|cold start|restart/i)), 'It does not help when the operating system or the data itself is damaged, because the same disks are started again.', 'Memory has to stay free on the other servers for the day it is needed.', ...(c.installed('oracle-database').length || parts.some((p) => databaseOn(c, p) === 'oracle-database') ? ['Oracle counts every server the database could start on. Check the license before turning it on.'] : [])],
    prerequisites: [{ text: mutual ? `${names(peers)} can see the same disks and networks.` : `${names(peers)} can see the same disks and networks as ${names(all.map((x) => x.d))}.`, met: 'unknown' }, { text: 'Enough memory is free on the servers that stay up.', met: all.every((x) => x.peers.every((d) => d.config.memoryGB)) ? all.every((x) => x.peers.reduce((n, d) => n + d.config.memoryGB! - c.on(d.id).reduce((m, p) => m + (p.memoryGB ?? 0), 0), 0) >= x.parts.reduce((n, p) => n + (p.memoryGB ?? 0), 0)) : 'unknown' }],
    disruption: 'None for users. Test it once with a system that nobody needs.', alternatives: [{ id: 'power-cluster' }],
    build(b) {
      for (const a of arches) {
        const mine = all.filter((x) => x.arch === a && b.device(x.d.id))
        for (const d of new Set(mine.flatMap((x) => x.peers.map((p) => p.id)))) b.attachSan(d, false)
        const ids = b.parts(mine.flatMap((x) => x.parts.map((p) => p.id))).map((p) => p.id)
        if (ids.length) restartOn(b, a, ids)
      }
    },
  }]
}

function secondServer(c: Ctx): Proposal[] {
  const all = exposed(c).filter((x) => !x.peers.length)
  if (!all.length) return []
  const parts = all.flatMap((x) => x.parts), plan = all.map((x) => ({ ...x, m: serverFor(c, x.arch, x.parts) })), inside = parts.filter((p) => !outside(c, p)), z = all.some((x) => x.arch === 'z'), licensed = [...new Set(parts.map((p) => p.osId))].some((o) => o === 'ibm-i' || o === 'ibm-aix')
  return [{
    id: 'second-server', area: 'availability', effort: 'weeks', vendorNeutral: all.every((x) => x.arch === 'x86'), products: [...new Set(plan.flatMap((x) => [x.m.productId, restarter(c, x.arch)]).filter((x): x is string => !!x))],
    title: `Add a second server beside ${few(all.map((x) => x.d))}`,
    pitch: `${plan.map((x) => `${an(model(c, x.m.productId)).replace(/^a/, 'A')} ${x.m.open.length ? '' : `with ${num(x.m.memoryGB)} GB of memory `}can take over ${names(x.parts)}.${x.m.open.length ? ` ${unsized(x.m.open)}` : ''}`).join(' ')} ${inside.length ? 'The data on internal disks is copied to it all the time.' : z ? 'Both machines see the same storage and share the work.' : 'It uses the same storage, so systems restart on it within minutes.'}`,
    gains: ['Firmware updates and repairs can be done in working hours, by moving the work aside first.', 'It can carry test and development while nothing is wrong.'],
    tradeoffs: ['It is a full second server to buy, power, patch and support.', ...(licensed ? ['Operating system and application licenses may be needed for the second server too. Ask about backup or failover terms before comparing prices.'] : []), 'It stands in the same building. A fire or a long power cut still takes both.', ...(inside.length ? [] : ['Both servers share the storage, so losing the array still stops everything.'])],
    prerequisites: [...plan.flatMap((x) => [...levelsFirst(c, x.parts.filter((p) => !inside.includes(p) || x.arch === 'x86'), x.m.productId), ...gapOf(c, x.parts.filter((p) => inside.includes(p) && x.arch !== 'x86'), x.m.productId)]), { text: 'There is rack space, power and a free port on each switch.', met: 'unknown' }], disruption: 'None while it is installed. One planned test, moving the work across and back, proves it.', alternatives: [{ id: 'power-cluster' }, { id: 'powervs-recovery' }, 'A maintenance contract with parts on site within four hours costs far less, and leaves you waiting for the repair'],
    build(b) {
      for (const x of all) {
        const now = b.device(x.d.id), ids = b.parts(x.parts.map((p) => p.id)).filter((p) => !hasHostCover(b.c, p)).map((p) => p.id)
        if (!now || !ids.length) continue
        const out = ids.filter((p) => outside(b.c, b.part(p)!)), own = ids.filter((p) => !out.includes(p)), id = ensureServer(b, now.siteId, x.arch, ids, `${x.arch === 'power' ? 'POWER' : x.arch === 'z' ? 'Z' : 'ESX'}-2`, x.arch === 'x86' ? ids : out)
        if (out.length) restartOn(b, x.arch, out, id)
        const live = own.filter((p) => x.arch !== 'x86' || databaseOn(b.c, b.part(p)!)), copied = own.filter((p) => !live.includes(p))
        if (live.length) copyDatabases(b, live, id, now.siteId, 'ha')
        if (copied.length) copyMachines(b, copied, now.siteId, id)
      }
    },
  }]
}

/** Partitions at the main site that a cluster could protect, with the machine that would hold the other half. */
function pairs(c: Ctx, oses: string[]) {
  return exposed(c).filter((x) => x.arch === 'power').map((x) => ({ ...x, parts: x.parts.filter((p) => oses.includes(p.osId ?? '') && outside(c, p)) })).filter((x) => x.parts.length && c.isVital(c.workloadsOf(x.parts)))
}
const liftLow = (b: Build, ids: string[], productId: string) => { for (const x of tooLow(b.c, b.parts(ids), productId)) { const to = bestLevel(b.catalog, x.osId, b.c.hostOf(x.parts[0]!), b.today, x.from)?.v.version; if (to) b.liftTo(x.parts.map((p) => p.id), to, `${b.catalog.nameOf(productId)} needs ${x.min} or later.`) } }
const partner = (b: Build, x: { d: Device; peers: Device[] }, ids: string[]) => { const siteId = b.device(x.d.id)!.siteId, id = x.peers.find((d) => b.device(d.id))?.id ?? ensureServer(b, siteId, 'power', ids, 'POWER-2', []); b.attachSan(id, false); return id }
const placeFor = (c: Ctx, all: ReturnType<typeof pairs>): Prerequisite[] => all.flatMap((x): Prerequisite[] => (x.peers.length ? [{ text: `${x.peers[0]!.name} has room for the second half of ${names(x.parts)}.`, met: 'unknown' }] : [{ text: `A second Power server is bought, about ${an(model(c, serverFor(c, 'power', x.parts).productId))}.`, met: false }]))

function cluster(c: Ctx): Proposal[] {
  const all = pairs(c, ['ibm-i', 'ibm-aix'])
  if (!all.length) return []
  const parts = all.flatMap((x) => x.parts), ids = [...new Set(parts.map((p) => (p.osId === 'ibm-i' ? 'ibm-powerha-i' : 'ibm-powerha-aix')))], ibmi = ids.includes('ibm-powerha-i')
  return [{
    id: 'power-cluster', area: 'availability', effort: 'months', vendorNeutral: false, products: ids, title: `Cluster ${few(parts, 'systems')} across two servers with PowerHA`,
    pitch: `A second partition stands ready on another server with its own operating system. PowerHA watches the application as well as the machine, and moves disks, address and application across when either fails.`,
    gains: ['It also covers a failed operating system or a hung application, which a plain restart does not.', 'Operating system updates go on the standby first, so users see only the few minutes of the switch.'],
    tradeoffs: ids.flatMap((id) => [...limitOf(c.catalog, id, /independent storage pool|cluster administration/i), ...limitOf(c.catalog, id, /separate licen[cs]e|stop and restart/i), ...limitOf(c.catalog, id, /copies logical damage/i)]).filter((x) => !/kept alike/i.test(x)).concat('Two operating systems have to be kept alike by hand or by automation. Clusters fail most often because the two sides have drifted apart, so failover has to be tested.'),
    prerequisites: [...placeFor(c, all), ...ids.flatMap((id) => lowFirst(c, parts, id)), { text: `The vendor of ${what(c, parts)} supports it in a cluster.`, met: 'unknown' }], disruption: `${ibmi ? 'Moving the application into its own storage pool is a project in itself, with one longer stop at the end.' : 'One planned stop to put the application under control of the cluster.'}`, alternatives: [{ id: 'restart-ha' }, { id: 'second-server' }, { id: 'db2-mirror' }],
    build(b) {
      for (const x of all.filter((y) => b.device(y.d.id))) for (const p of b.parts(x.parts.map((q) => q.id))) {
        const product = p.osId === 'ibm-i' ? 'ibm-powerha-i' : 'ibm-powerha-aix'
        liftLow(b, [p.id], product)
        const to = partner(b, x, x.parts.map((q) => q.id)), half = ensureStandby(b, b.part(p.id)!, to, 'ha')
        b.change('partitions', half, { storage: p.storage.map(({ deviceId, via }) => ({ deviceId, via })) })
        b.addProtection({ name: b.freeName(`PowerHA cluster for ${p.name}`), kind: 'cluster-ha', productId: product, scope: { partitionIds: [p.id] }, fromDeviceId: p.deviceId, toDeviceId: to, automated: true })
      }
    },
  }]
}

function db2Mirror(c: Ctx): Proposal[] {
  const all = pairs(c, ['ibm-i'])
  if (!all.length) return []
  const parts = all.flatMap((x) => x.parts), id = 'ibm-db2-mirror', km = c.catalog.limit('db2-mirror-max-m', 10000) / 1000
  return [{
    id: 'db2-mirror', area: 'availability', effort: 'months', vendorNeutral: false, products: [id], title: `Run ${few(parts, 'systems')} on two servers at once with Db2 Mirror`,
    pitch: `Both partitions are live and hold the same database. Each change is written on both before it counts, so users on one side carry on when the other side stops.`, gains: ['No switch, no restart, and no finished work lost when one server or its storage fails.', 'Operating system upgrades can be done one side at a time.'],
    tradeoffs: [...limitOf(c.catalog, id, /full sets/i), ...limitOf(c.catalog, id, /replicated write waits/i), ...limitOf(c.catalog, id, /assume they are alone/i), ...limitOf(c.catalog, id, /logical errors/i), ...limitOf(c.catalog, id, /special adapters/i), `Both servers have to stand within ${num(km)} km, so it is not a recovery site.`],
    prerequisites: [...placeFor(c, all), ...lowFirst(c, parts, id), { text: `The application behind ${what(c, parts)} has been checked for running on two systems at once. Few packages are ready without changes.`, met: 'unknown' }], disruption: 'One longer stop to copy the system, then months of testing before both sides take users.', alternatives: [{ id: 'power-cluster' }, { id: 'second-server' }, { id: 'restart-ha' }],
    build(b) {
      for (const x of all.filter((y) => b.device(y.d.id))) for (const p of b.parts(x.parts.map((q) => q.id))) {
        liftLow(b, [p.id], id)
        const to = partner(b, x, x.parts.map((q) => q.id)), now = b.part(p.id)!, half = ensureStandby(b, now, to, 'ha')
        b.change('partitions', half, { cores: now.cores, storage: p.storage.map(({ deviceId, via, usableTB }) => ({ deviceId, via, ...(usableTB ? { usableTB } : {}) })) }, { cores: 'Both halves carry users, so both are full size.' })
        b.addProtection({ name: b.freeName(`Db2 Mirror for ${p.name}`), kind: 'db-active-active', productId: id, scope: { partitionIds: [p.id] }, fromDeviceId: p.deviceId, toDeviceId: to, rpoMin: 0, automated: true })
      }
    },
  }]
}

function secondVios(c: Ctx): Proposal[] {
  const all = c.env.devices.flatMap((d) => { const v = c.on(d.id).filter((p) => p.kind === 'vios'); return v.length === 1 && c.on(d.id).length > 1 ? [{ d, v: v[0]! }] : [] })
  if (!all.length) return []
  const users = all.flatMap((x) => c.on(x.d.id).filter((p) => p.kind !== 'vios')), gb = (d: Device) => (d.config.memoryGB ? d.config.memoryGB - c.on(d.id).reduce((n, p) => n + (p.memoryGB ?? 0), 0) : undefined), tight = all.some((x) => { const f = gb(x.d); return f !== undefined && f < (x.v.memoryGB ?? 8) })
  return [{
    id: 'second-vios', area: 'availability', effort: 'days', vendorNeutral: false, products: ['ibm-vios'], title: `Add a second Virtual I/O Server to ${few(all.map((x) => x.d))}`,
    pitch: `Half of the adapters move to a new partition, and ${names(users)} ${verb(users.map((p) => p.id), 'gets', 'get')} a path through each. One can then restart while the other carries the traffic.`, gains: ['Virtual I/O Servers can be patched during the day, so they will be.', 'A failed adapter card no longer takes every system on the server with it.', 'The software is part of PowerVM, so there is no license to buy for it.'],
    tradeoffs: ['It takes processor and memory away from the systems on the server.', 'The server needs enough adapters to share out. If there is one of each, cards have to be bought.', 'Both have to be kept at the same level and set up alike.'],
    prerequisites: [{ text: `${names(all.map((x) => x.d))} ${verb(all.map((x) => x.d.id), 'has', 'have')} ${num(Math.max(...all.map((x) => x.v.memoryGB ?? 8)))} GB of memory free.`, met: all.every((x) => gb(x.d) !== undefined) ? !tight : 'unknown' }, { text: 'There are at least two storage adapters and two network adapters in different slots.', met: 'unknown' }],
    disruption: 'Paths can be added while systems run in most cases. Moving an adapter that is in use needs a short stop, so plan one evening.', alternatives: [{ id: 'refresh:power' }],
    build(b) { for (const x of all) { const v = b.part(x.v.id); if (v && b.c.on(x.d.id).filter((p) => p.kind === 'vios').length === 1) addVios(b, x.d.id, /1$/.test(v.name) ? v.name.replace(/1$/, '2') : `${v.name}-2`, v) } },
  }]
}

function secondFabric(c: Ctx): Proposal[] {
  const thin = thinPaths(c), over = thin.filter((x) => x.parts.some((p) => p.storage.some((s) => s.deviceId === x.array.id && !['iscsi', 'nfs', 'smb', 'nvme-of'].includes(s.via))))
  const eth = thin.filter((x) => !over.includes(x))
  return [...(over.length ? twinFabric(c, over) : []), ...(eth.length ? secondPort(c, eth, over.length > 0) : [])]
}
type Thin = ReturnType<typeof thinPaths>
function twinFabric(c: Ctx, over: Thin): Proposal[] {
  const hosts = [...new Set(over.map((x) => x.host))], arrays = [...new Set(over.map((x) => x.array))], via = [...new Set(over.flatMap((x) => x.via))].map((x) => c.devices.get(x)!)
  return [{
    id: 'second-fabric', area: 'availability', effort: 'weeks', vendorNeutral: true, products: [...new Set(via.map((d) => d.productId).filter((x): x is string => !!x))], title: `Give ${few(hosts)} a second, separate route to ${few(arrays)}`,
    pitch: `${via.length ? `A twin of ${names(via)} forms a second storage network that shares nothing with the first` : 'Two small switches, or a second direct cable, remove the single route'}. Every server and array is connected to both.`, gains: ['A failed switch, cable or adapter goes unnoticed by users.', 'Switches can be updated one at a time, in working hours.'],
    tradeoffs: ['It needs a switch, cables, and a free port on each server and array, or new adapters.', 'Path software has to be set up and tested on every system. Without it, the second route is there but unused.'],
    prerequisites: [{ text: `${names([...hosts, ...arrays])} ${[...hosts, ...arrays].length > 1 ? 'each have' : 'has'} a free storage port on a second adapter.`, met: 'unknown' }], disruption: 'None if ports are free. New adapters may need a stop of the server.', alternatives: ['For one or two servers, direct cables to both controllers of the array do the same for less, as long as nothing else has to join'],
    build(b) { for (const d of [...hosts, ...arrays]) if (b.device(d.id)) b.attachSan(d.id) },
  }]
}

/** Storage over Ethernet, with two switches in the room and a machine that is plugged into only one of them. */
function secondPort(c: Ctx, thin: Thin, both: boolean): Proposal[] {
  const cables = (d: Device) => c.env.links.filter((l) => [l.a, l.b].includes(d.id)), switches = c.env.devices.filter((d) => c.is(d, 'lan-switch'))
  const short = [...new Set(thin.flatMap((x) => [x.array, x.host]))].flatMap((d) => {
    const used = switches.filter((s) => cables(d).some((l) => [l.a, l.b].includes(s.id))), free = switches.find((s) => s.siteId === d.siteId && !used.includes(s))
    return used.length === 1 && free ? [{ d, free, like: cables(d).find((l) => [l.a, l.b].includes(used[0]!.id))! }] : []
  })
  if (!short.length) return []
  const ds = short.map((x) => x.d), to = [...new Set(short.map((x) => x.free))]
  return [{
    id: both ? 'second-fabric:ethernet' : 'second-fabric', area: 'availability', effort: 'days', vendorNeutral: true, products: [], title: `Connect ${few(ds)} to ${few(to)} as well`,
    pitch: `Both switches are there already. A cable from ${names(ds)} to ${names(to)}, on a second port or controller, gives the storage traffic its second route.`, gains: ['A failed switch, cable or port goes unnoticed by users.', 'Switches can be updated one at a time, in working hours.'],
    tradeoffs: ['It needs a free port on both ends, at the same speed as the first.', 'Each path wants its own network range, and path software has to be set up and tested on every server.', 'Users and storage still share the same two switches, so a fault in their common settings can stop both.'],
    prerequisites: [{ text: `${names(ds)} ${verb(ds.map((d) => d.id), 'has', 'have')} a free port on another controller or adapter.`, met: 'unknown' }, { text: 'The cable is really missing, and was not only left out of the list.', met: 'unknown' }],
    disruption: 'None. The new path is added beside the one in use.', alternatives: ['Two small switches for storage alone keep user traffic and storage traffic out of each other\'s way'],
    build(b) { for (const { d, free, like } of short) if (b.device(d.id) && b.device(free.id)) b.addLink({ a: d.id, b: free.id, kind: like.kind, purpose: like.purpose, count: like.count, ...(like.speedGb ? { speedGb: like.speedGb } : {}), why: { ...(like.speedGb ? { speedGb: 'The same speed as the first cable.' } : {}) } }) },
  }]
}

function moreRoom(c: Ctx, found: Raised[]): Proposal[] {
  const tight = found.filter((f) => f.ruleId === 'headroom'), full = found.find((f) => f.ruleId === 'server-full'), used = (x: Ctx, d: Device) => x.on(d.id).reduce((n, p) => n + (p.memoryGB ?? 0), 0)
  const pool = [...new Set([...tight.flatMap((f) => f.evidence.filter((e) => e.kind === 'device').map((e) => c.devices.get(e.id)!)), ...(full?.evidence.map((e) => c.devices.get(e.id)!) ?? [])])]
  if (!pool.length) return []
  const kin = (x: Ctx, d: Device) => (tight.some((f) => f.evidence.some((e) => e.id === d.id)) ? x.env.devices.filter((o) => o.siteId === d.siteId && x.isServer(o) && x.arch(o) === x.arch(d)) : [d])
  // With one server gone, the rest have to hold everything.
  const want = (x: Ctx, d: Device) => { const g = kin(x, d); return roundMemory(Math.max(used(x, d) / 0.85, g.length > 1 ? (g.reduce((n, o) => n + used(x, o), 0) / (g.length - 1)) * 1.1 : 0)) }
  return [
    {
      id: 'more-memory', area: 'capacity', effort: 'days', vendorNeutral: true, products: [...new Set(pool.map((d) => d.productId).filter((x): x is string => !!x))], title: `Add memory to ${few(pool)}`, pitch: `Going to about ${list([...new Set(pool.map((d) => `${num(want(c, d))} GB`))])} leaves room for a busy month-end${tight.length ? ', and for the systems of a server that has failed' : ''}.`,
      gains: ['The smallest change that settles it, with nothing to move.'], tradeoffs: ['Memory for older servers is often expensive or hard to find.', 'All slots may be full, and then the present modules are thrown away.', 'It adds no processors. If those are busy too, another server is the better buy.'],
      prerequisites: [{ text: `${names(pool)} ${verb(pool.map((d) => d.id), 'has', 'have')} free memory slots, or can take larger modules.`, met: 'unknown' }], disruption: 'Each server is switched off once for about an hour. Work can be moved aside first where there is another server.', alternatives: [...(tight.length ? [{ id: 'add-host' }] : []), 'Look first for systems that were given more memory than they use'],
      build(b) { for (const d of pool) { const now = b.device(d.id); if (now) b.change('devices', d.id, { config: { ...now.config, memoryGB: Math.max(now.config.memoryGB ?? 0, want(b.c, now)) } }, { memoryGB: 'Worked out from the systems listed on it and on its neighbors.' }) } },
    },
    ...(tight.length ? [{
      id: 'add-host', area: 'capacity', effort: 'weeks', vendorNeutral: true, products: [serverFor(c, c.arch(pool[0]!) ?? 'x86', c.on(pool[0]!.id).filter((p) => p.kind !== 'vios')).productId], title: `Add one more server beside ${few(pool)}`, pitch: 'With one more in the group, any single server can fail or be taken out for maintenance, and everything still fits.',
      gains: ['It adds processors and memory together.', 'Updates can roll through the group one server at a time.'], tradeoffs: ['Software that is licensed by core or by server costs more with each one added.', 'It needs rack space, power, and ports on every switch.', 'Mixed processor generations can stop running systems from moving freely between servers.'],
      prerequisites: [{ text: 'The new server can join the group. Processor generations that are too far apart cannot share live moves.', met: 'unknown' }], disruption: 'None.', alternatives: [{ id: 'more-memory' }],
      build(b) {
        const like = b.device(pool[0]!.id)
        if (!like) return
        const parts = b.c.on(like.id).filter((p) => p.kind !== 'vios'), arch = b.c.arch(like) ?? 'x86', m = serverFor(b.c, arch, parts.length ? parts : b.c.guests.slice(0, 1))
        const id = b.addDevice({ name: b.freeName(like.name.replace(/\d+$/, (n) => String(Number(n) + 1))), siteId: like.siteId, productId: m.productId, category: 'server', role: 'Added to the group', ...sized(m.open, { coresInstalled: Math.max(m.coresInstalled, like.config.coresInstalled ?? 0), memoryGB: Math.max(m.memoryGB, like.config.memoryGB ?? 0, ...kin(b.c, like).map((d) => used(b.c, d))) }, { memoryGB: 'At least as much as its neighbors.' }) })
        b.attachSan(id, false); b.attachLan(id)
        if (arch === 'power') for (const n of [1, 2]) addVios(b, id, `VIOS${n}-${b.device(id)!.name}`)
      },
    } satisfies Proposal] : []),
  ]
}

export const availability = (c: Ctx, found: Raised[]): Proposal[] => [...restart(c), ...secondVios(c), ...secondServer(c), ...cluster(c), ...db2Mirror(c), ...secondFabric(c), ...moreRoom(c, found)]
