import type { Catalog } from '@/catalog/load'
import type { Product } from '@/catalog/schema'
import { checkReferences, Environment } from '@/model/environment'
import { complete, type Circuit } from './complete'
import { matcherFor, type Matcher } from './matcher'
import { isMachine } from './notes/machines'
import { stanceOf } from './notes/stance'
import { repair, type Repairs } from './repair'
import { shape } from './shape'
import { osLevel } from './formats/format'
import { listing, plural, squash } from './text'
import type { ImportResult } from './types'

/** Reads a saved environment, or the answer an assistant gave to the instructions in `aiPrompt`. */

type Item = Record<string, unknown> & { id?: string; name?: string }
type Loose = Record<string, Item[]>
const LISTS = ['sites', 'racks', 'devices', 'partitions', 'workloads', 'links', 'protections', 'software'] as const
const ONE: Record<string, string> = { sites: 'site', racks: 'rack', devices: 'machine', partitions: 'partition', workloads: 'application', links: 'connection', protections: 'protection', software: 'software entry' }

function jsonIn(text: string): unknown {
  const fence = /```(?:json|json5|jsonc)?\s*\n?([\s\S]*?)```/i.exec(text)?.[1] ?? text, from = fence.indexOf('{'), to = fence.lastIndexOf('}')
  if (from < 0) throw new Error('There is no JSON in this text. Paste the whole answer, starting with the first curly bracket.')
  if (to < from) throw new Error('The answer stops before the end. Ask the assistant to continue, then paste all of it.')
  const body = fence.slice(from, to + 1)
  const tries = [body, body.replace(/[\u201C\u201D]/g, '"'), tidy(body.replace(/[\u201C\u201D]/g, '"'))]
  let first: unknown
  for (const t of tries) try { return JSON.parse(t) } catch (e) { first ??= e }
  const at = /position (\d+)/.exec(String(first))?.[1], line = at ? body.slice(0, +at).split('\n').length : undefined
  const open = (body.match(/[{[]/g) ?? []).length - (body.match(/[}\]]/g) ?? []).length
  throw new Error(open > 0 ? 'The answer stops before the end. Ask the assistant to continue, then paste all of it.' : `The JSON has a mistake${line ? ` near line ${line}: ${body.split('\n')[line - 1]!.trim().slice(0, 60)}` : ''}. Ask the assistant to correct it, or fix that line.`)
}
/** Removes comments and trailing commas, leaving text inside quotes alone. */
const tidy = (s: string) => s.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : '')).replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (m) => (m[0] === '"' ? m : ''))

