import type { CatalogFile, Concept, FormatSample, Limit, Product, Source } from './schema'
import type { LimitId } from './registry'

/** The whole catalog, indexed. Files are validated by tests and by `npm run catalog:check`, not again at run time. */
export class Catalog {
  readonly products = new Map<string, Product>()
  readonly concepts = new Map<string, Concept>()
  readonly limits = new Map<string, Limit>()
  readonly formats = new Map<string, FormatSample>()
  private readonly sources = new Map<string, Source>() // key: scope/sourceId
  private readonly scopeOf = new Map<string, string>()

  constructor(files: CatalogFile[]) {
    for (const f of files) {
      for (const s of f.sources) this.sources.set(`${f.scope}/${s.id}`, s)
      for (const p of f.products ?? []) { this.products.set(p.id, p); this.scopeOf.set(p.id, f.scope) }
      for (const c of f.concepts ?? []) { this.concepts.set(c.id, c); this.scopeOf.set(c.id, f.scope) }
      for (const l of f.limits ?? []) { this.limits.set(l.id, l); this.scopeOf.set(l.id, f.scope) }
      for (const x of f.formats ?? []) this.formats.set(x.id, x)
    }
  }

  product(id: string | undefined): Product | undefined { return id ? this.products.get(id) : undefined }
  /** Name to show for a product id, falling back to the id so a gap is visible rather than blank. */
  nameOf(id: string | undefined): string { return this.product(id)?.name ?? id ?? 'Unknown' }
  /** A limit the engine needs. Falls back to `fallback` when research has not supplied it. */
  limit(id: LimitId, fallback: number): number { return this.limits.get(id)?.value ?? fallback }
  /** Resolves source ids cited by a product, concept or limit. */
  sourcesFor(ownerId: string, src: string[]): Source[] {
    const scope = this.scopeOf.get(ownerId)
    return src.map((s) => this.sources.get(`${scope}/${s}`)).filter((s): s is Source => !!s)
  }
}
