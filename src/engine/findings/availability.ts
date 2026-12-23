import type { Device, Link, Partition, Protection } from '@/model/environment'
import { isComputeHa, isContinuous, isSynchronous } from '../drills-protection'
import { LAN } from '../graph'
import { dataOf, isGuess, type Ctx } from './context'
import { brief, list, num, verb } from './text'
import type { Draft } from './types'

/** One of something, where the loss or the maintenance of that one stops people working. */

const machine = { power: 'Power server', x86: 'x86 server', z: 'mainframe' } as const

/** Does a cluster or a restart have another machine to go to? Members that share one server all stop with it. */
export function reaches(c: Ctx, x: Protection, p: Partition): boolean {
  const home = c.siteOf(p)?.id, host = c.hostOf(p), members = c.coveredBy(x)
  if ((x.toDeviceId && x.toDeviceId !== p.deviceId) || (x.toSiteId && x.toSiteId !== home) || members.some((q) => q.deviceId !== p.deviceId && x.kind !== 'restart-ha')) return true
  return (x.kind === 'restart-ha' || members.length < 2) && c.env.devices.some((o) => o.id !== host?.id && o.siteId === home && c.isServer(o) && c.arch(o) === c.arch(host))
}
/** A cluster, a restart, a live second database, or the same tier on another server at the same site. */
export function hasHostCover(c: Ctx, p: Partition): boolean {
  const home = c.siteOf(p)?.id
  if (c.protections(p).some((x) => ((isComputeHa(x) || x.kind === 'db-active-active') && reaches(c, x, p)) || (isContinuous(x) && c.targetSite(x, p)?.id === home && c.isServer(c.devices.get(x.toDeviceId ?? ''))))) return true
  return c.env.workloads.some((w) => w.members.some((m) => m.partitionId === p.id && w.members.some((o) => { const q = c.partitions.get(o.partitionId); return !!q && o.tier === m.tier && q.deviceId !== p.deviceId && q.purpose !== 'dr' })))
}