export function importJson(text: string, catalog?: Catalog): ImportResult {
  const raw = jsonIn(text)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('The JSON should be one object that describes the whole data center.')
  const outer = raw as Record<string, unknown>, inner = (outer.environment ?? outer.env ?? outer) as Record<string, unknown>
  if (typeof inner !== 'object' || !LISTS.some((k) => k in inner)) throw new Error('This JSON does not describe a data center. It needs at least a list called "sites" and a list called "devices".')
  if (typeof inner.schema === 'number' && inner.schema > 1) throw new Error('This file was saved by a newer version of the tool. Open it there, or update this one.')
  const fixes: Repairs = { changed: [], dropped: [] }, src = inner === outer ? Object.fromEntries(Object.entries(outer).filter(([k]) => !['questions', 'unread'].includes(k))) : inner
  // what the tool saved needs no repair, and must open exactly as it was; anything else is mended first
  const clean = Environment.safeParse(src), exact = clean.success && same(clean.data, src)
  const env = (exact ? clean.data : repair(counted(src), shape(), '', fixes)) as unknown as Loose & { schema: number; name: string }
  env.schema = 1; env.name ??= 'New client'
  for (const k of LISTS) env[k] ??= []
  if (!env.sites!.length) { env.sites!.push({ id: 'main-site', name: 'Main site', role: 'production', assumed: [{ field: 'name', value: 'Main site', why: 'the answer lists no sites' }] }); fixes.changed.push('sites: added one, because none was listed') }
  for (const [k, list] of Object.entries(env)) if (Array.isArray(list)) for (const [i, x] of list.entries()) if (!x || typeof x !== 'object') throw new Error(`In ${k}, entry ${i + 1} is not an object.`)
  const saved = exact || LISTS.every((k) => env[k]!.every((x) => Array.isArray(x.assumed)))
  identify(env, fixes, exact)
  const known = !catalog || (saved && hasProducts(env, catalog)), circuits = betweenSites(env)
  connect(env, fixes, saved)
  if (!known) recognise(env, catalog)
  const ours = known || (exact && inner === outer && !hasProducts(env, catalog)) // a file saved here with nothing the library knows
  const done = Environment.safeParse(env)
  if (!done.success) throw new Error(problems(done.error.issues, env))
  const broken = checkReferences(done.data)
  if (broken.length) throw new Error(`Parts of the answer do not fit together: ${broken.slice(0, 3).join('; ')}.`)

  const filled = ours ? undefined : complete(done.data, catalog, circuits), e = filled?.env ?? done.data, lineOf = lineFinder(text), understood: ImportResult['understood'] = []
  for (const k of LISTS) for (const x of e[k]) {
    const name = 'name' in x ? x.name : 'label' in x && x.label ? x.label : x.id, model = 'productId' in x && x.productId && catalog?.product(x.productId) ? catalog.nameOf(x.productId) : 'label' in x ? x.label : undefined
    if (k !== 'links') understood.push({ line: lineOf(x.id), text: ('origin' in x && x.origin) || name, as: `${ONE[k]!.replace(/^./, (c) => c.toUpperCase())}: ${name}${model && model !== name ? `, ${model}` : ''}`, objectIds: [x.id] })
  }
  if (e.links.length) understood.push({ line: lineOf(e.links[0]!.id), text: 'links', as: plural(e.links.length, 'connection'), objectIds: e.links.map((l) => l.id) })
  const assumed = guesses(e)
  for (const t of fixes.changed) assumed.push({ objectId: '', text: `Corrected in the answer. ${t}.` })
  const texts = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : typeof x === 'object' && x && 'text' in x ? String(x.text) : '')).filter(Boolean) : [])
  const unread = [...fixes.dropped.map((d) => d.text), ...texts(outer.unread)].map((t, i) => ({ line: i + 1, text: t }))
  return { env: e, format: [{ id: 'environment-json', title: 'Saved environment', lines: [1, text.split('\n').length] }], understood, assumed, unread, questions: [...new Set([...texts(outer.questions), ...(filled?.asks ?? [])])].slice(0, 10) }
}

/** The same guess about several things reads as one line. */
function guesses(e: Environment): ImportResult['assumed'] {
  const groups = new Map<string, { objectId: string; names: string[]; value: string; why: string; links: boolean }>()
  for (const k of LISTS) for (const x of e[k]) for (const a of x.assumed) {
    if (!a.value && !a.why) continue
    const name = 'name' in x && x.name ? x.name : x.id, links = k === 'links', key = [k, links || a.value, a.field, a.why].join('|'), g = groups.get(key)
    if (g) g.names.push(name); else groups.set(key, { objectId: x.id, names: [name], value: a.value, why: a.why.replace(/\.$/, ''), links })
  }
  return [...groups.values()].map((g) => {
    const because = g.why && ` because ${g.why}`, who = g.names.length > 4 ? `${g.names.slice(0, 3).join(', ')} and ${g.names.length - 3} more` : listing(g.names)
    if (g.links && g.names.length > 2) return { objectId: g.objectId, text: `${g.names.length} connections are drawn the usual way${because && `,${because}`}.` }
    if (g.links || g.value.startsWith(g.names[0]!)) return { objectId: g.objectId, text: `${[g.value, because.trim()].filter(Boolean).join(', ')}.` }
    return { objectId: g.objectId, text: `${who}: ${[g.value, because.trim()].filter(Boolean).join(', ')}.` }
  })
}

