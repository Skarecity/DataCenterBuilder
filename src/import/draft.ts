import type { Catalog } from '@/catalog/load'
import { matcherFor, type Matcher } from './matcher'
import type { AppMention } from './notes/apps'
import type { Sentence } from './notes/sentences'
import { squash } from './text'
import type { Circuit, DDevice, DeviceConfig, DLink, DObject, DPartition, DProtection, DRack, DSite, DSoftware, DWorkload, Line, Reach, Remark, Volume } from './types'

const GENERIC_SITE = new Set(`the a an dc datacenter datacentre data center centre site sites colo colocation facility room building location main primary secondary second first production prod dr disaster recovery backup
our their old new campus cloud own cage hall floor in at of and vcenter`.split(/\s+/))
/** The words that tell one site from another: "Quay Street colo" and "DC-Quay" share "quay". */
export function siteWords(name: string): string[] {
  const all = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean), own = all.filter((w) => !GENERIC_SITE.has(w) && !/^(?:street|st|road|rd|avenue|ave|[a-z]{2})$/.test(w))
  return own.length ? own : all.filter((w) => /^(?:\d+|[a-z])$/.test(w)).map((w) => `#${w}`)
}

export interface DeviceFacts {
  name?: string; serial?: string; productId?: string; label?: string; category?: string; candidates?: string[]; site?: DSite; config?: DeviceConfig
  origin?: string; line?: number; role?: string; said?: string // the words used, for a machine with no name of its own
}

export class Draft {
  readonly matcher: Matcher
  readonly sites: DSite[] = []; readonly racks: DRack[] = []; readonly devices: DDevice[] = []; readonly partitions: DPartition[] = []
  readonly workloads: DWorkload[] = []; readonly links: DLink[] = []; readonly protections: DProtection[] = []; readonly software: DSoftware[] = []
  readonly circuits: Circuit[] = []; readonly volumes: Volume[] = []; readonly remarks: Remark[] = []
  readonly understood: { line: number; text: string; as: string; objects: DObject[] }[] = []
  readonly unread: { line: number; text: string }[] = []
  readonly doubts: { rank: number; text: string }[] = [] // questions raised while reading
  readonly notes: string[] = []
  /** Partitions and virtual machines the notes count without naming. */
  readonly counts: { n: number; what: string }[] = []
  clientName?: string; industry?: string
  sanSpeedGb?: number
  pendingKm?: { km: number; s: string }
  /** Servers that run a hypervisor, so what runs on them is a virtual machine. */
  readonly hypervised = new Set<DDevice>()
  /** Applications the notes name without saying which partition runs them. */
  readonly unplaced: { app: AppMention; on?: DDevice; own?: boolean; line: Line; origin: string }[] = []
  /** Applications that could not be placed anywhere sensible. They are asked about, not drawn. */
  readonly adrift: { name: string; line: number; origin: string }[] = []
  /** Servers with their data on their own disks. */
  readonly ownDisks = new Set<DDevice>()
  /** Storage reached over the network, as the notes put it. */
  iscsi?: { speedGb?: number }
  /** How many sites the notes say there are. */
  siteCount?: number
  /** The notes say recovery is tested, without saying when. */
  vagueTest = false
  /** Servers are cabled straight into the storage, when the notes say so. */
  direct = false
  /** What the notes say is not replicated or not backed up, so no copy of "everything" claims to cover it. */
  readonly uncovered: { backup: boolean; partitions: DPartition[]; devices: DDevice[] }[] = []
  /** How long the last recovery test took, when the notes say. */
  tookMin?: number
  took?: { unit: string; line: number }
  npivSeen = false
  /** Power and cooling as described. Applied once the sites are settled. */
  readonly room: { key: 'ups' | 'generator' | 'powerFeeds'; has: boolean; site?: DSite }[] = []
  readonly switchSpeed = new Map<DDevice, number>()
  readonly isl: { from: DDevice; to: string; line: Line }[] = []
  /** Volumes each array-level copy names. Turned into the servers that use them once everything has been read. */
  readonly copying = new Map<DProtection, string[]>()
  /** The server or array the listing being read belongs to, when an earlier listing named it. */
  readonly at: { system?: DDevice; array?: DDevice } = {}
  /** Machines each line of the notes mentions, for the sentences that follow on the same line. */
  readonly onLine = new Map<number, DDevice[]>()
  /** Sentences about systems whose server had not been named yet. */
  readonly waiting: Sentence[] = []
  /** Smaller places named together, by the word used for them: yard -> Lubbock, Midland, Hobbs. */
  readonly places = new Map<string, DSite[]>()
  /** Places the client has left: "moved DR out of the old Duluth room". */
  readonly vacated = new Set<string>()
  /** Names the notes give to partitions, collected before places are looked for. */
  readonly runs = new Set<string>()
  readonly targets: { workloads: DWorkload[]; rpoMin?: number; rtoMin?: number; line: number; origin: string }[] = []
  readonly tests: { at: string; about: 'restore' | 'failover' | 'any'; site?: DSite; protections: DProtection[]; servers?: DDevice[]; tookMin?: number; away?: boolean; line: number; origin: string }[] = []
  private readonly bySerial = new Map<string, DDevice>()
  private readonly byName = new Map<string, DDevice[]>()
  private readonly partsByName = new Map<string, DPartition[]>()

