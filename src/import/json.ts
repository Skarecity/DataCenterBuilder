import type { Catalog } from '@/catalog/load'
import { checkReferences, Environment } from '@/model/environment'
import { matcherFor } from './matcher'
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
  const env = repair(src, shape(), '', fixes) as Loose & { schema: number; name: string }
  env.schema = 1; env.name ||= 'New client' as never
  for (const k of LISTS) env[k] ??= []
  if (!env.sites!.length) { env.sites!.push({ id: 'main-site', name: 'Main site', role: 'production', assumed: [{ field: 'name', value: 'Main site', why: 'the answer lists no sites' }] }); fixes.changed.push('sites: added one, because none was listed') }
  for (const [k, list] of Object.entries(env)) if (Array.isArray(list)) for (const [i, x] of list.entries()) if (!x || typeof x !== 'object') throw new Error(`In ${k}, entry ${i + 1} is not an object.`)
  identify(env, fixes)
  connect(env, fixes)
  if (catalog) recognise(env, catalog)
  const done = Environment.safeParse(env)
  if (!done.success) throw new Error(problems(done.error.issues, env))
  const broken = checkReferences(done.data)
  if (broken.length) throw new Error(`Parts of the answer do not fit together: ${broken.slice(0, 3).join('; ')}.`)

  const e = done.data, lineOf = lineFinder(text), understood: ImportResult['understood'] = []
  for (const k of LISTS) for (const x of e[k]) {
    const name = 'name' in x ? x.name : 'label' in x && x.label ? x.label : x.id, model = 'productId' in x && x.productId && catalog?.product(x.productId) ? catalog.nameOf(x.productId) : 'label' in x ? x.label : undefined
    if (k !== 'links') understood.push({ line: lineOf(x.id), text: ('origin' in x && x.origin) || name, as: `${ONE[k]!.replace(/^./, (c) => c.toUpperCase())}: ${name}${model && model !== name ? `, ${model}` : ''}`, objectIds: [x.id] })
  }
  if (e.links.length) understood.push({ line: lineOf(e.links[0]!.id), text: 'links', as: plural(e.links.length, 'connection'), objectIds: e.links.map((l) => l.id) })
  const assumed: ImportResult['assumed'] = LISTS.flatMap((k) => e[k].flatMap((x) => x.assumed.map((a) => ({ objectId: x.id, text: `${'name' in x ? x.name : x.id}: ${a.value}, because ${a.why.replace(/\.$/, '')}.` }))))
  for (const t of fixes.changed) assumed.push({ objectId: '', text: `Corrected in the answer. ${t}.` })
  const texts = (v: unknown) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : typeof x === 'object' && x && 'text' in x ? String(x.text) : '')).filter(Boolean) : [])
  const unread = [...fixes.dropped.map((d) => d.text), ...texts(outer.unread)].map((t, i) => ({ line: i + 1, text: t }))
  return { env: e, format: [{ id: 'environment-json', title: 'Saved environment', lines: [1, text.split('\n').length] }], understood, assumed, unread, questions: [...new Set(texts(outer.questions))].slice(0, 10) }
}

/** Gives every object an id nobody else has. */
function identify(env: Loose, fixes: Repairs) {
  const taken = new Set<string>()
  for (const k of LISTS) for (const x of env[k]!) {
    const base = x.id ?? (String(x.name ?? x.label ?? ONE[k]).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item')
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    if (x.id && id !== x.id) fixes.changed.push(`${ONE[k]} "${x.name ?? x.id}": its id "${x.id}" was already used, so it is now "${id}"`)
    x.id = id
    if (k !== 'links' && k !== 'software') x.name ??= (x.label as string) ?? id
    if (k === 'sites') x.role ??= 'production'
    taken.add(id)
  }
}

/** Points references at ids when the answer used names, and removes those that lead nowhere. */
function connect(env: Loose, fixes: Repairs) {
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
    for (const [k, list] of [['partitionIds', 'partitions'], ['deviceIds', 'devices']] as const) s[k] = (s[k] ?? []).map((v) => find(list, v)).filter((v) => v !== undefined)
    point(p, 'fromDeviceId', 'devices'); point(p, 'toDeviceId', 'devices'); point(p, 'toSiteId', 'sites')
  }
  for (const s of env.software!) {
    const on = (s.on ??= { kind: 'environment' }) as Item, list = { site: 'sites', device: 'devices', partition: 'partitions' }[String(on.kind)]
    if (list) { point(on, 'id', list); if (on.id === undefined) s.on = { kind: 'environment' } } else delete on.id
  }
}

/** Matches the client's words to the library, which the assistant could not see. */
function recognise(env: Loose, catalog: Catalog) {
  const m = matcherFor(catalog)
  for (const x of env.devices!) {
    if (x.productId && !catalog.product(String(x.productId))) { x.label ??= x.productId; delete x.productId }
    if (x.productId) continue
    const words = [x.label, x.name].filter(Boolean).map(String), h = words.map((w) => m.scan(w).find((y) => y.product && !/^(?:os|application|database|middleware)$/.test(y.product.category))).find(Boolean)
    if (h?.product) { x.productId = h.product.id; delete x.label; delete x.category } else x.label ??= x.name
  }
  for (const p of env.partitions!) {
    if (p.osId && !catalog.product(String(p.osId))) { p.osVersion = `${p.osId} ${p.osVersion ?? ''}`.trim(); delete p.osId }
    const said = String(p.osVersion ?? ''), h = said && !p.osId ? m.best(said, (y) => y.category === 'os' || /virtual i\/o server/i.test(y.name)) : undefined
    if (h?.product) { p.osId = h.product.id; const v = osLevel(said) ?? /\b(\d{2,4}(?: ?R2)?)\b/.exec(said)?.[1]; if (v) p.osVersion = v; else delete p.osVersion }
  }
  for (const k of ['workloads', 'protections', 'software']) for (const x of env[k]!) {
    if (x.productId && !catalog.product(String(x.productId))) { if (k === 'software') x.label ??= x.productId; delete x.productId }
    const h = !x.productId ? m.best(String(x.label ?? x.name ?? '')) : undefined
    if (h?.product) { x.productId = h.product.id; if (k === 'software') delete x.label }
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