/** "count": 20 on a machine means twenty of them, so a long list of identical servers need not be written out. */
function counted(src: Record<string, unknown>): Record<string, unknown> {
  const all = new Map<string, string[]>(), list = (k: string) => (Array.isArray(src[k]) ? (src[k] as Item[]) : [])
  const devices = list('devices').flatMap((x) => {
    const { count, ...one } = x ?? {}, n = Math.min(500, Math.round(Number(count)))
    if (!x || typeof x !== 'object' || !(n > 1)) return [x && typeof x === 'object' ? one : x]
    const id = x.id ?? squash(String(x.name ?? x.label ?? 'machine')), name = String(x.name ?? x.label ?? 'Machine'), ids = Array.from({ length: n }, (_, i) => (i ? `${id}-${i + 1}` : id))
    all.set(id, ids)
    return ids.map((y, i) => ({ ...one, id: y, name: `${name} ${i + 1}` }))
  })
  if (!all.size) return { ...src, ...(devices.length && { devices }) }
  const every = (v: unknown) => all.get(String(v)) ?? [v]
  const links = list('links').flatMap((l) => every(l?.a).flatMap((a, i) => every(l?.b).map((b, j) => ({ ...l, a, b, ...((i || j) && { id: `${l.id ?? 'link'}-${i + 1}-${j + 1}` }) }))))
  const protections = list('protections').map((p) => { const s = p?.scope as Record<string, unknown> | undefined; return s && Array.isArray(s.deviceIds) ? { ...p, scope: { ...s, deviceIds: s.deviceIds.flatMap(every) } } : p })
  return { ...src, devices, ...(links.length && { links }), ...(protections.length && { protections }) }
}

/** Takes out the circuits that name buildings, not machines. Which machines sit at each end is worked out later. */
function betweenSites(env: Loose): Circuit[] {
  const is = (list: string, v: unknown) => env[list]!.some((x) => x.id === v || (!!x.name && squash(x.name) === squash(String(v)))), idIn = (v: unknown) => env.sites!.find((x) => x.id === v || squash(String(x.name)) === squash(String(v)))?.id
  const out: Circuit[] = []
  env.links = env.links!.filter((l) => {
    const ends = [l.a, l.b].map((v) => (is('devices', v) ? String(v) : idIn(v)))
    if (!ends[0] || !ends[1] || [l.a, l.b].every((v) => is('devices', v))) return true
    out.push({ ...(l as Partial<Circuit>), a: ends[0], b: ends[1] })
    return false
  })
  return out
}

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>, keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && same(x[k], y[k]))
}
/** An assistant cannot see the library, so a file that names products in it was saved here. */
const hasProducts = (env: Loose, catalog: Catalog) => LISTS.some((k) => env[k]!.some((x) => !!catalog.product((x.productId ?? x.osId) as string | undefined)))

/** Other parts of the tool write "siteId:A" for one side of a site, so an id may not hold a colon. References move with it. */
function withoutColons(env: Loose) {
  const moved = new Map<string, Map<string, string>>()
  for (const k of LISTS) {
    const used = new Set(env[k]!.map((x) => x.id)), to = new Map<string, string>()
    for (const x of env[k]!) if (x.id?.includes(':')) {
      const base = x.id.replace(/:+/g, '-').replace(/^-+|-+$/g, '') || 'item'
      let id = to.get(x.id) ?? base
      if (!to.has(x.id)) { for (let i = 2; used.has(id); i++) id = `${base}-${i}`; to.set(x.id, id); used.add(id) }
      x.id = id
    }
    if (to.size) moved.set(k, to)
  }
  if (!moved.size) return
  const point = (x: Item | undefined, key: string, list: string) => { const id = x && moved.get(list)?.get(String(x[key])); if (x && id) x[key] = id }
  const each = (v: unknown) => (Array.isArray(v) ? (v as Item[]) : [])
  for (const x of env.racks!) point(x, 'siteId', 'sites')
  for (const x of env.devices!) { point(x, 'siteId', 'sites'); point(x, 'rackId', 'racks') }
  for (const x of env.partitions!) { point(x, 'deviceId', 'devices'); for (const s of each(x.storage)) point(s, 'deviceId', 'devices') }
  for (const x of env.workloads!) for (const m of each(x.members)) point(m, 'partitionId', 'partitions')
  for (const x of env.links!) { point(x, 'a', 'devices'); point(x, 'b', 'devices') }
  for (const x of env.protections!) {
    point(x, 'fromDeviceId', 'devices'); point(x, 'toDeviceId', 'devices'); point(x, 'toSiteId', 'sites')
    const s = x.scope as Record<string, unknown> | undefined
    for (const [k, list] of [['partitionIds', 'partitions'], ['deviceIds', 'devices']] as const) if (s && Array.isArray(s[k])) s[k] = (s[k] as string[]).map((v) => moved.get(list)?.get(v) ?? v)
  }
  for (const x of env.software!) { const on = x.on as Item | undefined, list = { site: 'sites', device: 'devices', partition: 'partitions', environment: 'software' }[String(on?.kind)]; if (list) point(on, 'id', list) }
}

