import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { Catalog } from './load'
import { CatalogFile } from './schema'

/** For tests and command-line tools. */
export function loadCatalog(dir = resolve(import.meta.dirname, '../../catalog')): Catalog {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  return new Catalog(files.map((f) => CatalogFile.parse(JSON.parse(readFileSync(resolve(dir, f), 'utf8')))))
}
