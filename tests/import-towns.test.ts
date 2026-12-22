import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { read as readWith } from './import-catalog'

/** Real towns as places: what makes a town a site, what does not, and how far apart two of them are. */
const real = loadCatalog()
const read = (t: string) => readWith(t, real)
const names = (t: string) => read(t).env.sites.map((s) => s.name).sort()
const at = (t: string) => {
  const { env } = read(t), out: Record<string, string[]> = {}
  for (const x of env.devices) { const s = env.sites.find((y) => y.id === x.siteId)!.name; if (x.productId) (out[s] ??= []).push(x.productId.replace(/^(?:ibm|dell|hpe|pure|cisco|lenovo)-(?:power-|poweredge-|proliant-)?/, '')) }
  for (const k of Object.keys(out)) out[k]!.sort()
  return out
}

describe('a real town next to equipment is a site', () => {
  it.each<[string, Record<string, string[]>]>([
    ['four R740s on vSphere 7, one FS5200, all in Boise', { Boise: ['flashsystem-5200', 'r740', 'r740', 'r740', 'r740'] }],
    ['S1022 in Hartford, CT and an S914 in Meriden, CT', { Hartford: ['s1022'], Meriden: ['s914'] }],
    ['1x S1022 DFW, 1x S914 OKC', { DFW: ['s1022'], OKC: ['s914'] }],
    ['S1022 Hartford, S914 Meriden for DR', { Hartford: ['s1022'], Meriden: ['s914'] }],
    ['Kalamazoo has an S1022. Muskegon has an S914.', { Kalamazoo: ['s1022'], Muskegon: ['s914'] }],
    ['two FS7300, one each in Leeds and Bradford', { Leeds: ['flashsystem-7300'], Bradford: ['flashsystem-7300'] }],
    ['FS7300 in each DC (Leeds and Bradford)', { Leeds: ['flashsystem-7300'], Bradford: ['flashsystem-7300'] }],
    ['An FS7300 in each of Leeds and Bradford', { Leeds: ['flashsystem-7300'], Bradford: ['flashsystem-7300'] }],
    ['An S1022 in Austin and an S914 in Reading.', { Austin: ['s1022'], Reading: ['s914'] }],
    ['rockford IL, one building. s1022 with ibm i 7.5', { Rockford: ['s1022'] }],
    ['2 S1022s, one in Fond du Lac and one in Eau Claire', { 'Fond du Lac': ['s1022'], 'Eau Claire': ['s1022'] }],
  ])('%s', (t, want) => { expect(at(t), t).toEqual(want) })
  it('keeps the words people use for a site without a town', () => {
    expect(names('Two E1080s at main campus and an S1022 at the DR colo.')).toEqual(['DR colo', 'Main campus'])
    expect(names('S1022 at North Campus, S914 at South Campus')).toEqual(['North Campus', 'South Campus'])
  })
})

describe('a town that is not a site', () => {
  it.each([
    'Preston from the bank called about the S1022.',
    'Met Dallas Smith today. They run an S1022 with IBM i 7.5.',
    'Houston Methodist runs an S1022 with AIX 7.3.',
    'Denver Mattress Supply has an S924 with IBM i 7.4.',
    'The S1022 is looked after by Jordan, who is based in Phoenix.',
    'Marion says the S1022 is slow.',
    'Our rep lives in Tulsa. One S1022 with IBM i 7.5.',
    'S1022 with IBM i 7.5.\n\nThanks,\nRobin Vale\n400 Main Street, Columbus, OH 43215',
    'Flying out of Memphis on Thursday. The client has an S1022.',
    'The conference in Orlando is next month. S1022 with IBM i 7.5.',
    'We met at a trade show in Las Vegas. One S1022.',
    'One S1022. They have users in Tulsa, Omaha and Reno.',
  ])('%s', (t) => { expect(names(t), t).toEqual(['Main site']) })
})

describe('how far apart two real towns are', () => {
  const far = (t: string) => { const r = read(t); return { km: r.env.sites.find((s) => s.role !== 'production')?.distanceKm, said: r.assumed.map((a) => a.text).join(' | '), asked: r.questions.join(' | ') } }
  it('takes the straight line, says so, and says the fiber is longer', () => {
    const r = far('Production in Dallas on an S1022. DR in Oklahoma City on an S914.')
    expect(r.km).toBeGreaterThan(290); expect(r.km).toBeLessThan(330)
    expect(r.said).toMatch(/straight line between Dallas and Oklahoma City/); expect(r.said).toMatch(/fiber/)
  })
  it('knows airport codes and states', () => {
    expect(far('PROD S1022 in OKC, DR S914 in DFW').km).toBeGreaterThan(290)
    const ga = far('Production in Columbus, GA on an S1022. DR in Atlanta on an S914.').km!
    expect(ga).toBeGreaterThan(120); expect(ga).toBeLessThan(190)
  })
  it('never overwrites a stated distance', () => { expect(far('Production in Dallas on an S1022. DR in Oklahoma City, 340 km away, on an S914.').km).toBe(340) })
  it('asks when two towns share a name and it matters which one is meant', () => {
    const r = far('Production in Boston on an S1022. DR in Portland on an S914.')
    expect(r.km).toBeUndefined(); expect(r.asked).toMatch(/Which Portland/)
  })
  it('says nothing about places it does not know', () => { expect(far('Production at Harbour DC on an S1022. DR at Quay Street on an S914.').km).toBeUndefined() })
})
