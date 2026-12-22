import type { Device, Link } from '@/model/environment'
import { PROPOSED, type Ctx } from '../findings/context'
import { list, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import type { Build } from './build'
import { current, limitOf, renamed } from './landing'
import type { Alternative, Prerequisite, Proposal } from './types'
import { few, names, what } from './words'
import { byId } from '../by-id'

/** Networks, consoles, lines and power: the things around the servers and storage. */

const known = (ds: Device[]) => [...new Set(ds.map((d) => d.productId).filter((x): x is string => !!x))]
const evidence = (c: Ctx, found: Raised[], rule: string) => [...new Set(found.filter((f) => f.ruleId === rule).flatMap((f) => f.evidence.filter((e) => e.kind === 'device').map((e) => c.devices.get(e.id)).filter((d): d is Device => !!d)))]
const twinName = (name: string) => (/(^|[^\d])1$/.test(name) ? name.replace(/1$/, '2') : /[-_ ]?A$/.test(name) && name.length > 2 ? name.replace(/A$/, 'B') : `${name}-2`)

/** A second box beside the first, cabled to everything the first one is cabled to. */
function twin(b: Build, id: string, productId?: string) {
  const d = b.device(id)
  if (!d) return
  // A newer model beside the old one has its own type, firmware and name.
  const { serial: _s, machineType, firmware, ...rest } = d.config, newer = !!productId && productId !== b.c.product(d)?.id, config = { ...rest, ...(newer ? {} : { ...(machineType ? { machineType } : {}), ...(firmware ? { firmware } : {}) }) }
  const other = b.addDevice({ name: b.freeName(twinName(newer ? renamed(b.catalog, d.name, b.c.product(d)?.id ?? d.productId, productId!) : d.name)), siteId: d.siteId, ...(productId ?? d.productId ? { productId: productId ?? d.productId! } : {}), ...(d.label && !d.productId ? { label: d.label } : {}), ...(b.c.category(d) ? { category: b.c.category(d)! } : {}), ...(d.role ? { role: d.role } : {}), config })
  for (const l of b.env.links.filter((x) => x.a === id || x.b === id)) {
    const { id: _i, origin: _o, assumed: _a, ...cable } = l
    b.addLink({ ...cable, a: l.a === id ? other : l.a, b: l.b === id ? other : l.b, ...(l.purpose === 'wan' || l.purpose === 'cloud' ? { why: { count: 'Both boxes need the outside line: through a second handoff from the carrier, or a small switch in front.' } } : {}) })
  }
  return other
}

function secondNetwork(c: Ctx, found: Raised[]): Proposal[] {
  const ds = evidence(c, found, 'single-network')
  if (!ds.length) return []
  const to = (d: Device) => current(c.catalog, d.productId) ?? d.productId
  return [{
    id: 'second-network', area: 'network', effort: 'weeks', vendorNeutral: true, products: [...new Set(ds.map(to).filter((x): x is string => !!x))], title: `Pair ${few(ds)} with ${ds.length > 1 ? 'a second of each' : 'a second one'}`,
    pitch: `${names(ds)} each become one of two. Servers are cabled to both, and when one fails or restarts, the other carries on within seconds.`.replace(/^(\S+) each become/, '$1 becomes'),
    gains: ['Updates that close security holes can be done during the week, because users no longer notice.', 'A failed box is an entry in a log, not a closed business.'],
    tradeoffs: ['The two have to behave as one, which takes a skilled person to set up. A pair with a fault in its shared settings can fail together.', 'Support and security subscriptions are paid for both, though some makers charge less for the standby.', ...(ds.some((d) => c.is(d, 'firewall', 'router')) ? ['Two boxes on one outside line still depend on that line.'] : [])],
    prerequisites: [{ text: 'Every server has a second network port, on another adapter.', met: 'unknown' }, { text: `${names(ds)} ${verb(ds.map((d) => d.id), 'can be', 'can each be')} paired at the software level in use.`, met: 'unknown' }], disruption: 'One or two evenings with short breaks while cables and settings change.', alternatives: ['A spare on the shelf with a tested copy of the settings costs less, and means an hour or more without a network'],
    build(b) { for (const d of ds) if (b.device(d.id) && b.env.devices.filter((x) => x.siteId === d.siteId && b.c.category(x) === c.category(d)).length === 1) twin(b, d.id) },
  }]
}

function secondConsole(c: Ctx, found: Raised[]): Proposal[] {
  const ds = evidence(c, found, 'single-console'), to = current(c.catalog, ds[0]?.productId) ?? 'ibm-hmc-7063-cr2'
  if (!ds.length) return []
  return [{
    id: 'second-hmc', area: 'operations', effort: 'days', vendorNeutral: false, products: [to], title: `Add a second management console beside ${few(ds)}`, pitch: 'Two consoles can manage the same Power servers at the same time. If one fails or is being updated, the other is ready.',
    gains: ['The console can be updated in working hours, so it will not fall behind the servers.', 'Restart software and a move to another server both need a working console at the worst moment.'], tradeoffs: ['It is one more machine to patch and to protect: whoever controls a console controls the servers.', ...limitOf(c.catalog, to, /same version/i), 'It is a small gain on its own. Do it together with other work on the servers.'],
    prerequisites: [{ text: 'The second management port on each server is free.', met: 'unknown' }], disruption: 'None.', alternatives: ['A virtual console on an existing x86 host, which costs less but must not run on the servers it manages', 'A console at the other site, if the network between them is dependable'],
    build(b) { for (const d of ds) if (b.env.devices.filter((x) => x.siteId === d.siteId && b.c.is(x, 'management-console')).length === 1) twin(b, d.id, to) },
  }]
}

function lines(c: Ctx, found: Raised[]): Proposal[] {
  const single = found.filter((f) => f.ruleId === 'single-carrier'), open = found.find((f) => f.ruleId === 'open-line'), out: Proposal[] = []
  if (single.length) {
    const ids = single.flatMap((f) => f.evidence.map((e) => e.id)), to = list(single.map((f) => c.sites.get(f.id.slice('single-carrier:'.length))?.name ?? 'the other site'))
    out.push({
      id: 'second-line', area: 'network', effort: 'months', vendorNeutral: true, products: [], title: `Order a second line to ${to}, from another carrier`, pitch: 'Copying then carries on when one line is cut, and the second copy stays minutes behind instead of days.', gains: ['A cut cable no longer leaves you with an aging copy that nobody notices.', 'Both lines can share the load in normal times.'],
      tradeoffs: ['It is a monthly cost for as long as the second site exists.', 'Two carriers often rent the same duct. Ask for the route on a map, and have it written into the contract.', 'Delivery can take months if fiber has to be laid.'], prerequisites: [{ text: 'A second carrier reaches both buildings by another road.', met: 'unknown' }], disruption: 'None.', alternatives: ['An encrypted path over the internet as the spare, slower but quick to get'],
      build(b) { for (const id of ids) { const l = byId(b.env.links, id); if (l && l.count < 2) b.change('links', id, { count: 2 }, { count: 'The second line, from another carrier.' }) } },
    })
  }
  if (open) out.push({
    id: 'encrypt-line', area: 'network', effort: 'days', vendorNeutral: true, products: [], title: 'Encrypt what crosses between the sites', pitch: 'The arrays, the switches or the network boxes at each end encrypt everything on the line. Nothing changes for the applications.', gains: ['What passes is worthless to anyone who taps the line or works at the carrier.'],
    tradeoffs: ['Older equipment does this in software and slows down. Test at the busiest hour.', 'Certificates and keys expire. When nobody renews them, copying stops.'], prerequisites: [{ text: 'The equipment at both ends has the license and the speed for it.', met: 'unknown' }], disruption: 'Copying pauses for minutes while it is switched on, then catches up.', alternatives: ['Encrypted service from the carrier, if you trust the carrier with the keys'],
    build(b) { for (const e of open.evidence) b.change('links', e.id, { encrypted: true }) },
  })
  return out
}

function matchSpeeds(c: Ctx, found: Raised[]): Proposal[] {
  const ds = evidence(c, found, 'speed-mismatch')
  if (!ds.length) return []
  const of = (links: Link[], id: string, f: 'A' | 'B') => links.filter((l) => (l.a === id || l.b === id) && l.kind === 'fc' && l.purpose === 'san' && l.fabric === f && l.speedGb), total = (ls: Link[]) => ls.reduce((n, l) => n + l.speedGb! * l.count, 0)
  return [{
    id: 'match-speeds', area: 'network', effort: 'days', vendorNeutral: true, products: [], title: `Bring both storage paths of ${few(ds)} to the same speed`, pitch: 'New transceivers, or a newer switch on the slow side, make both paths equal. Traffic then spreads evenly.', gains: ['The slow path no longer holds back the fast one.', 'Losing the fast fabric no longer means a slow day.'],
    tradeoffs: ['If the switch itself is the slow part, it has to be replaced, which is a larger step.', 'You may not notice a difference if the paths are never busy. Look at the measurements first.'], prerequisites: [{ text: 'The switch and the adapters on the slow side can run at the higher speed.', met: 'unknown' }], disruption: 'None. One side is changed while the other carries the traffic.', alternatives: [{ id: 'refresh:san' }],
    build(b) {
      for (const d of ds) for (const [slow, fast] of [['A', 'B'], ['B', 'A']] as const) {
        const s = of(b.env.links, d.id, slow), f = of(b.env.links, d.id, fast)
        if (s.length && f.length && total(f) >= 2 * total(s)) for (const l of s) b.change('links', l.id, { speedGb: total(f) / s.reduce((n, x) => n + x.count, 0) }, { speedGb: 'The same as the other fabric.' })
      }
    },
  }]
}

interface Room { id: string; rule: string; title: (s: string) => string; pitch: string; gains: string[]; tradeoffs: string[]; prerequisites: Prerequisite[]; disruption: string; alternatives: Alternative[]; effort: Proposal['effort']; change: { powerFeeds?: number; ups?: boolean; generator?: boolean } }
const ROOMS: Room[] = [
  {
    id: 'second-power-feed', rule: 'single-feed', effort: 'months', change: { powerFeeds: 2 }, title: (s) => `Bring a second power feed to the racks at ${s}`, pitch: 'Each machine has two power supplies. With a second feed, from its own panel and battery, either one can be switched off without anyone noticing.', gains: ['Electricians can work on one side during the day.', 'A tripped breaker stops nothing.'],
    tradeoffs: ['It is building work, often with a permit, and the landlord may have a say.', 'Each feed has to be able to carry the whole load alone, so neither may run above half.'], prerequisites: [{ text: 'The building has a second panel, or room for one.', met: 'unknown' }], disruption: 'None for machines with two power supplies, if one cord moves at a time.', alternatives: ['Rent space in a data center that has this already, instead of rebuilding the room'],
  },
  {
    id: 'ups', rule: 'no-ups', effort: 'weeks', change: { ups: true }, title: (s) => `Put battery backup in front of the machines at ${s}`, pitch: 'Batteries bridge short cuts and give everything time to shut down cleanly in a long one.', gains: ['Flickering lights no longer mean a day of checking databases.'], tradeoffs: ['Batteries last three to ten years and then have to be replaced.', 'They are heavy and warm. The floor and the cooling have to take it.', 'They last minutes. Without a generator, a long cut still means shutting down.'],
    prerequisites: [{ text: 'The servers are set up to shut down by themselves when the battery runs low.', met: 'unknown' }], disruption: 'A planned stop of a few hours to put it in line.', alternatives: ['Small battery units inside each rack, which cost less to start and more to look after'],
  },
  {
    id: 'generator', rule: 'no-generator', effort: 'months', change: { generator: true }, title: (s) => `Add a generator for ${s}`, pitch: 'It starts within seconds, while the batteries carry the load, and runs for as long as there is fuel.', gains: ['A power cut that lasts a day is no longer an outage.', 'Cooling keeps running too, which batteries rarely cover.'], tradeoffs: ['It needs a permit, a place outside, fuel, and a test under load every month.', 'It is expensive for a small room.'],
    prerequisites: [{ text: 'Noise and exhaust rules at the site allow it.', met: 'unknown' }], disruption: 'A planned stop of a few hours to connect it.', alternatives: ['A socket for a rented generator, with a contract that says how fast it arrives', { id: 'replicate-async', otherwise: 'A second site that can take over, which covers far more than power' }],
  },
]
function power(c: Ctx, found: Raised[]): Proposal[] {
  const cords = evidence(c, found, 'single-cord')
  return [
    ...ROOMS.flatMap((r): Proposal[] => {
      const sites = found.filter((f) => f.ruleId === r.rule).map((f) => c.sites.get(f.id.slice(r.rule.length + 1))!).filter(Boolean)
      if (!sites.length) return []
      const { rule: _r, change, title, ...rest } = r
      return [{ ...rest, area: 'facility', vendorNeutral: true, products: [], title: title(few(sites, 'sites')), build(b) { for (const s of sites) b.change('sites', s.id, change) } }]
    }),
    ...(cords.length ? [{
      id: 'dual-cord', area: 'facility', effort: 'days', vendorNeutral: true, products: known(cords), title: `Connect ${few(cords)} to both power feeds`, pitch: `The site already has two feeds. A second power supply, or a small transfer switch for machines that have only one, puts ${cords.length > 1 ? 'these' : 'this one'} on both.`, gains: ['It is a small job, and it closes a hole that a single breaker can find.'],
      tradeoffs: ['A transfer switch is itself a single part that can fail.', 'Check that each feed can carry everything alone.'], prerequisites: [{ text: `${names(cords)} ${verb(cords.map((d) => d.id), 'has', 'have')} a second power supply, or a free slot for one.`, met: 'unknown' }], disruption: 'None for machines with two supplies. A short stop for the others.', alternatives: ['Leave it when the machine is one of a pair and its twin is on the other feed'],
      build(b) { for (const d of cords) { const now = b.device(d.id); if (now) b.change('devices', d.id, { config: { ...now.config, powerFeeds: 2 } }) } },
    } satisfies Proposal] : []),
  ]
}

/** Too much heat or weight in one rack: take the machines that arrived without a fixed place, or the upper half, to a new one. */
function spread(c: Ctx, found: Raised[]): Proposal[] {
  const racks = found.filter((f) => f.ruleId === 'rack-limits').flatMap((f) => f.evidence.map((e) => c.env.racks.find((r) => r.id === e.id)!)).filter(Boolean)
  if (!racks.length) return []
  const parts = c.env.partitions.filter((p) => racks.some((r) => r.id === c.hostOf(p)?.rackId))
  return [{
    id: 'spread-racks', area: 'facility', effort: 'weeks', vendorNeutral: true, products: [], title: `Spread ${few(racks, 'racks')} over more racks`, pitch: `Half of the machines move to a rack beside ${racks.length > 1 ? 'each one' : 'it'}, so that neither needs more cooling or a stronger floor than an ordinary room gives.`, gains: ['No building work, and room for later growth in both racks.', 'The machines that hold the two halves of a pair can end up in different racks, which is safer.'],
    tradeoffs: ['It takes floor space, power outlets and longer cables.', 'Moving a rack is no better than its cooling: cold air has to reach the new place too.'], prerequisites: [{ text: 'There is floor space with power and cold air beside it.', met: 'unknown' }], disruption: `Each machine is switched off while it moves.${parts.length ? ` ${what(c, parts)} can stay up where another server or path covers for it.` : ''}`, alternatives: ['Cooling at the rack itself, such as a chilled rear door, when there is no floor space'],
    build(b) { for (const r of racks) splitRack(b, r.id) },
  }]
}
function splitRack(b: Build, id: string) {
  const r = b.env.racks.find((x) => x.id === id), inside = b.env.devices.filter((d) => d.rackId === id)
  if (!r || inside.length < 2 || b.env.racks.some((x) => x.id === `${id}-b`)) return
  const by = { field: PROPOSED, value: b.by.id, why: `Part of the proposal "${b.by.title}".` }
  b.replaceWith({ ...b.env, racks: [...b.env.racks, { ...r, id: `${id}-b`, name: `${r.name}-B`, origin: undefined, assumed: [by] }] })
  for (const d of inside.filter((_, i) => i % 2 === 1)) b.change('devices', d.id, { rackId: `${id}-b`, u: undefined })
}

export const surroundings = (c: Ctx, found: Raised[]): Proposal[] => [...secondNetwork(c, found), ...lines(c, found), ...matchSpeeds(c, found), ...power(c, found), ...spread(c, found), ...secondConsole(c, found)]
