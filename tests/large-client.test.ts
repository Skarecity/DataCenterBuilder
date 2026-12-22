import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { findings, issues, options, optionsInSteps, type Progress } from '@/engine/advice'
import { byId } from '@/engine/by-id'
import { importText } from '@/import'
import type { Environment } from '@/model/environment'
import { SAMPLES } from '@/samples'

const c = loadCatalog(), today = '2026-12-22'
const sample = (id: string): Environment => importText(SAMPLES.find((s) => s.id === id)!.text, c).env

describe('finding things by id', () => {
  it('gives the same as walking the list, also when the list was edited in place', () => {
    const list = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }]
    expect(byId(list, 'a')?.n).toBe(1)
    expect(byId(list, 'x')).toBeUndefined()
    expect(byId(list, undefined)).toBeUndefined()
    list[1] = { id: 'c', n: 4 }; list.push({ id: 'd', n: 5 })
    expect([byId(list, 'b'), byId(list, 'c')?.n, byId(list, 'd')?.n]).toEqual([undefined, 4, 5])
  })
})

describe('proposals one step at a time', () => {
  it('ends with the same proposals, and counts up to the number of ideas', () => {
    const e = { ...sample('freight'), name: 'Not asked before' }, seen: Progress[] = [], steps = optionsInSteps(e, c, today)
    let s = steps.next(); while (!s.done) { seen.push(s.value); s = steps.next() }
    expect(seen.map((x) => x.done)).toEqual(seen.map((_, i) => i))
    expect(seen.length).toBe(seen[0]!.of)
    const plain = (l: unknown) => JSON.parse(JSON.stringify(l))
    expect(plain(s.value)).toEqual(plain(options({ ...e, name: 'Asked in one go' }, c, today)))
  })
  it('lists the issues without waiting for the proposals', () => {
    const e = sample('bank')
    expect(issues(e, c, today)).toEqual(findings(e, c, today).map(({ closes: _, ...f }) => f))
  })
})
