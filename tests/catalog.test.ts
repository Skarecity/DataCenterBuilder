import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CAPABILITIES, LIMIT_IDS, SCOPES } from '@/catalog/registry'
import { CatalogFile } from '@/catalog/schema'

const dir = resolve(import.meta.dirname, '../catalog')
const files = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ f, raw: JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as unknown }))

describe('catalog', () => {
  it.each(files.map((x) => [x.f, x.raw]))('%s matches the schema', (_f, raw) => {
    const r = CatalogFile.safeParse(raw)
    expect(r.success ? [] : r.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`)).toEqual([])
  })
  const parsed = files.map((x) => CatalogFile.parse(x.raw))
  const products = parsed.flatMap((c) => c.products), concepts = parsed.flatMap((c) => c.concepts)

  it('covers every scope', () => expect(SCOPES.map((s) => s.id).filter((id) => !parsed.some((c) => c.scope === id))).toEqual([]))
  it('has every product and concept the registry promises, or says in writing why not', () => {
    const open = parsed.flatMap((c) => c.openQuestions).join(' ').toLowerCase()
    const have = new Set([...products, ...concepts].map((x) => x.id))
    const missing = SCOPES.flatMap((s) => [...s.products, ...s.concepts]).filter((id) => !have.has(id))
    expect(missing.filter((id) => !open.includes(id) && !open.includes(id.replace(/^ibm-(power-)?/, '').replace(/-/g, ' ')))).toEqual([])
  })
  it('defines each id once', () => {
    const ids = [...products, ...concepts].map((x) => x.id)
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([])
  })
  it('gives the engine every limit it reads', () => {
    const have = new Set(parsed.flatMap((c) => c.limits.map((l) => l.id)))
    expect(Object.keys(LIMIT_IDS).filter((id) => !have.has(id))).toEqual([])
  })
  it('cites only sources that exist, and never leaves a non-estimate unsourced', () => {
    const bad: string[] = []
    for (const c of parsed) {
      const known = new Set(c.sources.map((s) => s.id))
      const walk = (n: unknown, path: string): void => {
        if (Array.isArray(n)) return n.forEach((x, i) => walk(x, `${path}[${i}]`))
        if (!n || typeof n !== 'object') return
        const o = n as Record<string, unknown>
        if (Array.isArray(o.src)) {
          for (const s of o.src) if (!known.has(s as string)) bad.push(`${path}: ${s}`)
          if (!o.src.length && 'confidence' in o && o.confidence !== 'estimated') bad.push(`${path}: unsourced`)
        }
        for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`)
      }
      walk({ p: c.products, c: c.concepts, l: c.limits, f: c.formats }, c.scope)
    }
    expect(bad).toEqual([])
  })
  it('refers only to things that exist', () => {
    const have = new Set([...products, ...concepts].map((x) => x.id)), bad: string[] = []
    for (const p of products) for (const r of [p.predecessor, p.successor, ...p.compat.map((x) => x.with), ...p.addOns.map((a) => a.productId)]) if (r && !have.has(r)) bad.push(`${p.id} -> ${r}`)
    for (const c of concepts) for (const r of c.products) if (!have.has(r)) bad.push(`${c.id} -> ${r}`)
    expect(bad).toEqual([])
  })
  it('states limits as openly as strengths, and uses known capabilities', () => {
    expect(products.filter((p) => !p.limits.length || !p.strengths.length).map((p) => p.id)).toEqual([])
    expect(products.flatMap((p) => [...p.capabilities, ...p.addOns.flatMap((a) => a.unlocks)]).filter((c) => !(c in CAPABILITIES))).toEqual([])
  })
  it('puts no price on any product', () => { // outage costs and fines in the concepts are evidence, not prices
    expect(products.filter((p) => /[$€£]\s?\d/.test(JSON.stringify(p))).map((p) => p.id)).toEqual([])
  })
  it('aliases are specific enough not to match ordinary words', () => {
    expect(products.flatMap((p) => p.aliases.filter((a) => a.trim().length < 2 || /^(power|storage|server|cloud|flash|switch|tape|backup|linux|disk|san|rack|system|the)$/i.test(a.trim())).map((a) => `${p.id}: ${a}`))).toEqual([])
  })
})