export function singleServer(c: Ctx): Draft[] {
  const alone: { d: Device; parts: Partition[] }[] = [], unlinked: { d: Device; parts: Partition[]; peers: Device[] }[] = []
  for (const d of c.env.devices.filter((x) => c.isServer(x) && c.sites.get(x.siteId)?.kind !== 'cloud')) {
    const parts = c.important.filter((p) => p.deviceId === d.id && !hasHostCover(c, p))
    if (!parts.length) continue
    const peers = c.env.devices.filter((o) => o.id !== d.id && o.siteId === d.siteId && c.isServer(o) && c.arch(o) === c.arch(d))
    if (peers.length) unlinked.push({ d, parts, peers }); else alone.push({ d, parts })
  }
  const out: Draft[] = []
  if (alone.length) {
    const parts = alone.flatMap((x) => x.parts), ws = c.workloadsOf(parts), names = alone.map((x) => x.d.name), away = parts.every((p) => c.liveAway(p).length)
    const ha = c.env.protections.filter(isComputeHa), stuck = ha.filter((x) => parts.some((p) => c.protections(p).includes(x))), other = [...new Set(ha.filter((x) => !stuck.includes(x)).map((x) => x.name))]
    out.push({
      id: 'single-server', area: 'availability', explain: 'blast-radius', impact: c.ids(ws), confidence: 'certain', severity: 'medium',
      title: alone.length === 1 ? `${names[0]} is the only server at ${c.sites.get(alone[0]!.d.siteId)!.name} that can run ${brief(parts.map((p) => p.name), 'systems')}` : `${brief(names)} each run work that no other server can take over`,
      consequence: `If ${names.length > 1 ? 'one of them' : names[0]} fails, ${list(ws.map((w) => w.name)) || list(parts.map((p) => p.name))} ${verb(ws.map((w) => w.id), 'stops', 'stop')} until ${away ? 'you move to the other site, which is a decision nobody takes lightly' : 'it is repaired'}. ${stuck.length ? `${list(stuck.map((x) => x.name))} ${verb(stuck.map((x) => x.id), 'does', 'do')} not help here, because all of ${verb(stuck.map((x) => x.id), 'its', 'their')} members run on the same machine. ` : ''}${other.length ? `${list(other)} ${verb(other, 'does', 'do')} not cover ${parts.length > 1 ? 'these' : 'it'}. ` : ''}Firmware updates and hardware changes need a planned stop for the same reason.`,
      evidence: alone.flatMap((x) => [c.ev('device', x.d.id, `${x.d.name} is the only ${machine[c.arch(x.d) ?? 'x86']} at its site`), ...x.parts.map((p) => c.ev('partition', p.id, `${p.name} runs only on ${x.d.name}`))]),
    })
  }
  if (unlinked.length) {
    const parts = unlinked.flatMap((x) => x.parts), ws = c.workloadsOf(parts), names = list(ws.map((w) => w.name)) || list(parts.map((p) => p.name)), peer = list(unlinked.flatMap((x) => x.peers.map((d) => d.name)))
    out.push({
      id: 'no-restart', area: 'availability', explain: 'vm-recovery-manager-how', impact: c.ids(ws), confidence: 'ask', severity: 'medium',
      title: `We do not know if ${c.called(parts)} would restart on another server`, question: `If ${unlinked[0]!.d.name} stopped now, would ${list(unlinked[0]!.parts.map((p) => p.name))} start on ${list(unlinked[0]!.peers.map((d) => d.name))} without help?`,
      consequence: `There is other hardware on site (${peer}), but we see no software that would use it. If someone has to do it by hand, ${names} ${verb(ws.map((w) => w.id), 'is', 'are')} down for as long as it takes to reach that person.`,
      evidence: unlinked.flatMap((x) => [c.ev('device', x.d.id, `${x.d.name} runs ${list(x.parts.map((p) => p.name))} with no cluster or restart recorded`)]),
    })
  }
  return out
}

export function singleVios(c: Ctx): Draft[] {
  const found = c.env.devices.flatMap((d) => {
    const vios = c.on(d.id).filter((p) => p.kind === 'vios'), users = c.on(d.id).filter((p) => p.kind !== 'vios')
    return vios.length === 1 && users.length && c.homeSites.some((s) => s.id === d.siteId) ? [{ d, vios: vios[0]!, users }] : []
  })
  if (!found.length) return []
  const users = found.flatMap((x) => x.users), ws = c.workloadsOf(users), names = found.map((x) => x.d.name)
  return [{
    id: 'single-vios', area: 'availability', explain: 'dual-vios', impact: c.ids(ws), confidence: 'certain', severity: 'medium',
    title: names.length === 1 ? `${names[0]} has one Virtual I/O Server, so updating it stops ${brief(users.map((p) => p.name), 'systems')}` : `${brief(names)} each have a single Virtual I/O Server`,
    consequence: `Every disk and network request from ${list(users.map((p) => p.name))} passes through ${list(found.map((x) => x.vios.name))}. If it hangs or needs a security fix, ${list(ws.map((w) => w.name)) || 'everything on the server'} ${verb(ws.map((w) => w.id), 'stops', 'stop')} with it. That is usually why these servers go unpatched.`,
    evidence: found.flatMap((x) => [c.ev('partition', x.vios.id, `${x.vios.name} is the only Virtual I/O Server on ${x.d.name}`), ...x.users.map((p) => c.ev('partition', p.id, `${p.name} depends on ${x.vios.name}`))]),
  }]
}

