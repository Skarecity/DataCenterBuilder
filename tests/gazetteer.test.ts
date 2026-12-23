import { describe, expect, it } from 'vitest'
import { airport, apart, town } from '@/import/gazetteer'

describe('real towns', () => {
  it('knows them however they are written, the largest first', () => {
    expect(town('boise')).toMatchObject({ name: 'Boise', region: 'ID', common: false })
    expect(town('Columbus')?.region).toBe('OH')
    expect(town('Columbus', 'GA')?.region).toBe('GA')
    expect(town('Saint Louis')?.name).toMatch(/^S(ain)?t\.? Louis$/)
    expect(town('Mpls')?.name).toBe('Minneapolis')
    expect(town('Winston Salem')?.name).toBe('Winston-Salem')
    expect(town('Frankfurt')?.region).toBe('DE')
    expect(town('Dana')).toBeUndefined()
    expect(town('Columbus', 'ZZ')).toBeUndefined()
  })
  it('warns about names that are also words or people', () => { for (const n of ['Reading', 'Mobile', 'Austin', 'Charlotte', 'Orange']) expect(town(n)?.common, n).toBe(true) })
  it('reads airport codes, but not those that mean something else in a data center', () => {
    expect(airport('OKC')?.name).toBe('Oklahoma City'); expect(airport('DFW')?.name).toBe('Dallas')
    for (const c of ['SAN', 'LAN', 'MAN', 'EDI', 'WAN', 'DSM ', 'okc']) expect(airport(c), c).toBeUndefined()
  })
  it('knows how far apart two are, within a few percent', () => {
    expect(apart(town('Columbus')!, town('Dayton')!)).toBeGreaterThan(90); expect(apart(town('Columbus')!, town('Dayton')!)).toBeLessThan(125)
    expect(apart(airport('OKC')!, airport('DFW')!)).toBeGreaterThan(290); expect(apart(airport('OKC')!, airport('DFW')!)).toBeLessThan(330)
    expect(apart(town('Leeds')!, town('Bradford')!)).toBeLessThan(20)
  })
})
