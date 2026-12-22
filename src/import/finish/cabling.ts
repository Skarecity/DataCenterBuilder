import type { Draft } from '../draft'
import { squash } from '../text'
import type { Circuit, DAttach, DDevice, DLink, DPartition, DSite } from '../types'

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
const ownStorage = (d: Draft, x: DDevice) => d.ownDisks.has(x) || /\b(?:vxrail|nutanix|hyper-?converged|exadata|vsan)\b/i.test(`${d.catalog.nameOf(x.productId)} ${x.label ?? ''} ${x.config.notes ?? ''}`)

const fromIbm = (d: Draft, x: DDevice) => /\bibm\b/i.test(d.catalog.product(x.productId)?.vendor ?? x.label ?? '')

/** Which array each partition keeps its data on. */
export function attachStorage(d: Draft) {
  const unclear = new Map<DSite, DPartition[]>()
  for (const p of d.partitions) {
    const host = p.device
    if (p.storage.length || p.kind === 'vios' || !host?.site || p.via === 'internal' || d.ownDisks.has(host) || d.is(host, 'cloud-compute') || ownStorage(d, host)) continue
    const arrays = at(d, host.site, ...ARRAY), arch = d.archOf(host)
    if (!arrays.length) continue
    const named = byVolume(d, p, arrays) ?? byDatastore(d, p, arrays)
    // Power and mainframe servers usually sit on IBM storage; x86 servers on whatever else there is
    const likely = arrays.filter((x) => fromIbm(d, x) === (arch !== 'x86')), pool = likely.length ? likely : arrays, pick = named ?? pool[0]!
    const viosHere = d.partitions.some((v) => v.device === host && v.kind === 'vios')
    const via: DAttach['via'] = p.via ?? (arch === 'x86' && d.iscsi ? 'iscsi' : arch === 'z' ? 'ficon' : arch === 'power' && viosHere ? 'npiv' : d.is(pick, 'file-object-storage') ? 'nfs' : at(d, host.site, ...SAN).length || arch === 'power' ? 'fc' : 'iscsi')
    p.storage.push({ device: pick, via, usableTB: p.diskTB })
    d.assume(p, 'storage', `keeps its data on ${pick.name}`, named ? 'a volume or datastore name matches' : arrays.length === 1 ? `${pick.name} is the only array at ${host.site.name}` : `it looks the likeliest of the arrays at ${host.site.name}`)
    if (!named && pool.length > 1) unclear.set(host.site, [...(unclear.get(host.site) ?? []), p])
  }
  for (const [s, ps] of unclear) d.ask(6, `${s.name} has more than one array. Which servers keep their data on which${ps.length < 4 ? `, starting with ${ps.map((p) => p.name).join(' and ')}` : ''}?`)
}
/** "hildb01_data01" belongs to hildb01. Only when no server has the full name do the letters alone decide. */
export function volumeFits(name: string, p: DPartition, all: DPartition[] = [p]): boolean {
  const v = squash(name), n = squash(p.name), stem = n.replace(/\d+$/, '')
  if (n.length > 2 && v.includes(n)) return true
  return stem.length > 4 && v.includes(stem) && !all.some((x) => squash(x.name).length > 2 && v.includes(squash(x.name)))
}
function byVolume(d: Draft, p: DPartition, arrays: DDevice[]): DDevice | undefined {
  const mine = d.volumes.filter((v) => !v.receiving && arrays.includes(v.array) && volumeFits(v.name, p, d.partitions))
  if (!mine.length) return undefined
  p.diskTB ??= +mine.filter((v) => v.array === mine[0]!.array).reduce((n, v) => n + (v.tb ?? 0), 0).toFixed(2) || undefined
  return mine[0]!.array
}
const byDatastore = (d: Draft, p: DPartition, arrays: DDevice[]) => {
  const ds = squash(p.datastore ?? '')
  return ds ? arrays.find((x) => [x.name, x.label ?? '', d.catalog.product(x.productId)?.vendor ?? '', ...(d.catalog.product(x.productId)?.aliases ?? [])].some((w) => w.length > 2 && squash(w).length > 2 && ds.includes(squash(w).replace(/^(?:purestorage)$/, 'pure')))) : undefined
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
    const why = 'no storage switches are described', x86 = hosts.filter((x) => d.archOf(x) === 'x86'), crowd = x86.length > (d.iscsi ? 0 : 2), direct = crowd ? hosts.filter((x) => !x86.includes(x)) : hosts
    if (crowd) for (const a of arrays) link(d, a, needCore(d, s)[0]!, { kind: 'eth', purpose: 'san', speedGb: d.iscsi?.speedGb }, d.iscsi ? undefined : ['path', `${a.name} is reached over the network`, `${why} for the ${x86.length} servers that use it`])
    for (const h of direct) for (const a of arrays) if (d.partitions.some((p) => p.device === h && p.storage.some((y) => y.device === a)) || (arrays.length === 1 && !d.partitions.some((p) => p.device === h))) {
      const iscsi = d.partitions.some((p) => p.device === h && p.storage.some((y) => y.device === a && y.via === 'iscsi'))
      link(d, h, a, { kind: iscsi ? 'eth' : d.is(h, 'mainframe') ? 'ficon' : 'fc', purpose: 'san', speedGb: d.sanSpeedGb }, ['path', `${h.name} is connected directly to ${a.name}`, why])
    }
    if (hosts.length > 1 && arrays.length && !(crowd && d.iscsi)) d.ask(5, `How do the ${crowd ? 'x86 ' : ''}servers at ${s.name} reach the storage: through SAN switches, over the network, or cabled straight in?`)
    for (const t of tapes) { const h = hosts.find((x) => d.archOf(x) !== 'x86') ?? hosts[0]; if (h && !d.links.some((l) => l.a === t || l.b === t)) link(d, h, t, { kind: d.is(h, 'mainframe') ? 'ficon' : 'sas', purpose: 'backup' }, ['path', `attached to ${h.name}`, 'the text does not say how the tape is connected']) }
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
    link(d, x, e.x, { kind: z ? 'ficon' : 'fc', purpose: 'san', fabric: e.f, speedGb: speed(e.x) }, e === ends[0] ? why(x) : undefined)
  }
  for (const t of tapes) link(d, t, ends[0]!.x, { kind: d.is(t, 'virtual-tape') && hosts.some((h) => d.is(h, 'mainframe')) ? 'ficon' : 'fc', purpose: 'backup', fabric: ends[0]!.f }, ['fabric', `${t.name} is cabled to one storage switch`, 'the text does not say how the tape is connected'])
  // further switches in the same fabric hang off the first one
  for (const [x, f] of side) if (first.get(f) !== x && !d.links.some((l) => l.purpose === 'isl' && (l.a === x || l.b === x))) link(d, first.get(f)!, x, { kind: 'fc', purpose: 'isl', fabric: f, speedGb: speed(x) }, ['fabric', `${x.name} extends fabric ${f}`, 'more than two storage switches are described, but not how they join'])
  if (switches.length === 1 && hosts.length) d.ask(3, `Is ${switches[0]!.name} the only storage switch at ${s.name}? With one, its failure cuts every server off from its data.`)
}

