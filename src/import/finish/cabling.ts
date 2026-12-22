import type { Draft } from '../draft'
import { familyOf } from '../notes/techniques'
import { fromIbm, ownStorage } from './storage'
import { listing } from '../text'
import type { Circuit, DAttach, DDevice, DLink, DSite } from '../types'

/** Joins machines the way such machines are normally joined. Each guess is marked, and a missing second path stays missing. */

const SAN = ['san-switch', 'san-director'], ARRAY = ['storage-array', 'storage-virtualizer'], HOST = ['server', 'mainframe']
const at = (d: Draft, s: DSite, ...c: string[]) => d.devices.filter((x) => x.site === s && d.is(x, ...c))
const joined = (d: Draft, a: DDevice, b: DDevice, purpose?: DLink['purpose']) => d.links.find((l) => ((l.a === a && l.b === b) || (l.a === b && l.b === a)) && (!purpose || l.purpose === purpose))
function link(d: Draft, a: DDevice, b: DDevice, l: Partial<DLink> & Pick<DLink, 'kind' | 'purpose'>, why?: [field: string, value: string, why: string]): DLink {
  const had = joined(d, a, b, l.purpose)
  if (had) { had.fabric ??= l.fabric; had.speedGb ??= l.speedGb; return had }
  const made: DLink = { what: 'link', a, b, assumed: [], ...l }
  if (why) d.assume(made, ...why)
  d.links.push(made)
  return made
}


/** Fabric A and B: by name when the name says so, otherwise in the order the switches appear. */
function fabrics(switches: DDevice[]): Map<DDevice, 'A' | 'B'> {
  const out = new Map<DDevice, 'A' | 'B'>()
  for (const x of switches) { const m = /(?:^|[-_ ]|fab(?:ric)?[-_ ]?|san[-_ ]?)([AB])[-_ ]?\d*$/i.exec(x.name); if (m) out.set(x, m[1]!.toUpperCase() as 'A' | 'B') }
  const count = (f: string) => [...out.values()].filter((v) => v === f).length
  for (const x of switches) if (!out.has(x)) out.set(x, count('A') <= count('B') ? 'A' : 'B')
  return out
}