interface ThinPath { host: Device; array: Device; via: string[]; parts: Partition[]; links: Link[] }
/** Servers whose storage traffic has one way to go. A direct cable pair counts as two. */
export function thinPaths(c: Ctx): ThinPath[] {
  const seen = new Map<string, ThinPath>()
  for (const p of c.guests.filter((x) => c.important.includes(x))) for (const array of c.storageOf(p)) {
    const host = c.hostOf(p)!, key = `${host.id}|${array.id}`, had = seen.get(key)
    if (had) { had.parts.push(p); continue }
    const iscsi = p.storage.some((s) => s.deviceId === array.id && ['iscsi', 'nfs', 'smb', 'nvme-of'].includes(s.via))
    const routes = c.storageRoutes(host.id, array.id, iscsi)
    if (routes.length !== 1 || (routes[0]!.length === 1 && routes[0]![0]!.count > 1)) continue
    seen.set(key, { host, array, parts: [p], links: routes[0]!, via: [...new Set(routes[0]!.flatMap((l) => [l.a, l.b]))].filter((x) => x !== host.id && x !== array.id) })
  }
  return [...seen.values()]
}

export function singleFabric(c: Ctx): Draft[] {
  const thin = thinPaths(c)
  if (!thin.length) return []
  const parts = [...new Set(thin.flatMap((x) => x.parts))], ws = c.workloadsOf(parts), via = [...new Set(thin.flatMap((x) => x.via))].map((x) => c.devices.get(x)!.name), guessed = [...new Set(thin.flatMap((x) => x.links.filter(isGuess)))]
  return [{
    id: 'single-fabric', guessed, area: 'availability', explain: 'dual-fabric', impact: c.ids(ws), confidence: 'likely', severity: 'medium',
    question: `Is there a second path between ${list(thin.map((x) => x.host.name))} and ${list(thin.map((x) => x.array.name))} that we have not listed?`,
    title: `${brief(thin.map((x) => x.host.name))} ${guessed.length ? 'may reach' : verb(thin.map((x) => x.host.id), 'reaches', 'reach')} ${verb(thin.map((x) => x.host.id), 'its', 'their')} storage by one route${via.length ? `, through ${brief(via)}` : ''}`,
    consequence: `If ${via.length ? list(via) : 'that cable'} fails or restarts for an update, ${list(parts.map((p) => p.name))} ${verb(parts.map((p) => p.id), 'loses', 'lose')} every disk at once. Databases do not take that well: expect ${list(ws.map((w) => w.name)) || 'them'} to stop, and to need checking before anyone can work.`,
    evidence: [...thin.flatMap((x) => x.via.map((v) => c.ev('device', v, `${c.devices.get(v)!.name} carries all traffic between ${x.host.name} and ${x.array.name}`))), ...thin.map((x) => c.ev('device', x.host.id, `${x.host.name} has one route to ${x.array.name}`))],
  }]
}