export function cableSan(d: Draft) {
  for (const s of d.sites) {
    if (s.kind === 'cloud') continue
    for (const t of at(d, s, 'tape-library')) if (t.beside && t.beside.site === s) link(d, t.beside, t, { kind: 'sas', purpose: 'backup' }, ['path', `attached to ${t.beside.name}`, 'the drive is described together with that server'])
    const switches = at(d, s, ...SAN), arrays = at(d, s, ...ARRAY), tapes = at(d, s, 'tape-library', 'virtual-tape').filter((t) => !t.beside)
    const hosts = at(d, s, ...HOST).filter((x) => !ownStorage(d, x) && (!d.partitions.some((p) => p.device === x && p.kind !== 'vios') || d.partitions.some((p) => p.device === x && p.storage.some((a) => a.via !== 'internal'))))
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

const core = (d: Draft, s: DSite) => { const all = at(d, s, 'lan-switch'), named = all.filter((x) => /core|spine/i.test(`${x.name} ${x.role ?? ''}`)); return (named.length ? named : all).slice(0, 2) }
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
    const cores = needCore(d, s)
    for (const x of hosts) for (const c of cores) link(d, x, c, { kind: 'eth', purpose: 'lan' }, c === cores[0] ? ['path', `${x.name} is on the network through ${cores.map((y) => y.name).join(' and ')}`, 'the text does not describe the network cabling'] : undefined)
    for (const x of others) link(d, x, cores[0]!, { kind: 'eth', purpose: d.is(x, 'backup-appliance') ? 'backup' : 'lan' }, ['path', `${x.name} is on the network`, 'the text does not describe the network cabling'])
    if (cores.length === 2) link(d, cores[0]!, cores[1]!, { kind: 'eth', purpose: 'lan' })
    for (const x of at(d, s, 'lan-switch')) if (!cores.includes(x)) link(d, x, cores[0]!, { kind: 'eth', purpose: 'lan' }, ['path', `${x.name} connects to ${cores[0]!.name}`, 'the text does not describe the network cabling'])
    for (const h of at(d, s, 'management-console')) for (const x of hosts) if (d.archOf(x) === 'power') link(d, h, x, { kind: 'eth', purpose: 'mgmt' }, ['path', `${h.name} manages the Power servers at ${s.name}`, 'they are at the same site'])
    // storage reached over the network
    for (const x of hosts) for (const p of d.partitions) if (p.device === x) for (const a of p.storage) if (/^(?:iscsi|nfs|smb|nvme-of)$/.test(a.via) && !joined(d, x, a.device)) link(d, a.device, cores[0]!, { kind: 'eth', purpose: 'san' })
  }
}

