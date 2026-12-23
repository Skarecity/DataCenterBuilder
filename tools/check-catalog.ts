/**
 * Validates catalog files. `npm run catalog:check` checks all; pass file names to check some.
 * Errors block. Warnings are references to things other scopes own and may still be on their way.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { CatalogFile } from '../src/catalog/schema'
import { CAPABILITIES, LIMIT_IDS, SCOPES } from '../src/catalog/registry'

const dir = resolve(import.meta.dirname, '../catalog')
const all = readdirSync(dir).filter((f) => f.endsWith('.json'))
const wanted = process.argv.slice(2).map((f) => basename(f))
const files = wanted.length ? wanted : all

const everyProduct = new Set(SCOPES.flatMap((s) => s.products))
const everyConcept = new Set(SCOPES.flatMap((s) => s.concepts))
for (const f of all) {
  try {
    const j = JSON.parse(readFileSync(resolve(dir, f), 'utf8'))
    for (const p of j.products ?? []) everyProduct.add(p.id)
    for (const c of j.concepts ?? []) everyConcept.add(c.id)
  } catch { /* reported below */ }
}

let errors = 0
const seen = new Map<string, string>()

for (const f of files) {
  const err = (m: string) => { errors++; console.log(`ERROR ${f}: ${m}`) }
  const warn = (m: string) => console.log(`warn  ${f}: ${m}`)
  let raw: unknown
  try { raw = JSON.parse(readFileSync(resolve(dir, f), 'utf8')) } catch (e) { err(`not readable JSON: ${(e as Error).message}`); continue }
  const parsed = CatalogFile.safeParse(raw)
  if (!parsed.success) {
    for (const i of parsed.error.issues.slice(0, 40)) err(`${i.path.join('.')}: ${i.message}`)
    if (parsed.error.issues.length > 40) err(`...and ${parsed.error.issues.length - 40} more`)
    continue
  }
  const c = parsed.data
  const sourceIds = new Set(c.sources.map((s) => s.id))
  if (sourceIds.size !== c.sources.length) err('duplicate source ids')

  // every src must resolve; every fact must have one unless it is an estimate
  const walk = (node: unknown, path: string) => {
    if (Array.isArray(node)) return node.forEach((n, i) => walk(n, `${path}[${i}]`))
    if (!node || typeof node !== 'object') return
    const o = node as Record<string, unknown>
    if (Array.isArray(o.src)) {
      for (const s of o.src) if (!sourceIds.has(s as string)) err(`${path}: unknown source "${s}"`)
      if (o.src.length === 0 && o.confidence !== 'estimated' && 'confidence' in o) err(`${path}: no source but marked ${o.confidence}`)
      if (o.confidence === 'estimated' && 'label' in o && !o.note) err(`${path}: estimated without a note saying how`)
    }
    for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`)
  }
  c.products.forEach((p) => walk(p, p.id))
  c.concepts.forEach((p) => walk(p, p.id))
  c.limits.forEach((p) => walk(p, p.id))
  c.formats.forEach((p) => walk(p, p.id))

  for (const x of [...c.products, ...c.concepts]) {
    if (seen.has(x.id)) err(`${x.id} already defined in ${seen.get(x.id)}`)
    seen.set(x.id, f)
  }
  for (const p of c.products) {
    for (const cap of [...p.capabilities, ...p.addOns.flatMap((a) => a.unlocks)]) if (!(cap in CAPABILITIES)) err(`${p.id}: unknown capability "${cap}"`)
    for (const r of [p.predecessor, p.successor, ...p.compat.map((x) => x.with), ...p.addOns.map((a) => a.productId)]) if (r && !everyProduct.has(r)) warn(`${p.id}: refers to unknown product "${r}"`)
    const ids = p.components.map((x) => x.id)
    if (new Set(ids).size !== ids.length) err(`${p.id}: duplicate component ids`)
    if (!p.limits.length) err(`${p.id}: no limits listed. Everything has limits.`)
    if (!p.strengths.length) err(`${p.id}: no strengths listed`)
  }
  for (const k of c.concepts) for (const p of k.products) if (!everyProduct.has(p)) warn(`${k.id}: refers to unknown product "${p}"`)
  for (const l of c.limits) if (!(l.id in LIMIT_IDS)) warn(`limit "${l.id}" is not one the engine reads`)

  const scope = SCOPES.find((s) => s.id === c.scope)
  if (!scope) err(`scope "${c.scope}" is not in the registry`)
  else {
    const has = { products: new Set(c.products.map((p) => p.id)), concepts: new Set(c.concepts.map((p) => p.id)), limits: new Set(c.limits.map((p) => p.id)), formats: new Set(c.formats.map((p) => p.id)) }
    for (const id of scope.products) if (!has.products.has(id)) warn(`missing product ${id}`)
    for (const id of scope.concepts) if (!has.concepts.has(id)) warn(`missing concept ${id}`)
    for (const id of scope.limits ?? []) if (!has.limits.has(id)) warn(`missing limit ${id}`)
    for (const id of scope.formats ?? []) if (!has.formats.has(id)) warn(`missing format ${id}`)
  }
  const facts = JSON.stringify(c).match(/"confidence":"(\w+)"/g) ?? []
  const n = (k: string) => facts.filter((x) => x.includes(k)).length
  console.log(`ok?   ${f}: ${c.products.length} products, ${c.concepts.length} concepts, ${c.limits.length} limits, ${c.formats.length} formats, ${c.sources.length} sources; ${n('verified')} verified / ${n('reported')} reported / ${n('estimated')} estimated`)
}
console.log(errors ? `\n${errors} error(s)` : '\nNo errors.')
process.exit(errors ? 1 : 0)