/** Is there a live copy on other storage? A standby database whose own disks sit in the same array goes with it. */
function survives(c: Ctx, p: Partition, array: Device): boolean {
  return c.protections(p).some((x) => {
    if (!isSynchronous(x) && !isContinuous(x)) return false
    const to = c.devices.get(x.toDeviceId ?? '')
    if (!to || to.siteId !== array.siteId || !c.isServer(to)) return to?.id !== array.id
    const standby = c.on(to.id).filter((q) => q.kind !== 'vios' && q.osId === p.osId && q.storage.length)
    return !standby.length || standby.some((q) => c.storageOf(q).every((s) => s.id !== array.id))
  })
}
export function singleArray(c: Ctx): Draft[] {
  const parts = c.important.filter((p) => c.storageOf(p).some((a) => !survives(c, p, a)))
  const arrays = [...new Set(parts.flatMap((p) => c.storageOf(p).filter((a) => !survives(c, p, a))))], names = arrays.map((d) => d.name)
  if (!arrays.length) return []
  // An application server whose database has its own second copy can be built again. The application does not go back to a backup.
  const spare = parts.filter((p) => !c.holdsData(p) && c.workloadsOf([p]).every((w) => dataOf(w).every((id) => !parts.some((q) => q.id === id)))), core = parts.filter((p) => !spare.includes(p))
  if (!core.length) return [{
    id: 'single-array', area: 'availability', explain: 'policy-based-ha', impact: c.ids(c.workloadsOf(spare)), confidence: 'likely', severity: 'low',
    title: `${brief(names)} ${names.length > 1 ? 'hold' : 'holds'} the only live copy of ${brief(spare.map((p) => p.name), 'systems')}`,
    consequence: `${list(spare.map((p) => p.name))} ${spare.length > 1 ? 'hold' : 'holds'} no data of ${spare.length > 1 ? 'their' : 'its'} own, and the database behind ${spare.length > 1 ? 'them' : 'it'} has a second copy. If ${list(names)} were lost, ${spare.length > 1 ? 'they' : 'it'} would have to be restored or built again before anyone could work, but no work would be gone.`,
    evidence: [...arrays.map((d) => c.ev('device', d.id, `${d.name} holds the disks of ${list(spare.filter((p) => c.storageOf(p).includes(d)).map((p) => p.name))}`)), ...spare.map((p) => c.ev('partition', p.id, `No mirror or replica recorded for ${p.name}`))],
  }]
  const ws = c.workloadsOf(core), what = list(ws.map((w) => w.name)) || list(core.map((p) => p.name)), whole = arrays.every((d) => c.usersOf(d.id).every((p) => parts.includes(p) || !c.important.includes(p)))
  return [{
    id: 'single-array', area: 'availability', explain: 'policy-based-ha', impact: c.ids(ws), confidence: 'likely', severity: 'medium',
    title: `${brief(names)} ${names.length > 1 ? 'each hold' : 'holds'} the only live copy of ${whole ? `${names.length > 1 ? 'their' : 'its'} data` : brief(parts.map((p) => p.name), 'systems')}`,
    consequence: `Most parts inside ${names.length > 1 ? 'an array' : names[0]} are doubled, so losing the whole unit is rare. When it does happen, through a firmware fault, a water leak or a mistake, ${what} ${verb(ws.map((w) => w.id), 'goes', 'go')} back to the last backup.`,
    evidence: arrays.map((d) => c.ev('device', d.id, `${d.name} holds ${list((whole ? c.usersOf(d.id) : parts.filter((p) => c.storageOf(p).includes(d))).map((p) => p.name))} with no mirror or replica recorded`)),
  }]
}