function joinSan(d: Draft, s: DSite, switches: DDevice[], hosts: DDevice[], arrays: DDevice[], tapes: DDevice[]) {
  if (!switches.length) { // no switches were mentioned, so none are drawn
    const why = d.direct ? 'the text says so' : 'no storage switches are described', x86 = hosts.filter((x) => d.archOf(x) === 'x86'), crowd = !d.direct && x86.length > (d.iscsi ? 0 : 2), direct = crowd ? hosts.filter((x) => !x86.includes(x)) : hosts
    const theirs = arrays.filter((a) => !fromIbm(d, a))
    if (crowd) for (const a of theirs.length ? theirs : arrays) for (const c of needCore(d, s)) link(d, a, c, { kind: 'eth', purpose: 'san', speedGb: d.iscsi?.speedGb }, d.iscsi ? onLan(a, needCore(d, s)) : ['path', `${a.name} is reached over the network`, `${why} for the ${x86.length} servers that use it`])
    for (const h of direct) for (const a of arrays) if (d.partitions.some((p) => p.device === h && p.storage.some((y) => y.device === a)) || (arrays.length === 1 && !d.partitions.some((p) => p.device === h))) {
      const iscsi = d.partitions.some((p) => p.device === h && p.storage.some((y) => y.device === a && y.via === 'iscsi'))
      link(d, h, a, { kind: iscsi ? 'eth' : d.is(h, 'mainframe') ? 'ficon' : 'fc', purpose: 'san', speedGb: d.sanSpeedGb }, ['path', `${h.name} is connected directly to ${a.name}`, why])
    }
    if (hosts.length > 1 && arrays.length && !(crowd && d.iscsi) && !d.direct) d.ask(5, `How do the ${crowd ? 'x86 ' : ''}servers at ${s.name} reach the storage: through SAN switches, over the network, or cabled straight in?`)
    for (const t of tapes) { const h = tapeOwner(d, s, t); if (h && !d.links.some((l) => l.a === t || l.b === t)) link(d, h, t, { kind: d.is(h, 'mainframe') ? 'ficon' : 'sas', purpose: 'backup' }, ['path', `attached to ${h.name}`, 'the text does not say how the tape is connected']) }
    return
  }
  const side = fabrics(switches), first = new Map<'A' | 'B', DDevice>()
  for (const [x, f] of side) if (!first.has(f)) first.set(f, x)
  const ends = [...first].map(([f, x]) => ({ f, x }))
  const speed = (x: DDevice) => d.switchSpeed.get(x) ?? d.sanSpeedGb
  const why = (x: DDevice): [string, string, string] => ends.length > 1 ? ['fabric', `${x.name} is cabled to both fabrics`, `${switches.length === 2 ? 'two' : switches.length} storage switches are described, but not the cabling`] : ['fabric', `${x.name} is cabled to the one switch`, 'only one storage switch is described']
  for (const x of [...hosts, ...arrays]) for (const e of ends) {
    if (hosts.includes(x) && !arrays.length) continue
    const z = d.is(x, 'mainframe')
    link(d, x, e.x, { kind: z ? 'ficon' : 'fc', purpose: 'san', fabric: e.f, speedGb: speed(e.x) }, why(x))
  }
  for (const t of tapes) link(d, t, ends[0]!.x, { kind: d.is(t, 'virtual-tape') && hosts.some((h) => d.is(h, 'mainframe')) ? 'ficon' : 'fc', purpose: 'backup', fabric: ends[0]!.f }, ['fabric', `${t.name} is cabled to one storage switch`, 'the text does not say how the tape is connected'])
  // further switches in the same fabric hang off the first one
  for (const [x, f] of side) if (first.get(f) !== x && !d.links.some((l) => l.purpose === 'isl' && (l.a === x || l.b === x))) link(d, first.get(f)!, x, { kind: 'fc', purpose: 'isl', fabric: f, speedGb: speed(x) }, ['fabric', `${x.name} extends fabric ${f}`, 'more than two storage switches are described, but not how they join'])
  if (switches.length === 1 && hosts.length) d.ask(3, `Is ${switches[0]!.name} the only storage switch at ${s.name}? With one, its failure cuts every server off from its data.`)
}

/** The server a tape drive is cabled to: the one that writes to it, then a Power server running IBM i, then any other Power server or mainframe. A server that keeps its data on its own disks can have one too. */
export function tapeOwner(d: Draft, s: DSite, t?: DDevice): DDevice | undefined {
  const all = at(d, s, ...HOST), runsI = (x: DDevice) => d.partitions.some((p) => p.device === x && familyOf(d, p) === 'i')
  return d.protections.find((p) => t && p.to === t && p.from?.site === s)?.from ?? all.find(runsI) ?? all.find((x) => d.archOf(x) !== 'x86') ?? all[0]
}
/** Arrays and servers that meet on the ordinary network, so they need no place on the storage fabric. */
function overLan(d: Draft, s: DSite, fabric: boolean): Set<DDevice> {
  const ways = (x: DDevice, end: 'host' | 'array') => d.partitions.flatMap((p) => p.storage.filter((a) => (end === 'host' ? p.device : a.device) === x).map((a) => a.via)), net = (v: DAttach['via'][]) => v.length > 0 && v.every((w) => w === 'nfs' || w === 'smb' || (fabric && w === 'iscsi'))
  const hosts = at(d, s, 'server').filter((x) => d.archOf(x) === 'x86'), out = new Set([...at(d, s, ...ARRAY).filter((x) => net(ways(x, 'array'))), ...hosts.filter((x) => net(ways(x, 'host')))])
  for (const x of hosts) if (!ways(x, 'host').length && hosts.some((y) => out.has(y) && y.productId === x.productId && y.label === x.label)) out.add(x) // the rest of the same cluster
  return out
}