  constructor(readonly catalog: Catalog) { this.matcher = matcherFor(catalog) }

  read(line: number, text: string, as: string, ...objects: (DObject | undefined)[]) { this.understood.push({ line, text, as, objects: objects.filter((x): x is DObject => !!x) }) }
  skip(line: number, text: string) { if (text.trim()) this.unread.push({ line, text }) }
  assume(on: DObject, field: string, value: string, why: string) { if (!on.assumed.some((a) => a.field === field && a.value === value)) on.assumed.push({ field, value, why }) }
  /** Rank 1 is asked first. */
  ask(rank: number, text: string) { if (!this.doubts.some((d) => d.text === text)) this.doubts.push({ rank, text }) }
  /** Keeps the first value and raises the difference, so nothing is silently overwritten. */
  settle<T extends DObject, K extends keyof T>(on: T, field: K, value: T[K] | undefined, what?: string) {
    if (value === undefined || value === '') return
    const had = on[field]
    if (had === undefined || had === '') { on[field] = value; return }
    if (had === value) return
    const [a, b] = [String(had), String(value)]
    if (b.startsWith(a)) { on[field] = value; return }
    if (what && !a.startsWith(b) && 'name' in on) this.ask(3, `Two sources disagree about ${on.name}: one says ${what} ${a}, another says ${b}. Which is right?`)
  }