/** Gives every object an id nobody else has. A saved file may use one id in two lists, which confuses nothing. */
function identify(env: Loose, fixes: Repairs, exact: boolean) {
  withoutColons(env)
  const taken = new Set<string>()
  for (const k of LISTS) { if (exact) taken.clear(); for (const x of env[k]!) {
    const base = x.id ?? (String(x.name ?? x.label ?? ONE[k]).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item')
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    if (x.id && id !== x.id) fixes.changed.push(`${ONE[k]} "${x.name ?? x.id}": its id "${x.id}" was already used, so it is now "${id}"`)
    x.id = id
    if (k !== 'links' && k !== 'software') x.name ??= (x.label as string) ?? id
    if (k === 'sites') x.role ??= 'production'
    taken.add(id)
  } }
}

/** Points references at ids when the answer used names, and removes those that lead nowhere. */
function connect(env: Loose, fixes: Repairs, saved: boolean) {
  const find = (list: string, v: unknown): string | undefined => { const t = String(v); return env[list]!.find((x) => x.id === t)?.id ?? env[list]!.find((x) => squash(String(x.name ?? '')) === squash(t) || squash(x.id!) === squash(t))?.id }
  const point = (x: Item, key: string, list: string) => {
    if (x[key] === undefined) return
    const id = find(list, x[key])
    if (!id) { fixes.dropped.push({ path: key, text: `${x.name ?? x.id}: "${String(x[key])}" is not in the answer` }); delete x[key] } else x[key] = id
  }
  const need = (list: string, key: string, to: string, why: (x: Item) => string) => { env[list] = env[list]!.filter((x) => { point(x, key, to); if (x[key] !== undefined) return true; fixes.dropped.push({ path: list, text: why(x) }); return false }) }
  for (const x of env.devices!) if (x.siteId === undefined || !find('sites', x.siteId)) { const s = env.sites!.find((y) => y.role === 'production') ?? env.sites![0]!; if (env.sites!.length > 1 || x.siteId !== undefined) (x.assumed ??= [] as never, (x.assumed as unknown[]).push({ field: 'site', value: String(s.name), why: 'the answer does not say where it is' })); x.siteId = s.id } else x.siteId = find('sites', x.siteId)
  need('racks', 'siteId', 'sites', (x) => `Rack ${x.name}: no site given`)
  for (const x of env.devices!) { point(x, 'rackId', 'racks'); if (x.rackId && env.racks!.find((r) => r.id === x.rackId)?.siteId !== x.siteId) delete x.rackId }
  need('partitions', 'deviceId', 'devices', (x) => `Partition ${x.name}: the machine it runs on is not in the answer`)
  for (const p of env.partitions!) if (Array.isArray(p.storage)) p.storage = (p.storage as Item[]).filter((s) => { point(s, 'deviceId', 'devices'); return s.deviceId !== undefined })
  for (const w of env.workloads!) w.members = (Array.isArray(w.members) ? w.members as Item[] : []).filter((m) => { point(m, 'partitionId', 'partitions'); return m.partitionId !== undefined })
  env.workloads = env.workloads!.filter((w) => { if ((w.members as unknown[]).length) return true; fixes.dropped.push({ path: 'workloads', text: `Application ${w.name}: the answer does not say which partition runs it` }); return false })
  need('links', 'a', 'devices', (x) => `Connection ${x.id}: one end is missing`); need('links', 'b', 'devices', (x) => `Connection ${x.id}: one end is missing`)
  for (const p of env.protections!) {
    const s = (p.scope ??= {}) as Record<string, unknown[] | undefined>
    const given = [...(s.partitionIds ?? []), ...(s.deviceIds ?? [])].map(String), lost = new Set(given)
    // Naming an application means the systems that run it.
    const app = (v: unknown) => { const id = find('workloads', v), w = id && env.workloads!.find((x) => x.id === id); return w ? (w.members as Item[]).map((m) => String(m.partitionId)) : [] }
    const met = { partitions: [] as string[], devices: [] as string[] }
    for (const v of given) for (const list of ['partitions', 'devices'] as const) { const id = find(list, v), all = id ? [id] : list === 'partitions' && !find('devices', v) ? app(v) : []; if (all.length) { lost.delete(v); met[list].push(...all) } }
    s.partitionIds = [...new Set(met.partitions)]; s.deviceIds = [...new Set(met.devices)]
    if (lost.size) fixes.dropped.push({ path: 'protections', text: `${p.name ?? p.id}: ${[...lost].join(', ')} ${lost.size === 1 ? 'is' : 'are'} not in the answer${lost.size === given.length ? ', so nobody can say what this protects, and it was left out' : ''}` })
    if (given.length && lost.size === given.length) p.scope = undefined // two empty lists would mean everything
    point(p, 'fromDeviceId', 'devices'); point(p, 'toDeviceId', 'devices'); point(p, 'toSiteId', 'sites')
  }
  env.protections = env.protections!.filter((p) => p.scope !== undefined)
  if (!saved) for (const p of env.protections!) if (p.kind === 'backup-tape' && env.sites!.find((s) => s.id === p.toSiteId)?.kind === 'cloud') { delete p.toSiteId; fixes.changed.push(`${p.name ?? p.id}: tapes cannot be sent to a cloud, so the cloud was removed as the place they go`) }
  for (const s of env.software!) {
    const on = (s.on ??= { kind: 'environment' }) as Item, list = { site: 'sites', device: 'devices', partition: 'partitions' }[String(on.kind)]
    if (list) { point(on, 'id', list); if (on.id === undefined) s.on = { kind: 'environment' } } else if (!saved) delete on.id // the tool's own support contracts name the software they cover
  }
}

/** "IBM z16 Model A02" is the A02, not the first z16 in the library: the reading that uses up most of the label wins. */
function model(m: Matcher, label: string, want: (p: Product) => boolean) {
  const bare = label.replace(/[\s,(]+(?:machine )?(?:model|type)\s+/gi, ' '), read = [label, bare, bare.replace(/^\S+\s+/, '')].map((text) => { const hit = m.best(text, want); return { hit, left: hit ? text.length - hit.end : Infinity } })
  return read.reduce((best, x) => (x.left < best.left ? x : best)).hit
}

/** "Oracle", "Oracle 19c" or "Oracle RAC" in a list of software is the database. Oracle's other products are called by their own names. */
const ORACLE = /^oracle(?:\s+(?:db|rac|real application clusters?|ee|se2?|enterprise|standard|edition|\d{1,2}(?:\.\d+)*(?:c|g|ai|i)?(?:r2)?))*(?:\s*\([^)]*\))?$/i

/** "BRMS to TS4300" is made by BRMS. The machine a copy lands on is never what makes it, unless it is a backup appliance that does both. */
function copier(m: Matcher, name: string, origin: string): Product | undefined {
  const lead = name.split(/\s(?:to|into|onto|on|at|in)\s|\s*(?:->|\u2192)\s*/i)[0]!, makes = (y: Product) => y.category === 'backup' || y.category === 'ha-dr'
  const own = (y: Product) => !isMachine(y) && !y.physical && y.category !== 'cloud-provider'
  const named = m.best(name, makes)?.product ?? m.best(name, own)?.product ?? m.best(lead, (y) => /^(?:backup-appliance|virtual-tape)$/.test(y.category))?.product ?? m.best(name, (y) => /rubrik|cohesity/.test(y.id))?.product
  if (named) return named
  const said = [...new Set(m.scan(origin).flatMap((h) => (h.product && makes(h.product) && stanceOf(origin, h.start, h.end) === 'is' ? [h.product] : [])))]
  return said.length === 1 ? said[0] : undefined
}

/** Matches the client's words to the library, which the assistant could not see. */
function recognise(env: Loose, catalog: Catalog) {
  const m = matcherFor(catalog)
  for (const s of env.sites!) {
    if (s.providerId && !catalog.product(String(s.providerId))) delete s.providerId
    if (s.kind === 'cloud' && !s.providerId) { const h = m.best([s.name, s.region].filter(Boolean).join(' '), (y) => y.category === 'cloud-provider' || y.id === 'ibm-power-virtual-server'); if (h?.product) s.providerId = h.product.id }
  }
  for (const x of env.devices!) {
    if (x.productId && !catalog.product(String(x.productId))) { x.label ??= x.productId; delete x.productId }
    if (x.productId) continue
    const h = [x.label, x.name].filter(Boolean).map((w) => model(m, String(w), (y) => isMachine(y) || !!y.physical || y.category === 'cloud-compute')).find((y) => y?.product)
    if (h?.product) { x.productId = h.product.id; delete x.label; delete x.category } else { x.label ??= x.name; x.category ??= m.guessCategory(String(x.label)) }
  }
  for (const p of env.partitions!) {
    if (p.osId && !catalog.product(String(p.osId))) { p.osVersion = `${p.osId} ${p.osVersion ?? ''}`.trim(); delete p.osId }
    const said = String(p.osVersion ?? ''), h = said && !p.osId ? m.best(said, (y) => y.category === 'os' || /virtual i\/o server/i.test(y.name)) : undefined
    if (h?.product) { p.osId = h.product.id; const v = osLevel(said) ?? /\b(\d{1,4}(?: ?SP\d+)?(?: ?R2)?)\b/.exec(said.slice(h.end))?.[1] ?? /\s(\d{1,4}(?: ?SP\d+)?(?: ?R2)?)\b/.exec(said)?.[1]; if (v) p.osVersion = v; else delete p.osVersion }
    p.kind ??= p.osId === 'ibm-vios' ? 'vios' : ['ibm-i', 'ibm-aix', 'ibm-zos'].includes(String(p.osId)) ? 'lpar' : 'vm'
  }
  for (const k of ['workloads', 'protections', 'software']) for (const x of env[k]!) {
    if (x.productId && !catalog.product(String(x.productId))) { if (k === 'software') x.label ??= x.productId; delete x.productId }
    const said = String(x.label ?? x.name ?? ''), hit = x.productId ? undefined : k === 'protections' ? copier(m, said, String(x.origin ?? '')) : m.best(k === 'software' && ORACLE.test(said) ? 'Oracle Database' : said)?.product
    if (hit) { x.productId = hit.id; if (k === 'software') delete x.label }
    const on = x.on as Item | undefined, runs = env.partitions!.filter((p) => on?.kind === 'partition' ? p.id === on.id : on?.kind === 'device' ? p.deviceId === on.id : true)
    if (x.productId === 'ibm-db2' && runs.length && runs.every((p) => p.osId === 'ibm-zos')) x.productId = 'ibm-db2-zos' // on a mainframe "DB2" is another product
  }
}

function problems(issues: readonly { path: PropertyKey[]; message: string; code?: string }[], env: Loose): string {
  const said = issues.slice(0, 3).map((i) => {
    const [list, n, ...rest] = i.path, x = typeof n === 'number' ? env[String(list)]?.[n] : undefined, where = x ? `${ONE[String(list)] ?? String(list)} "${x.name ?? x.id ?? Number(n) + 1}"` : String(list ?? 'the answer'), field = rest.map(String).join(' ') || 'it'
    return /received undefined/i.test(i.message) ? `${where} has no ${field}` : i.code === 'invalid_value' ? `${where}: ${field} must be one of ${/one of (.*)/.exec(i.message)?.[1]?.replace(/"/g, '').replace(/\|/g, ', ') ?? 'the listed values'}` : `${where}: ${field} is not usable (${i.message.toLowerCase()})`
  })
  return `The answer is nearly right, but ${listing(said)}${issues.length > 3 ? `, and ${issues.length - 3} more problems like these` : ''}.`
}
function lineFinder(text: string) {
  const at = new Map<string, number>()
  text.split('\n').forEach((l, i) => { const id = /"id"\s*:\s*"([^"]+)"/.exec(l)?.[1]; if (id && !at.has(id)) at.set(id, i + 1) })
  return (id: string) => at.get(id) ?? 1
}