export function cableSan(d: Draft) {
  for (const s of d.sites) {
    if (s.kind === 'cloud') continue
    for (const t of at(d, s, 'tape-library')) if (t.beside && t.beside.site === s) link(d, t.beside, t, { kind: 'sas', purpose: 'backup' }, ['path', `attached to ${t.beside.name}`, 'the drive is described together with that server'])
    const switches = at(d, s, ...SAN), lan = overLan(d, s, switches.length > 0), arrays = at(d, s, ...ARRAY).filter((x) => !lan.has(x)), tapes = at(d, s, 'tape-library', 'virtual-tape').filter((t) => !t.beside)
    const hosts = at(d, s, ...HOST).filter((x) => !lan.has(x) && !ownStorage(d, x) && (!d.partitions.some((p) => p.device === x && p.kind !== 'vios') || d.partitions.some((p) => p.device === x && p.storage.some((a) => a.via !== 'internal'))))
    const z = hosts.filter((x) => d.is(x, 'mainframe')), open = hosts.filter((x) => !z.includes(x))
    if (z.length && open.length && switches.length && switches.every((x) => /ficon/i.test(x.role ?? ''))) { // FICON directors carry the mainframe; the rest needs its own way in
      const used = (x: DDevice, by: DDevice[]) => d.partitions.some((p) => by.includes(p.device!) && p.storage.some((y) => y.device === x)), theirs = arrays.filter((x) => used(x, z) || (!used(x, open) && fromIbm(d, x)))
      joinSan(d, s, switches, z, theirs, tapes)
      joinSan(d, s, [], open, arrays.filter((x) => !theirs.includes(x)), [])
    } else joinSan(d, s, switches, hosts, arrays, tapes)
  }
  for (const l of d.links) if (l.kind === 'dark-fibre' && l.a.site === l.b.site) l.kind = 'fc'
  for (const { from, to } of d.isl) { const b = d.named(to); if (b && b !== from) link(d, from, b, { kind: 'fc', purpose: 'isl', speedGb: d.switchSpeed.get(from) }) }
}