  site(f: { name?: string; role?: DSite['role']; kind?: DSite['kind']; providerId?: string; region?: string; origin?: string; line?: number }): DSite {
    const words = f.name ? siteWords(f.name) : []
    let s = f.name ? this.findSite(f.name) : undefined
    if (!s && f.role) s = this.sites.find((x) => x.role === f.role && x.roleSaid && (!f.name || !x.named) && (f.kind ?? x.kind) === x.kind)
    if (!s) {
      s = { what: 'site', name: f.name ?? '', aka: new Set(), role: f.role ?? 'production', kind: f.kind ?? 'own', named: !!f.name, roleSaid: !!f.role, assumed: [], origin: f.origin, line: f.line }
      this.sites.push(s)
    }
    if (f.name && s.named && f.name.startsWith(`${s.name} `) && /^(?: [A-Z][\w'.]*){1,2}$/.test(f.name.slice(s.name.length))) s.name = f.name // "Quay" in a listing is "Quay Street" in the notes
    if (f.name && !s.named) { s.name = f.name; s.named = true }
    if (f.role && !s.roleSaid) { s.role = f.role; s.roleSaid = true }
    if (f.kind && s.kind === 'own') s.kind = f.kind
    s.providerId ??= f.providerId; s.region ??= f.region; s.origin ??= f.origin
    for (const w of words) s.aka.add(w)
    return s
  }
  findSite(name: string): DSite | undefined {
    const words = siteWords(name)
    if (!words.length) return undefined
    const scored = this.sites.map((s) => ({ s, n: words.filter((w) => s.aka.has(w)).length, all: Math.min(words.length, s.aka.size) })).filter((x) => x.n > 0 && x.n >= x.all)
    return scored.sort((a, b) => b.n - a.n)[0]?.s
  }
  /** The main site, when the text has given one. */
  get home(): DSite | undefined { return this.sites.find((s) => s.role === 'production' && s.roleSaid) ?? this.sites.find((s) => s.role === 'production' && s.kind !== 'cloud') }

  /** A machine: the one already known by serial number, then by name, then by type; otherwise a new one. */
  device(f: DeviceFacts, taken: ReadonlySet<DDevice> = new Set()): DDevice {
    const d = this.findDevice(f, taken) ?? this.newDevice(f)
    this.learn(d, f)
    return d
  }
  findDevice(f: DeviceFacts, taken: ReadonlySet<DDevice> = new Set()): DDevice | undefined {
    const serial = f.serial?.toUpperCase()
    if (serial && this.bySerial.has(serial)) return this.bySerial.get(serial)
    const apart = (d: DDevice) => (!!serial && !!d.config.serial && d.config.serial !== serial) || (!!f.site && !!d.site && f.site !== d.site)
    if (f.name) {
      const same = (this.byName.get(squash(f.name)) ?? []).find((d) => !apart(d) && !taken.has(d))
      if (same) return same
    }
    // a machine described only by type becomes the one that now has a name or serial, and the other way round
    if (!f.productId && !f.candidates && !f.category) return undefined
    const fits = this.devices.filter((d) => {
      if (taken.has(d) || apart(d) || (d.named && f.name)) return false
      if (f.productId) return d.productId === f.productId || (!d.productId && !!d.candidates?.includes(f.productId))
      if (f.candidates) return d.productId ? f.candidates.includes(d.productId) : squash(d.label ?? '') === squash(f.label ?? '')
      return !d.productId && d.category === f.category && (!d.label || !f.label || squash(d.label) === squash(f.label))
    })
    return fits.find((d) => d.site === f.site) ?? fits[0]
  }
  private newDevice(f: DeviceFacts): DDevice {
    const d: DDevice = { what: 'device', name: f.name ?? f.said ?? f.label ?? this.shortName(f.productId) ?? 'Machine', named: !!f.name, config: {}, assumed: [], origin: f.origin, line: f.line }
    this.devices.push(d)
    if (f.name) this.index(d)
    return d
  }
  private learn(d: DDevice, f: DeviceFacts) {
    if (f.name && !d.named) { d.name = f.name; d.named = true; this.index(d) }
    if (f.serial) { d.config.serial ??= f.serial.toUpperCase(); this.bySerial.set(f.serial.toUpperCase(), d) }
    d.site ??= f.site; d.role ??= f.role; d.origin ??= f.origin; d.line ??= f.line
    if (f.productId && !d.productId) { d.productId = f.productId; d.label = undefined; d.candidates = undefined }
    if (!d.productId) { d.label ??= f.label; d.candidates ??= f.candidates; d.category ??= f.category }
    this.configure(d, f.config)
  }
  /** Adds what is now known about a machine already on the list, without looking for another that might match. */
  identify(d: DDevice, f: DeviceFacts) { this.learn(d, f) }
  configure(d: DDevice, c: DeviceConfig = {}) {
    for (const [k, v] of Object.entries(c) as [keyof DeviceConfig, never][]) {
      if (v === undefined) continue
      if (k === 'notes') { const had = d.config.notes?.toLowerCase() ?? ''; if (v && !had.includes(String(v).toLowerCase())) d.config.notes = [d.config.notes, v].filter(Boolean).join('; ') } else if (d.config[k] === undefined) d.config[k] = v
    }
  }
  rename(d: DDevice, name: string) { d.name = name; d.named = true; this.index(d) }
  private index(d: DDevice) { const k = squash(d.name); this.byName.set(k, [...(this.byName.get(k) ?? []), d]) }
  named(name: string): DDevice | undefined { return this.byName.get(squash(name))?.[0] }
  shortName(productId?: string): string | undefined {
    const p = this.catalog.product(productId)
    if (!p) return undefined
    const known = p.category.startsWith('cloud-') ? /\(([A-Z]{2,6})\)/.exec(p.name)?.[1] : undefined
    if (known) return known
    const bare = p.name.replace(/\([^)]*\)/g, '').trim(), short = bare.replace(new RegExp(`^(?:${p.vendor.replace(/[^\w ]/g, '.')}|${p.vendor.split(' ')[0]}|IBM) `), '').replace(/^(?:Storage Networking|System Storage|System Networking|Storage|Power(?= [A-Z]\d)) /, '')
    return short || bare
  }

  rack(name: string, site: DSite): DRack {
    const found = this.racks.find((r) => r.site === site && squash(r.name) === squash(name))
    if (found) return found
    const r: DRack = { what: 'rack', name, site, assumed: [] }
    this.racks.push(r)
    return r
  }

  partition(f: { name?: string; device?: DDevice; kind?: DPartition['kind']; origin?: string; line?: number; said?: string }): DPartition {
    const same = f.name ? this.findPartition(f.name, f.device) : undefined
    if (same) { same.device ??= f.device; return same }
    const p: DPartition = { what: 'partition', name: f.name ?? f.said ?? 'Partition', named: !!f.name, device: f.device, kind: f.kind ?? 'lpar', storage: [], assumed: [], origin: f.origin, line: f.line }
    this.partitions.push(p)
    if (f.name) this.callPartition(p, f.name)
    return p
  }
  callPartition(p: DPartition, name: string) { p.name = name; p.named = true; const k = squash(name); this.partsByName.set(k, [...(this.partsByName.get(k) ?? []), p]) }
  findPartition(name: string, device?: DDevice): DPartition | undefined {
    const all = this.partsByName.get(squash(name.replace(/\.[a-z][\w.-]*$/i, ''))) ?? this.partsByName.get(squash(name)) ?? []
    return all.find((p) => p.device === device) ?? all.find((p) => !device || !p.device)
  }

  workload(name: string, productId?: string, candidates?: string[]): DWorkload {
    const known = this.workloads.find((w) => w.members.length > 0 && !w.candidates && squash(w.name) === squash(name))
    if (known && (!productId || !known.productId)) return known
    const same = this.workloads.find((w) => (productId ? w.productId === productId || !!w.candidates?.includes(productId) : squash(w.name) === squash(name) || (!!w.productId && !!candidates?.includes(w.productId))))
    if (same) { if (productId && !same.productId) { same.productId = productId; same.candidates = undefined; same.name = name } return same }
    const w: DWorkload = { what: 'workload', name, productId, candidates, members: [], assumed: [] }
    this.workloads.push(w)
    return w
  }
  join(w: DWorkload, p: DPartition, tier: DWorkload['members'][number]['tier'] = 'all') {
    const m = w.members.find((x) => x.partition === p)
    if (!m) w.members.push({ partition: p, tier }); else if (m.tier === 'all' && tier !== 'all') m.tier = tier
  }

  reach(part: Partial<Reach> = {}): Reach { return { os: new Set(), vms: false, partitions: [], devices: [], workloads: [], said: false, ...part } }
  /** `apart` is for a second copy of the same kind: it is never folded into the first. */
  protect(p: Omit<DProtection, 'what' | 'assumed'>, apart = false): DProtection {
    const same = this.protections.find((x) => (apart ? x.name === p.name : x.standIn === p.standIn) && x.kind === p.kind && (x.productId ?? '') === (p.productId ?? x.productId ?? '') && (!p.to || !x.to || x.to === p.to) && (!landing(p) || !landing(x) || landing(x) === landing(p))
      && (!p.reach.said || !x.reach.said || sameReach(x.reach, p.reach)))
    if (!same) { const made: DProtection = { ...p, what: 'protection', assumed: [] }; this.protections.push(made); return made }
    for (const [k, v] of Object.entries(p)) if (v !== undefined && (same as unknown as Record<string, unknown>)[k] === undefined) (same as unknown as Record<string, unknown>)[k] = v
    if (p.reach.said && !same.reach.said) same.reach = p.reach
    return same
  }

  install(s: Omit<DSoftware, 'what' | 'assumed'>): DSoftware {
    const place = (x: DSoftware['on']) => ('at' in x ? x.at : x.kind)
    const same = this.software.find((x) => (s.productId ? x.productId === s.productId : squash(x.label ?? '') === squash(s.label ?? '')) && (place(x.on) === place(s.on) || s.on.kind === 'environment'))
    if (same) { same.version ??= s.version; return same }
    const made: DSoftware = { ...s, what: 'software', assumed: [] }
    this.software.push(made)
    return made
  }

  categoryOf(d: DDevice): string | undefined { return this.catalog.product(d.productId)?.category ?? d.category }
  is(d: DDevice, ...categories: string[]): boolean { return categories.includes(this.categoryOf(d) ?? '') }
  archOfProduct(id: string): 'power' | 'z' | 'x86' | undefined { return this.archOf({ productId: id } as DDevice) }
  /** Processor family, which decides what can run on a machine. */
  archOf(d: DDevice): 'power' | 'z' | 'x86' | undefined {
    const c = this.categoryOf(d)
    if (c === 'mainframe') return 'z'
    if (c === 'cloud-compute') return /power/.test(d.productId ?? '') ? 'power' : undefined
    if (c !== 'server') return undefined
    const p = this.catalog.product(d.productId), words = `${p?.name ?? ''} ${p?.vendor ?? ''} ${d.label ?? ''} ${(d.candidates ?? []).map((x) => this.catalog.product(x)?.name).join(' ')}`
    if (/\bpower ?(?:\d|[els]\d|sys|serv)|\bibm power|iseries|as\/?400|pseries|i5\b/i.test(words)) return 'power'
    return p || /esx|vmware|hyper-v|x86|intel|windows|linux|dell|hpe?\b|lenovo|cisco|ucs|blade|rack/i.test(words) ? 'x86' : undefined
  }
}

/** Where a copy ends up. A copy in the next rack and a copy in the cloud are two copies. */
const landing = (p: { to?: DDevice; toSite?: DSite }) => p.to?.site ?? p.toSite
const sameReach = (a: Reach, b: Reach) => a.vms === b.vms && [...a.os].join() === [...b.os].join() && a.partitions.join() === b.partitions.join() && a.partitions.every((p, i) => p === b.partitions[i]) && a.workloads.every((p, i) => p === b.workloads[i]) && a.workloads.length === b.workloads.length && a.devices.length === b.devices.length && a.devices.every((p, i) => p === b.devices[i])