/** Links between buildings. The circuits come from the text; which machines sit at each end is worked out here. */
export function cableSites(d: Draft, main: DSite) {
  const far = d.sites.filter((s) => s !== main && s.kind !== 'cloud'), crossing = d.protections.filter((p) => siteOfEnd(p.to, p.toSite) && siteOfEnd(p.to, p.toSite) !== (p.from?.site ?? main))
  const used = new Set<DSite>()
  for (const c of d.circuits) {
    const other = c.sites.find((s) => s !== main) ?? far.find((s) => s.role === 'dr' || s.role === 'ha') ?? far[0] ?? d.sites.find((s) => s.kind === 'cloud')
    if (!other) { d.ask(5, `The text mentions a link (${c.origin.trim().slice(0, 60)}). Where does it go?`); continue }
    used.add(other)
    const copies = crossing.some((p) => siteOfEnd(p.to, p.toSite) === other)
    const purpose: DLink['purpose'] = other.kind === 'cloud' ? 'cloud' : copies ? 'replication' : 'wan'
    for (const [a, b, f] of ends(d, c, main, other)) link(d, a, b, { kind: c.kind, purpose, speedGb: c.speedGb, count: f && (c.count ?? 1) > 1 ? undefined : c.count, distanceKm: c.distanceKm ?? other.distanceKm, rttMs: c.rttMs, encrypted: c.encrypted, fabric: f }).origin ??= c.origin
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
  for (const p of crossing) for (const x of [p.from, p.to]) if (x && d.is(x, ...ARRAY) && x.site && x.site.kind !== 'cloud' && p.from && p.to && !reachable(d, p.from, p.to)) link(d, x, needCore(d, x.site)[0]!, { kind: 'eth', purpose: 'replication' }, ['path', `${x.name} copies over the network`, 'the link between the sites carries network traffic'])
}
const siteOfEnd = (x: DDevice | undefined, s: DSite | undefined) => x?.site ?? s
function ends(d: Draft, c: Circuit, a: DSite, b: DSite): [DDevice, DDevice, ('A' | 'B')?][] {
  if (b.kind === 'cloud') { const x = d.devices.find((y) => y.site === b); return x ? [[at(d, a, 'router')[0] ?? needCore(d, a)[0]!, x]] : [] }
  if (c.kind === 'dark-fibre') {
    const left = fabrics(at(d, a, ...SAN)), right = fabrics(at(d, b, ...SAN)), pairs: [DDevice, DDevice, 'A' | 'B'][] = []
    for (const f of ['A', 'B'] as const) { const x = [...left].find(([, v]) => v === f)?.[0], y = [...right].find(([, v]) => v === f)?.[0]; if (x && y) pairs.push([x, y, f]) }
    if (pairs.length && (c.count ?? 1) > 1) return pairs
    if (pairs[0]) { d.ask(4, `Is there one fibre between ${a.name} and ${b.name}, or two that take separate routes? One is shown.`); return pairs.slice(0, 1) }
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