export function singleNetwork(c: Ctx): Draft[] {
  const found: { d: Device; what: string; links: Link[] }[] = [], hosts = new Set<string>()
  for (const site of c.homeSites.filter((s) => s.kind !== 'cloud')) {
    const servers = [...new Set(c.important.filter((p) => c.siteOf(p)?.id === site.id).map((p) => p.deviceId))]
    const reach = new Set(servers.flatMap((s) => [...c.graph.reach(s, LAN)]))
    for (const [category, what] of [['lan-switch', 'network switch'], ['firewall', 'firewall'], ['router', 'router'], ['load-balancer', 'load balancer']] as const) {
      const all = c.env.devices.filter((d) => d.siteId === site.id && c.is(d, category)), used = all.filter((d) => reach.has(d.id))
      if (all.length === 1 && used.length === 1) { found.push({ d: used[0]!, what, links: c.env.links.filter((l) => LAN.includes(l.purpose) && [l.a, l.b].includes(used[0]!.id)) }); servers.forEach((s) => hosts.add(s)) }
    }
  }
  if (!found.length) return []
  const ws = c.workloadsOf(c.important.filter((p) => hosts.has(p.deviceId))), names = found.map((x) => x.d.name), what = list(ws.map((w) => w.name)) || 'the applications'
  const guessed = found.every((x) => x.links.some(isGuess)) ? found.flatMap((x) => x.links.filter(isGuess)) : []
  return [{
    id: 'single-network', guessed, area: 'availability', explain: 'link-aggregation-mlag', impact: c.ids(ws), confidence: 'likely', severity: 'medium',
    question: `${names.length > 1 ? `Are ${list(names)} single boxes, or is each one half of a pair` : `Is ${names[0]} a single box, or half of a pair`}?`,
    title: `Everyone ${guessed.length ? 'may reach' : 'reaches'} ${ws.length ? brief(ws.map((w) => w.name), 'applications') : what} through ${list(found.map((x) => `one ${x.what}`))}`,
    consequence: `The servers would keep running, but nobody could use them. ${names.length > 1 ? `Losing either ${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : `Losing ${names[0]}`} stops ${what} for ${found.every((x) => x.what === 'firewall' || x.what === 'router') ? 'everyone outside the building' : 'everyone'}, and so does each firmware update.`,
    evidence: found.map((x) => c.ev('device', x.d.id, `${x.d.name} is the only ${x.what} at ${c.sites.get(x.d.siteId)!.name}`)),
  }]
}

export function singleConsole(c: Ctx): Draft[] {
  const found = c.homeSites.flatMap((site) => {
    const servers = c.env.devices.filter((d) => d.siteId === site.id && c.arch(d) === 'power'), hmc = c.env.devices.filter((d) => d.siteId === site.id && c.is(d, 'management-console'))
    return servers.length && hmc.length === 1 ? [{ hmc: hmc[0]!, servers }] : []
  })
  if (!found.length) return []
  const ws = c.workloadsOf(found.flatMap((x) => x.servers.flatMap((d) => c.on(d.id)))), names = list(found.map((x) => x.hmc.name)), servers = list(found.flatMap((x) => x.servers.map((d) => d.name)))
  return [{
    id: 'single-console', area: 'availability', explain: 'hmc-role', impact: c.ids(ws), severity: 'low', confidence: 'certain', title: found.length > 1 ? `${brief(found.map((x) => x.hmc.name))} are each the only console at their site` : `${names} is the only console that manages ${brief(found[0]!.servers.map((d) => d.name))}`,
    consequence: `${servers} ${verb(found.flatMap((x) => x.servers.map((d) => d.id)), 'keeps', 'keep')} running without it. What stops is everything you do to the server: starting a partition, changing its size, moving it, or letting the machine call for service.`,
    evidence: found.flatMap((x) => [c.ev('device', x.hmc.id, `${x.hmc.name} is the only management console at its site`)]),
  }]
}

export function headroom(c: Ctx): Draft[] {
  const out: Draft[] = []
  for (const x of c.env.protections.filter((q) => q.kind === 'restart-ha')) {
    const parts = c.guests.filter((p) => c.protections(p).includes(x)), first = c.hostOf(parts[0]!)
    if (!parts.length || !first) continue
    const pool = c.env.devices.filter((d) => d.siteId === first.siteId && c.isServer(d) && c.arch(d) === c.arch(first))
    if (pool.length < 2 || pool.some((d) => !d.config.memoryGB)) continue
    const used = (d: Device) => c.on(d.id).reduce((n, p) => n + (p.memoryGB ?? 0), 0)
    const spare = new Map(pool.map((d) => [d, Math.max(0, d.config.memoryGB! - used(d))])), all = [...spare.values()].reduce((n, x) => n + x, 0), covered = new Set(parts)
    const worst = pool.map((d) => ({ d, need: c.on(d.id).filter((p) => covered.has(p)).reduce((n, p) => n + (p.memoryGB ?? 0), 0), free: all - spare.get(d)! })).sort((a, b) => b.need - b.free - (a.need - a.free))[0]!
    if (worst.need <= worst.free) continue
    const ws = c.workloadsOf(c.on(worst.d.id))
    out.push({
      id: `headroom:${x.id}`, area: 'capacity', impact: c.ids(ws), severity: 'medium', confidence: 'certain', explain: 'vsphere-ha-drs', title: `${x.name} cannot restart everything if ${worst.d.name} fails`,
      consequence: `${worst.d.name} runs work that needs ${num(worst.need)} GB of memory, and the other servers have ${num(worst.free)} GB free. Some systems would stay down, and which ones is decided at that moment unless you have set an order.`,
      evidence: [c.ev('protection', x.id, `${x.name} covers ${list(parts.map((p) => p.name))}`), ...pool.map((d) => c.ev('device', d.id, `${d.name}: ${num(used(d))} of ${num(d.config.memoryGB!)} GB of memory in use`))],
    })
  }
  return out
}

export function power(c: Ctx): Draft[] {
  const out: Draft[] = []
  for (const s of c.homeSites.filter((x) => x.kind !== 'cloud')) {
    const ws = c.workloadsOf(c.important.filter((p) => c.siteOf(p)?.id === s.id)), what = list(ws.map((w) => w.name)) || 'everything there'
    if (s.powerFeeds === 1) out.push({
      id: `single-feed:${s.id}`, area: 'facility', explain: 'a-b-power-to-the-rack', impact: c.ids(ws), severity: 'medium', confidence: 'certain', title: `${s.name} has one power feed`,
      consequence: `The second power supply in each machine is there so that one feed can fail or be worked on. With a single feed, a tripped breaker or an electrician's visit stops ${what}.`, evidence: [c.ev('site', s.id, `${s.name} is recorded with one power feed`)],
    })
    if (s.ups === false) out.push({
      id: `no-ups:${s.id}`, area: 'facility', explain: 'power-chain', impact: c.ids(ws), severity: 'medium', confidence: 'certain', title: `${s.name} has no battery backup for its power`,
      consequence: `A dip of less than a second stops every machine at once. ${what} would come back only after each database has checked itself, and arrays and servers all start at the same moment, which is hard on old hardware.`, evidence: [c.ev('site', s.id, `${s.name} is recorded without a UPS`)],
    })
    else if (s.generator === false) out.push({
      id: `no-generator:${s.id}`, area: 'facility', explain: 'power-chain', impact: c.ids(ws), severity: 'medium', confidence: 'certain', title: `${s.name} has no generator`,
      consequence: `Batteries last minutes, not hours. In a long power cut, ${what} ${verb(ws.map((w) => w.id), 'has', 'have')} to be shut down cleanly before the batteries run out, and ${verb(ws.map((w) => w.id), 'stays', 'stay')} down until the power returns.`, evidence: [c.ev('site', s.id, `${s.name} is recorded without a generator`)],
    })
  }
  const cords = c.env.devices.filter((d) => d.config.powerFeeds === 1 && c.sites.get(d.siteId)?.powerFeeds === 2 && (c.workloadsOn(d).length || c.is(d, 'san-switch', 'lan-switch', 'firewall')) && c.homeSites.some((s) => s.id === d.siteId))
  if (cords.length) out.push({
    id: 'single-cord', area: 'facility', explain: 'a-b-power-to-the-rack', impact: c.ids(c.workloadsOf(cords.flatMap((d) => [...c.on(d.id), ...c.usersOf(d.id)]))), severity: 'medium', confidence: 'certain', title: `${brief(cords.map((d) => d.name))} ${verb(cords.map((d) => d.id), 'hangs', 'hang')} on one power feed`,
    consequence: `The site has two feeds, but ${cords.length > 1 ? 'these machines use' : 'this machine uses'} only one of them. ${cords.length > 1 ? 'They go' : 'It goes'} dark when that feed is lost or serviced.`, evidence: cords.map((d) => c.ev('device', d.id, `${d.name} is recorded with one power feed`)),
  })
  return out
}

export const availability = { singleServer, singleVios, singleFabric, singleNetwork, singleArray, headroom, power, singleConsole }