/** The switches everything meets in: the ones called core, otherwise the first kind of switch named. A long row of the same model serves desks, so only two of those count. */
const core = (d: Draft, s: DSite) => {
  const all = at(d, s, 'lan-switch'), named = all.filter((x) => /core|spine/i.test(`${x.name} ${x.role ?? ''}`)), same = all.filter((x) => x.productId === all[0]!.productId && x.label === all[0]!.label)
  return named.length ? named : same.length > 4 ? same.slice(0, 2) : same
}
const NOT_SAID = 'the text does not describe the network cabling'
/** One cable to each core switch. A single cable would invent a weakness the client may not have, so both are shown and both are marked as guesses. */
const onLan = (x: DDevice, cores: DDevice[]): [string, string, string] => ['path', `${x.name} is on the network through ${listing(cores.map((y) => y.name))}`, NOT_SAID]
/** A network nobody described still has to be there for anything to work. It is shown as a plain, unnamed switch. */
function needCore(d: Draft, s: DSite): DDevice[] {
  const had = core(d, s)
  if (had.length) return had
  const x: DDevice = { what: 'device', name: `${s.name} LAN`, named: false, site: s, label: 'Network switch, not described', category: 'lan-switch', config: {}, assumed: [], generic: true }
  d.devices.push(x)
  d.assume(x, 'product', 'a plain network switch', 'the text does not describe the network, and these machines cannot work without one')
  return [x]
}
export function cableLan(d: Draft) {
  for (const s of d.sites) {
    if (s.kind === 'cloud') continue
    const hosts = at(d, s, ...HOST), others = at(d, s, 'firewall', 'router', 'load-balancer', 'backup-appliance', 'file-object-storage')
    if (!hosts.length && !others.length) continue
    if (!hosts.length && !at(d, s, 'lan-switch').length && others.every((x) => d.is(x, 'firewall', 'router', 'load-balancer'))) continue // a router in an empty room needs no switch
    const cores = needCore(d, s)
    for (const x of hosts) for (const c of cores) link(d, x, c, { kind: 'eth', purpose: 'lan' }, onLan(x, cores))
    for (const x of others) for (const c of cores) link(d, x, c, { kind: 'eth', purpose: d.is(x, 'backup-appliance') ? 'backup' : 'lan' }, onLan(x, cores))
    for (const [i, x] of cores.entries()) if (i) link(d, cores[i - 1]!, x, { kind: 'eth', purpose: 'lan' }, ['path', `${cores[i - 1]!.name} and ${x.name} are joined`, NOT_SAID])
    for (const x of at(d, s, 'lan-switch')) if (!cores.includes(x)) for (const c of cores) link(d, x, c, { kind: 'eth', purpose: 'lan' }, onLan(x, cores))
    for (const h of at(d, s, 'management-console')) for (const c of cores) link(d, h, c, { kind: 'eth', purpose: 'mgmt' }, onLan(h, cores))
    for (const h of at(d, s, 'management-console')) for (const x of hosts) if (d.archOf(x) === 'power') link(d, h, x, { kind: 'eth', purpose: 'mgmt' }, ['path', `${h.name} manages the Power servers at ${s.name}`, 'they are at the same site'])
    // storage reached over the network
    for (const x of hosts) for (const p of d.partitions) if (p.device === x) for (const a of p.storage) if (/^(?:iscsi|nfs|smb|nvme-of)$/.test(a.via) && !joined(d, x, a.device)) for (const c of cores) link(d, a.device, c, { kind: 'eth', purpose: 'san', speedGb: a.via === 'iscsi' ? d.iscsi?.speedGb : undefined }, onLan(a.device, cores))
  }
}

