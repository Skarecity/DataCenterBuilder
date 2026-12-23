import type { Component } from '@/catalog/schema'

export type FlowKind = 'read-hit' | 'read-miss' | 'write' | 'replicated-write' | 'async-replication' | 'snapshot' | 'backup' | 'restore' | 'user-transaction'
export interface Range { min: number; max: number }
/** Where a number came from: a sourced catalog limit, the speed of light or a line rate, or a textbook range. */
export type Basis = 'catalog' | 'physics' | 'typical'

export interface Hop {
  deviceId: string
  toDeviceId?: string // set when data moves to another device
  linkId?: string // the cable it moves over; absent when no link is recorded or the hop sums up several
  partitionId?: string
  component?: Component['kind']
  title: string // under six words
  what: string // what physically happens, in the client's own names
  why: string // why the step exists or what it protects against
  us?: Range // absent when the time is unknown or already counted in another hop
  basis: Basis
  waiting: boolean // the application is held up until this hop is done
  branch?: 'near' | 'far' // two copies written at the same time: only the slower branch adds to the total
  stated?: true // the time was recorded in the environment, not derived
  rateMBs?: number // for copies: what this stage can carry
  bottleneck?: true // for copies: the stage that sets the pace
}

export interface Flow {
  kind: FlowKind
  title: string
  summary: string
  hops: Hop[]
  totalUs: Range // hops with `waiting` only, and of two branches only the slower
  caveats: string[]
  protectionId?: string // the protection a copy or replication flow belongs to
  durationMin?: Range | null // copies only: null when it cannot be worked out
  atLeastMin?: Range // copies only: what the stages with a known speed need, when others have none recorded
  bottleneck?: string // copies only
}
