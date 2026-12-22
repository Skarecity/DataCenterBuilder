import { Catalog } from './load'
import { CatalogFile } from './schema'

// Parsed, not just imported: optional lists get their defaults, so the screens see exactly what the tests see.
const modules = import.meta.glob<unknown>('../../catalog/*.json', { eager: true, import: 'default' })
export const catalog = new Catalog(Object.entries(modules).flatMap(([file, raw]) => {
  const r = CatalogFile.safeParse(raw)
  if (r.success) return [r.data]
  console.error(`${file} does not match the catalog schema and was left out`, r.error.issues.slice(0, 3))
  return []
}))
