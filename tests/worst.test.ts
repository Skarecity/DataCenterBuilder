import { describe, expect, it } from 'vitest'
import type { DrillResult, WorkloadResult } from '@/engine/drills'
import { grouped } from '@/ui/grouped'
import { worst } from '@/ui/worst'

const load = (workloadId: string, status: WorkloadResult['status'], recovery?: object): WorkloadResult => ({ workloadId, status, lostRedundancy: [], cause: '', stopped: [], ruledOut: [], ...(recovery ? { recovery: { fits: true, complete: true, ...recovery } as WorkloadResult['recovery'] } : {}) })
const of = (...workloads: WorkloadResult[]): DrillResult => ({ workloads, timeline: [], headline: '' })
const both = (r: DrillResult) => [worst(r, 'rto', { a: 'Rating', b: 'EDI' }), worst(r, 'rpo', { a: 'Rating', b: 'EDI' })]
const hour = { rtoMin: { min: 30, max: 60 }, rpoMin: { min: 0, max: 15 } }

describe('one line about a bad day', () => {
  it('names what nothing can bring back', () => {
    expect(both(of(load('a', 'down'), load('b', 'down', hour)))).toEqual(['No way back for Rating', 'All of it for Rating'])
    expect(both(of(load('a', 'down')))).toEqual(['No way back', 'All of it'])
  })
  it('does not let a known time hide an unknown one', () => { expect(both(of(load('a', 'down', { rtoMin: null, rpoMin: null }), load('b', 'down', hour)))).toEqual(['30 min to 60 min, or longer', 'up to 15 min, or more']) })
  it('says nothing is known when nothing is', () => { expect(both(of(load('a', 'down', { rtoMin: null, rpoMin: null })))).toEqual(['Not known', 'Not known']) })
  it('is plain when all is well', () => {
    expect(both(of(load('a', 'degraded'), load('b', 'unaffected')))).toEqual(['No stop', 'None'])
    expect(both(of(load('a', 'interrupted', { rtoMin: { min: 1, max: 5 }, rpoMin: { min: 0, max: 0 } })))).toEqual(['1 min to 5 min', 'None'])
  })
})

describe('assumptions in the brief', () => {
  it('says once what is true of many', () => {
    const x = (on: string, value = 'array 1') => ({ on, field: 'storage', value, why: 'the only array here.' })
    expect(grouped([x('a'), x('b'), x('c'), x('d'), x('e', 'array 2')]).map((t) => `${t.on}: ${t.value}. ${t.why}`)).toEqual(['a, b and 2 more: array 1. The only array here.', 'e: array 2. The only array here.'])
    expect(grouped([x('a'), x('b'), x('c')])[0]!.on).toBe('a, b and c')
    expect(grouped([{ ...x('a'), why: 'vSphere copies disks' }])[0]!.why).toBe('vSphere copies disks.')
  })
})
