import type { Device, Partition } from '@/model/environment'
import { EXTENDED_SUPPORT, type Ctx } from '../findings/context'
import { bestLevel, cannotRun, compareVersions, hardwareSupport, normalVersion, upgradePath, versionOf, versionSupport } from '../findings/lifecycle'
import { agedHardware, agedLevels, agedSoftware, hardwareClass, type HardwareClass } from '../findings/support'
import { day, list, num, onDay, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import type { Build } from './build'
import { current, limitOf } from './landing'
import { replaceServer, sized, sizeLike } from './place'
import type { Prerequisite, Proposal } from './types'
import { an, certified, few, levelsFirst, model, names, unsized, what } from './words'

/** Getting back under the maker's support: new hardware, newer levels, or a paid extension for a while. */

const SERVERS: HardwareClass[] = ['power', 'x86', 'mainframe']
const CLASS: Record<HardwareClass, string> = { storage: 'array', power: 'Power server', x86: 'server', mainframe: 'mainframe', san: 'storage switch', tape: 'backup device', network: 'network device', console: 'console' }
const plural = (s: string) => `${s}${/ch$/.test(s) ? 'es' : 's'}`
const FALLBACK: Partial<Record<HardwareClass, string>> = { san: 'ibm-san64b-7', tape: 'ibm-ts4300', network: 'cisco-nexus-93180yc-fx3', console: 'ibm-hmc-7063-cr2' }
const target = (c: Ctx, d: Device, cls: HardwareClass) => (SERVERS.includes(cls) ? sizeLike(c, d, c.on(d.id).filter((p) => p.kind !== 'vios')).productId : current(c.catalog, c.product(d)?.id) ?? (c.category(d) === 'firewall' || c.category(d) === 'router' ? undefined : FALLBACK[cls]))

function refresh(c: Ctx, found: Raised[]): Proposal[] {
  const groups = new Map<string, { cls: HardwareClass; recovery: boolean; ds: Device[] }>(), home = (d: Device) => c.homeSites.some((s) => s.id === d.siteId)
  const add = (d: Device) => { const cls = hardwareClass(c, d)!, recovery = c.homeSites.length > 0 && !home(d), id = `${cls}${recovery ? ':recovery' : ''}`, g = groups.get(id) ?? { cls, recovery, ds: [] }; if (cls !== 'storage' && !g.ds.includes(d)) g.ds.push(d); groups.set(id, g) }
  for (const g of agedHardware(c)) for (const x of g.items) add(x.d)
  for (const f of found.filter((x) => x.ruleId === 'old-generation' || x.ruleId === 'level-on-hardware')) for (const e of f.evidence) { const d = c.devices.get(e.id); if (d && hardwareClass(c, d) && (f.ruleId === 'old-generation' || c.on(d.id).some((p) => cannotRun(c.catalog, p.osId, p.osVersion, d)))) add(d) }
  return [...groups].flatMap(([id, { cls, recovery, ds: all }]): Proposal[] => {
    const plan = all.map((d) => ({ d, to: target(c, d, cls) })).filter((x): x is { d: Device; to: string } => !!x.to && x.to !== c.product(x.d)?.id)
    if (!plan.length) return []
    const ds = plan.map((x) => x.d), parts = ds.flatMap((d) => c.on(d.id).filter((p) => p.kind !== 'vios')), to = [...new Set(plan.map((x) => x.to))], server = SERVERS.includes(cls), power = cls === 'power', ibmi = power && parts.some((p) => p.osId === 'ibm-i'), size = server ? sizeLike(c, ds[0]!, c.on(ds[0]!.id).filter((p) => p.kind !== 'vios')) : undefined, levels = server ? plan.flatMap((x) => levelsFirst(c, c.on(x.d.id).filter((p) => p.kind !== 'vios'), x.to, false)) : [], alone = server && !recovery && ds.every((d) => !c.env.devices.some((o) => o !== d && o.siteId === d.siteId && c.arch(o) === c.arch(d)))
    const where = recovery ? ` at ${list([...new Set(ds.map((d) => c.siteOf(d)!.name))])}` : ''
    return [{
      id: `refresh:${id}`, area: 'support', effort: server ? 'months' : 'weeks', vendorNeutral: !to.some((x) => /^ibm-/.test(x)), products: to, title: `Replace ${few(ds)}${where} with ${to.length > 1 ? `current ${plural(CLASS[cls])}` : ds.length > 1 ? `the ${model(c, to[0])}` : an(model(c, to[0]))}`,
      pitch: size?.open.length && ds.length === 1 ? `${an(model(c, to[0])).replace(/^a/, 'A')} takes over the same work and the same connections, with support for years ahead. ${unsized(size.open)}` : size && ds.length === 1 ? `A ${model(c, to[0])} with ${num(size.config.memoryGB)} GB of memory${size.config.coresActive ? ` and ${num(size.config.coresActive)} active cores` : ''} carries everything ${ds[0]!.name} does today. Newer cores do more work each, so a proper sizing may need fewer.` : `The new ${ds.length > 1 ? `${plural(CLASS[cls])} take` : `${CLASS[cls]} takes`} over the same work and the same connections, with support for years ahead.`,
      gains: ['Parts, fixes and someone to call, for years.', ...(server ? ['Newer cores do the same work with fewer of them, which can lower software licenses that are counted by core.'] : cls === 'san' ? ['Faster ports, which newer arrays and servers can use.'] : cls === 'network' ? ['Security fixes again, on the devices attackers try first.'] : []), ...(power ? ['It runs the operating system levels of the next years, so upgrades are no longer held up by the machine.'] : [])],
      tradeoffs: ['It is a purchase that shows users nothing new, so it needs a clear reason: here, support and the next upgrades.', ...(ibmi ? ['IBM i is priced by the group the server belongs to. Check the group of the new model, and what your application vendors charge for a change of server.', ...limitOf(c.catalog, to[0], /IBM i/)] : []), ...(cls === 'x86' ? ['Software that is licensed by core may cost more if the new processors have more cores than you need. Choose fewer, faster ones.'] : []), ...(alone ? [`One new server is still one server. ${what(c, parts)} would stop with it.`] : []), ...(cls === 'san' || cls === 'network' ? ['Settings have to be carried over and cleaned up. Old zones and rules are where mistakes hide.'] : [])],
      prerequisites: [...levels, ...(server ? [{ text: 'Adapters, tape drives and other cards that are to move are supported in the new server.', met: 'unknown' as const }] : [{ text: `The new model works with the oldest device that stays connected to it.`, met: 'unknown' as const }])],
      disruption: server ? (parts.length ? `A weekend stop for ${what(c, parts)}, or a few minutes for partitions and virtual machines that can move while they run.` : 'None. Nothing in production runs on it.') : cls === 'san' ? 'None if one fabric is changed at a time.' : 'One evening for each device, less where there is a pair.', alternatives: [{ id: 'extend-hardware-support' }, ...(power && !recovery ? [{ id: 'powervs-recovery' }, 'The generation before the current one, new or used, costs less and leaves support sooner'] : [])],
      build(b) { for (const x of plan) if (b.c.product(b.device(x.d.id))?.id === c.product(x.d)?.id) replaceBox(b, x.d.id, x.to, server) }, // another change may have replaced it already, for a reason that asks for more
    }]
  })
}
function replaceBox(b: Build, id: string, to: string, server: boolean) {
  const d = b.device(id)
  if (!d || b.c.product(d)?.id === to) return
  const { machineType: _m, serial: _s, firmware: _f, ...config } = d.config, size = server ? sizeLike(b.c, d, b.c.on(id).filter((p) => p.kind !== 'vios')) : undefined
  const size2 = size && sized(size.open, size.config, { memoryGB: 'At least what the old server has, rounded to a size it is sold with.' })
  replaceServer(b, id, to, size2?.config ?? config, size2?.why ?? {})
}

interface Step { osId: string; parts: Partition[]; to: string; from: string[]; blocked?: string; path: string[] | null }
function steps(c: Ctx): Step[] {
  const low = c.env.partitions.filter((p) => cannotRun(c.catalog, p.osId, p.osVersion, c.hostOf(p))), all = [...new Set([...agedLevels(c).flatMap((g) => g.parts), ...low])], groups = new Map<string, Step>()
  for (const p of all) {
    // Moves are planned per level and machine, because an old server can hold one system back while another goes further.
    const best = bestLevel(c.catalog, p.osId!, c.hostOf(p), c.today, p.osVersion), was = versionOf(c.catalog.product(p.osId), p.osVersion)
    if (!best || (was && compareVersions(best.v.version, was.v.version) <= 0 && best.v.version === was.v.version)) continue
    const k = `${p.osId}|${best.v.version}`, had = groups.get(k), from = normalVersion(p.osVersion!)
    if (had) { had.parts.push(p); if (!had.from.includes(from)) had.from.push(from); continue }
    groups.set(k, { osId: p.osId!, parts: [p], to: best.v.version, from: [from], path: upgradePath(c.catalog, p.osId!, p.osVersion!, best.v), ...(best.blocked[0] ? { blocked: `${best.blocked[0].version} is newer, but ${cannotRun(c.catalog, p.osId, best.blocked[0].version, c.hostOf(p)) ?? 'the hardware does not run it'}` } : {}) })
  }
  return [...groups.values()]
}
/** What an upgrade is like. The catalog's own words come first where it has some. */
const HOW: Record<string, { limit?: RegExp; trade: string; stop: string }> = {
  'ibm-i': { trade: 'Old programs and third-party tools can fail after the upgrade. The check before the upgrade lists them. Leave time to deal with it.', stop: 'One stop of four to eight hours for each system and step, usually over a weekend. A full save before and after is part of it.' },
  'ibm-aix': { limit: /cannot be backed out/i, trade: 'Agents, drivers and database levels have to match the new level. The operating system is the easy part.', stop: 'An alternate disk holds the new level beside the old one, so the stop is one restart, and the way back is another.' },
  'ibm-vios': { limit: /new installation/i, trade: 'Settings have to be saved, carried over and checked, one server at a time.', stop: 'None for the systems on the server if there are two Virtual I/O Servers. With one, everything on it stops.' },
  'ibm-zos': { limit: /support windows/i, trade: 'Vendor tools and coexistence fixes have to be ready on every system in the group before the first one moves.', stop: 'One restart for each system, one at a time where systems share data.' },
  'red-hat-enterprise-linux': { limit: /in-place upgrade/i, trade: 'A new system with the application moved over is cleaner than an upgrade in place, and takes longer.', stop: 'A few hours for each server, best with old and new side by side.' },
}
const OTHER = { limit: undefined, trade: 'A clean installation with the application moved over is safer than an upgrade in place, and takes longer.', stop: 'A few hours for each server, best with old and new side by side.' }

function upgrades(c: Ctx): Proposal[] {
  const by = new Map<string, Step[]>()
  for (const s of steps(c)) by.set(s.osId, [...(by.get(s.osId) ?? []), s])
  return [...by].map(([osId, ss]): Proposal => {
    const os = model(c, osId), parts = ss.flatMap((s) => s.parts), how = HOW[osId] ?? OTHER, hops = Math.max(...ss.map((s) => (s.path ? s.path.length - 1 : 1))), first = ss[0]!, prod = parts.filter((p) => p.purpose === 'production'), db = parts.some((p) => c.installed('oracle-database', 'ibm-db2', 'sap-hana').some((s) => s.on.id === p.id))
    const until = versionOf(c.catalog.product(osId), first.to)?.v, ends = until && versionSupport(until, c.today).date
    return {
      id: `upgrade-${osId}`, area: 'support', effort: osId === 'ibm-vios' ? 'days' : hops > 1 || parts.length > 4 || db ? 'months' : 'weeks', vendorNeutral: !/^ibm-/.test(osId), products: [osId], title: `Move ${few(parts, 'systems')} to ${os} ${list([...new Set(ss.map((s) => s.to))])}`,
      pitch: `${ss.map((s) => `${names(s.parts)} ${verb(s.parts.map((p) => p.id), 'goes', 'go')} from ${list(s.from)} to ${s.to}${s.path && s.path.length > 2 ? ` in ${s.path.length - 1} steps, by way of ${list(s.path.slice(1, -1))}` : ''}`).join('. ')}.${ends ? ` Normal support for ${first.to} runs until ${day(ends)}.` : ''}`,
      gains: ['Security fixes arrive again under the normal contract.', 'Auditors and insurers have one item less.', ...(ss.every((s) => s.path?.length === 2) ? ['It is a single step from where you are.'] : [])],
      tradeoffs: [...(how.limit ? limitOf(c.catalog, osId, how.limit) : []), how.trade, ...(osId === 'ibm-vios' ? [] : ['Testing the application takes longer than the upgrade. That time has to come from the people who know it.']), ...[...new Set(ss.map((s) => s.blocked).filter((x): x is string => !!x))].map((x) => `It does not reach the newest level: ${x}.`)],
      prerequisites: [...(osId === 'ibm-vios' ? [{ text: 'A backup of the Virtual I/O Server settings exists and has been read.', met: 'unknown' as const }] : certified(c, prod.length ? prod : parts, osId, first.to)), ...(hops > 1 ? [{ text: 'A test system goes through every step first.', met: 'unknown' as const }] : [])],
      disruption: how.stop, alternatives: [{ id: 'extend-os-support' }, ...(osId === 'ibm-vios' ? [{ id: 'second-vios' }] : [])],
      build(b) { for (const s of ss) b.liftTo(b.parts(s.parts.map((p) => p.id)).filter((p) => compareVersions(s.to, p.osVersion ?? '0') > 0).map((p) => p.id), s.to, 'The newest level that this machine runs and that has been out for some time.') },
    }
  })
}

function software(c: Ctx): Proposal[] {
  const by = new Map<string, ReturnType<typeof agedSoftware>>()
  for (const g of agedSoftware(c)) by.set(g.product.id, [...(by.get(g.product.id) ?? []), g])
  return [...by].flatMap(([id, gs]): Proposal[] => {
    const best = bestLevel(c.catalog, id, undefined, c.today, gs[0]!.version)?.v, installs = gs.flatMap((g) => g.installs), parts = [...new Set(gs.flatMap((g) => g.parts))], name = model(c, id), sphere = id === 'vmware-vsphere', from = gs[0]!.version
    if (!best) return []
    const major = (v: string) => Number(/\d+/.exec(v)?.[0] ?? 0), far = major(best.version) - major(from) > 1, hosts = [...new Set(parts.map((p) => c.hostOf(p)).filter((d): d is Device => !!d))]
    return [{
      id: `upgrade-software:${id}`, area: 'support', effort: far ? 'months' : 'weeks', vendorNeutral: true, products: [id], title: `Move ${name} from ${from} to ${best.version}`, pitch: `${far ? `This takes two steps, because ${from} does not upgrade straight to ${best.version}. ` : ''}${versionSupport(best, c.today).date ? `Normal support for ${best.version} runs until ${day(versionSupport(best, c.today).date!)}.` : `${best.version} is in normal support.`}`,
      gains: ['Security fixes again for the layer that everything else stands on.', 'Newer guest systems, backup tools and drivers are supported on it.'],
      tradeoffs: [...(sphere ? [...limitOf(c.catalog, id, /costs changed|perpetual/i), 'Ask for the yearly cost first, because that decides whether to stay.', ...limitOf(c.catalog, id, /older servers/i)] : ['Old settings and interfaces are dropped with each release. Check what your applications use.']), 'Backup and monitoring tools have to support the new release before it goes in.'],
      prerequisites: [{ text: hosts.length ? `${names(hosts)} ${verb(hosts.map((d) => d.id), 'is', 'are')} on the compatibility list for ${best.version}.` : `Everything it runs on is supported by ${best.version}.`, met: 'unknown' }], disruption: hosts.length > 1 ? 'None for users if systems are moved from server to server while each is updated.' : 'A planned stop for everything on it.',
      alternatives: [{ id: 'extend-os-support' }, ...(sphere ? ['Moving to another hypervisor, such as Hyper-V, Nutanix or OpenShift Virtualization. It avoids the new license terms and costs a migration'] : [])],
      build(b) { for (const s of installs) b.change('software', s.id, { version: best.version }, { version: 'The newest release that has been out for some months.' }) },
    }]
  })
}

function extend(c: Ctx): Proposal[] {
  const soon = (s: { state: string }) => s.state === 'ended' || s.state === 'within-12' // before that, there is nothing to extend yet
  const hw = agedHardware(c).flatMap((g) => g.items).filter((x) => soon(x.s)), ds = hw.map((x) => x.d), out: Proposal[] = []
  if (ds.length) {
    const ended = hw.filter((x) => hardwareSupport(x.p, c.today).state === 'ended').map((x) => x.d)
    out.push({
      id: 'extend-hardware-support', stopgap: true, area: 'support', effort: 'days', vendorNeutral: true, products: [], title: `Keep ${few(ds)} on extended maintenance`, pitch: `A contract with the maker, where it still sells one, or with an independent maintenance company covers parts and repairs. It buys a year or two to plan the replacement properly.`,
      gains: ['Nothing changes for users, and nothing has to be tested.', 'It is the cheapest answer for this year.', 'It suits a machine whose work is going to move or end soon.'],
      tradeoffs: ['The price usually rises each year, and after two or three years it often costs as much as replacing.', `Repairs are covered. New firmware is not: a security hole found in ${names(ended.length ? ended : ds)} stays open.`, 'Independent companies use refurbished parts and cannot escalate to the maker\'s developers.', 'It solves nothing else on this list, and the replacement still has to be paid for.'],
      prerequisites: [{ text: `A provider confirms in writing that it holds parts for ${names(ds)} near your site.`, met: 'unknown' }, { text: 'Insurers and auditors accept hardware without the maker\'s support.', met: 'unknown' }], disruption: 'None.', alternatives: [...ds.map((d) => ({ id: `replace-storage:${d.productId ?? d.id}` })), { id: 'consolidate-storage' }, ...agedHardware(c).map((g) => ({ id: `refresh:${g.id}` }))],
      build(b) { for (const d of ds) if (b.device(d.id) && b.c.product(b.device(d.id))?.id === c.product(d)?.id) b.addSoftware({ label: EXTENDED_SUPPORT, on: { kind: 'device', id: d.id } }) },
    })
  }
  const levels = agedLevels(c).filter((g) => g.s.extended && soon(g.s)), soft = agedSoftware(c).filter((g) => g.s.extended && soon(g.s)), all = [...levels.map((g) => ({ name: `${model(c, g.osId)} ${g.version}`, until: g.s.extended! })), ...soft.map((g) => ({ name: `${model(c, g.product.id)} ${g.version}`, until: g.s.extended! }))]
  if (all.length) {
    const parts = [...levels.flatMap((g) => g.parts), ...soft.flatMap((g) => g.parts)], soonest = [...all].sort((a, b) => a.until.localeCompare(b.until))[0]!
    out.push({
      id: 'extend-os-support', stopgap: true, area: 'support', effort: 'days', vendorNeutral: true, products: [...new Set([...levels.map((g) => g.osId), ...soft.map((g) => g.product.id)])], title: `Buy extended support for ${few(all, 'products')}`, pitch: `The makers still sell cover past the normal date for ${list(all.map((x) => x.name))}. The first to run out is ${soonest.name}, ${onDay(soonest.until)}.`,
      gains: ['Time to upgrade in the right order, without a weekend of risk for every system at once.', `${what(c, parts)} ${c.workloadsOf(parts).length === 1 ? 'stays' : 'stay'} exactly as ${c.workloadsOf(parts).length === 1 ? 'it is' : 'they are'}.`], tradeoffs: ['It costs extra each year, on top of the normal contract, and the price tends to rise.', 'Only the most serious security problems are fixed, and sometimes only on request.', 'The upgrade is still ahead of you, and the gap to the current level grows.'],
      prerequisites: [{ text: 'You have asked whether an existing contract covers this already.', met: 'unknown' }, { text: 'The systems are at the last fix level, which extended support usually requires.', met: 'unknown' } satisfies Prerequisite], disruption: 'None.', alternatives: [...new Set(levels.map((g) => `upgrade-${g.osId}`))].map((id) => ({ id })).concat(soft.map((g) => ({ id: `upgrade-software:${g.product.id}` }))),
      build(b) {
        for (const g of levels) for (const p of b.parts(g.parts.map((x) => x.id))) if (normalVersion(p.osVersion ?? '') === normalVersion(c.partitions.get(p.id)!.osVersion!)) b.addSoftware({ label: EXTENDED_SUPPORT, on: { kind: 'partition', id: p.id } })
        for (const g of soft) for (const s of g.installs) if (b.env.software.find((x) => x.id === s.id)?.version === s.version) b.addSoftware({ label: EXTENDED_SUPPORT, on: { kind: 'environment', id: s.id } })
      },
    })
  }
  const old = c.env.workloads.filter((w) => { const p = c.catalog.product(w.productId); return p && ['ended', 'within-12', 'within-24'].includes(hardwareSupport(p, c.today).state) && !c.onExtension(w.id) })
  if (old.length) out.push({
    id: 'extend-app-support', stopgap: true, area: 'support', effort: 'weeks', vendorNeutral: true, products: [...new Set(old.map((w) => w.productId!))], title: `Keep ${few(old, 'applications')} on independent support`, pitch: 'Independent companies make fixes and legal updates for applications whose vendor has stopped. It keeps a system that fits your business running while you decide what follows it.',
    gains: ['Nothing changes for users.', 'It usually costs less than the vendor\'s own maintenance did.'], tradeoffs: ['You give up the right to new versions from the vendor, and coming back later can be expensive.', 'The application stays tied to old operating system levels, which limits every hardware choice.', 'People who know it are retiring. That is often the real deadline.'],
    prerequisites: [{ text: 'Your license allows another company to maintain it.', met: 'unknown' }], disruption: 'None.', alternatives: [...new Set(old.map((w) => c.catalog.product(c.catalog.product(w.productId)?.successor)?.name).filter((x): x is string => !!x))].map((n) => `Moving to ${n}, which is a project for the whole business and not only for IT`),
    build(b) { for (const w of old) b.addSoftware({ label: EXTENDED_SUPPORT, on: { kind: 'environment', id: w.id } }) },
  })
  return out
}

export const support = (c: Ctx, found: Raised[]): Proposal[] => [...upgrades(c), ...software(c), ...refresh(c, found), ...extend(c)]
