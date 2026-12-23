import type { Link } from '@/model/environment'

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'strength'
export type Area = 'recovery' | 'cyber' | 'availability' | 'support' | 'capacity' | 'network' | 'operations' | 'facility'
export type EvidenceKind = 'site' | 'rack' | 'device' | 'partition' | 'workload' | 'link' | 'protection'
export interface Evidence { kind: EvidenceKind; id: string; note: string }

export interface Finding {
  id: string
  ruleId: string
  title: string
  severity: Severity
  area: Area
  evidence: Evidence[]
  /** What it means for the business, in the client's own terms. */
  consequence: string
  /** certain: they told us, or it is arithmetic. likely: nothing they told us says otherwise. ask: they have not said. */
  confidence: 'certain' | 'likely' | 'ask'
  question?: string
  /** Option ids that settle it completely when applied on their own. */
  closes: string[]
  /** Concept id in the catalog. */
  explain?: string
  src: { owner: string; ids: string[] }[]
}

/** What a rule writes. The engine adds the rule id, the source list and the options that settle it. */
export interface Draft extends Omit<Finding, 'ruleId' | 'closes' | 'src'> {
  src?: Finding['src']
  /** Cables that the claim stands or falls with, and that nobody described. The engine then says so and asks. */
  guessed?: Link[]
  /** Workload ids it touches, which decide its place in the list. */
  impact: string[]
}
export interface Raised extends Finding { breadth: number; guess: boolean; /** The rule that said it. Each rule id comes from one rule only. */ by: string }
