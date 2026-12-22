import { bank } from './bank'
import { distributor } from './distributor'
import { freight } from './freight'
import { hospital } from './hospital'
import { manufacturer } from './manufacturer'

export interface Sample { id: string; title: string; blurb: string; text: string }

/** Invented clients, as the text a seller would paste. They go through the importer like anyone else's. */
export const SAMPLES: Sample[] = [distributor, hospital, manufacturer, bank, freight]
