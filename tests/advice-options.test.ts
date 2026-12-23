import { loadCatalog } from '@/catalog/node'
import { keepsItsWord } from './advice-checks'
import { adviceCatalog } from './advice-catalog'
import { northgate } from './fixtures'
import { bank, brook, harbour, meridian, messy } from './fixtures-advice'

/** Every option for every client, with the small catalog and with the real one. The checks are in advice-checks.ts. */
const clients = { northgate, harbour, meridian, bank, brook, messy }
for (const [where, catalog] of Object.entries({ 'the test catalog': adviceCatalog(), 'the real catalog': loadCatalog() }))
  for (const [who, make] of Object.entries(clients)) keepsItsWord(`${who} with ${where}`, make(), catalog)
