import type { CapabilityId } from '@/catalog/registry'
import type { Environment } from '@/model/environment'
import type { Area } from '../findings/types'
import type { Build } from './build'

export interface Prerequisite { text: string; met: boolean | 'unknown' }

export interface Option {
  id: string
  title: string
  pitch: string
  area: Area
  /** Finding ids that are gone once this is in place on its own. Worked out by applying it, never just claimed. */
  closes: string[]
  gains: string[]
  tradeoffs: string[]
  prerequisites: Prerequisite[]
  effort: 'days' | 'weeks' | 'months'
  disruption: string
  /** Option ids or plain text. */
  alternatives: string[]
  adds: CapabilityId[]
  products: string[] // catalog ids
  vendorNeutral: boolean
  apply(env: Environment): Environment
}

/** Another option by id, with words to use when that option is not on offer for this client. */
export type Alternative = string | { id: string; otherwise?: string }

/** What an area file writes. The engine works out `closes` and wraps `build` so that it is pure and runs once. */
export interface Proposal extends Omit<Option, 'closes' | 'apply' | 'alternatives' | 'adds'> {
  alternatives: Alternative[]
  adds?: CapabilityId[]
  /** Buys time and leaves the cause where it is. Never listed before something that removes it. */
  stopgap?: boolean
  build(b: Build): void
}