/** Links between buildings. The circuits come from the text; which machines sit at each end is worked out here. */
export function cableSites(d: Draft, main: DSite) {
  const far = d.sites.filter((s) => s !== main && s.kind !== 'cloud'), crossing = d.protections.filter((p) => siteOfEnd(p.to, p.toSite) && siteOfEnd(p.to, p.toSite) !== (p.from?.site ?? main))
  const used = new Set<DSite>()
  for (const c of d.circuits) {
    const other = c.sites.find((s) => s !== main) ?? (c.cloud ? d.sites.find((s) => s.kind === 'cloud') : undefined) ?? (c.cloud ? undefined : far.find((s) => s.role === 'dr' || s.role === 'ha') ?? far[0] ?? d.sites.find((s) => s.kind === 'cloud'))
    if (!other) { d.ask(5, `The text mentions a link (${c.origin.trim().slice(0, 60)}). Where does it go?`); continue }
    used.add(other)
    const copies = crossing.some((p) => siteOfEnd(p.to, p.toSite) === other)
    const purpose: DLink['purpose'] = other.kind === 'cloud' ? 'cloud' : copies ? 'replication' : 'wan'
    for (const [a, b, f] of ends(d, c, main, other)) link(d, a, b, { kind: c.kind, purpose, speedGb: c.speedGb, count: f && (c.count ?? 1) > 1 ? undefined : c.count, distanceKm: c.distanceKm ?? (c.cloud ? undefined : other.distanceKm), rttMs: c.rttMs, encrypted: c.encrypted, fabric: f }, ['path', `the link between ${main.name} and ${other.name} ends at ${listing([a, b].filter((x) => x.site?.kind !== 'cloud').map((x) => x.name))}`, 'the text does not say what it is plugged into']).origin ??= c.origin
  }
  for (const s of d.sites) {
    if (s === main || used.has(s) || !crossing.some((p) => siteOfEnd(p.to, p.toSite) === s)) continue
    if (d.links.some((l) => l.a.site !== l.b.site && (l.a.site === s || l.b.site === s))) continue
    const cloud = d.devices.find((x) => x.site === s)
    if (s.kind === 'cloud' && !cloud) continue
    const why: [string, string, string] = ['path', `a link to ${s.name}`, 'data is copied there, so a link must exist, but the text does not describe it']
    link(d, needCore(d, main)[0]!, s.kind === 'cloud' ? cloud! : needCore(d, s)[0]!, { kind: 'wan', purpose: s.kind === 'cloud' ? 'cloud' : 'replication', distanceKm: s.distanceKm }, why)
    d.ask(4, `What connects ${main.name} to ${s.name}: how fast is the link, how long is the round trip, and is there a second path?`)
  }
  // a listing says two arrays are paired; when the cabling between them is known too, the pairing is not a cable of its own
  for (const l of d.links.filter((x) => x.purpose === 'replication' && d.is(x.a, ...ARRAY) && d.is(x.b, ...ARRAY) && x.a.site !== x.b.site)) { const i = d.links.indexOf(l); d.links.splice(i, 1); if (!reachable(d, l.a, l.b)) d.links.splice(i, 0, l) }
  // arrays that copy to each other over a network link need a way onto that network
  for (const p of crossing) for (const x of [p.from, p.to]) if (x && d.is(x, ...ARRAY) && x.site && x.site.kind !== 'cloud' && p.from && p.to && (!reachable(d, p.from, p.to) || d.links.some((l) => l.a === x && l.purpose === 'replication' && l.kind === 'eth'))) for (const c of needCore(d, x.site)) link(d, x, c, { kind: 'eth', purpose: 'replication' }, ['path', `${x.name} copies over the network`, 'the link between the sites carries network traffic'])
}
const siteOfEnd = (x: DDevice | undefined, s: DSite | undefined) => x?.site ?? s
function ends(d: Draft, c: Circuit, a: DSite, b: DSite): [DDevice, DDevice, ('A' | 'B')?][] {
  if (b.kind === 'cloud') { const x = d.devices.find((y) => y.site === b) ?? (b.providerId ? d.device({ name: d.shortName(b.providerId)?.replace(/^Microsoft /, '') ?? b.name, productId: b.providerId, site: b, origin: c.origin, line: c.line }) : undefined); return x ? [[at(d, a, 'router')[0] ?? needCore(d, a)[0]!, x]] : [] }
  if (c.kind === 'dark-fibre') {
    const left = fabrics(at(d, a, ...SAN)), right = fabrics(at(d, b, ...SAN)), pairs: [DDevice, DDevice, 'A' | 'B'][] = []
    for (const f of ['A', 'B'] as const) { const x = [...left].find(([, v]) => v === f)?.[0], y = [...right].find(([, v]) => v === f)?.[0]; if (x && y) pairs.push([x, y, f]) }
    if (pairs.length && (c.count ?? 1) > 1) return pairs
    if (pairs[0]) { d.ask(4, `Is there one fiber between ${a.name} and ${b.name}, or two that take separate routes? One is shown.`); return pairs.slice(0, 1) }
  }
  const edge = (s: DSite) => at(d, s, 'wan-optical', 'router')[0] ?? needCore(d, s)[0]!
  return [[edge(a), edge(b)]]
}
function reachable(d: Draft, a: DDevice, b: DDevice): boolean {
  const seen = new Set([a]), queue = [a]
  for (let x = queue.shift(); x; x = queue.shift()) {
    if (x === b) return true
    if (x !== a && d.is(x, ...HOST, ...ARRAY)) continue // data does not pass through servers
    for (const l of d.links) { const y = l.a === x ? l.b : l.b === x ? l.a : undefined; if (y && !seen.has(y)) { seen.add(y); queue.push(y) } }
  }
  return false
}
