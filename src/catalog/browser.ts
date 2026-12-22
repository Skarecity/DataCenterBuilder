import { Catalog } from './load'
import type { CatalogFile } from './schema'

const modules = import.meta.glob<CatalogFile>('../../catalog/*.json', { eager: true, import: 'default' })
export const catalog = new Catalog(Object.values(modules))
