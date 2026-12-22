import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { read as readWith } from './import-catalog'

/** How many of each machine there are, and how they are shared out over the sites. */
const real = loadCatalog()
const read = (t: string) => readWith(t, real)
/** "Leeds: s1022 x2" */
const at = (t: string) => {
  const { env } = read(t), out: Record<string, Record<string, number>> = {}
  for (const x of env.devices) { if (!x.productId) continue; const s = env.sites.find((y) => y.id === x.siteId)!.name, m = x.productId.replace(/^(?:ibm|dell|hpe|pure|cisco|lenovo)-(?:power-|poweredge-|proliant-)?/, ''); (out[s] ??= {})[m] = (out[s]![m] ?? 0) + 1 }
  return out
}

describe('counts', () => {
  it.each<[string, Record<string, number>]>([
    ['four R740s', { r740: 4 }], ['a pair of S1022s', { 's1022': 2 }], ['S1022 x2', { 's1022': 2 }], ['R740 x 3 running VMware 8', { r740: 3 }], ['an HA pair of FortiGate 600Fs', { 'fortinet-fortigate-600f': 2 }],
    ['a three-node VMware cluster on Dell R740', { r740: 3 }], ['3 node hyper-v cluster on dell r740', { r740: 3 }], ['a six-node cluster of R740s', { r740: 6 }], ['8-node Hyper-V cluster (Dell R740)', { r740: 8 }],
    ['They have two, no wait, three S1022s.', { s1022: 3 }], ['22 R740s, 14 prod and 8 test', { r740: 22 }], ['22 R740 hosts (14 prod + 8 test)', { r740: 22 }], ['S1022 (qty 2)', { s1022: 2 }], ['half a dozen R740s', { r740: 6 }], ['a dozen R740s', { r740: 12 }],
  ])('%s', (t, want) => { const got = at(t); expect(Object.values(got)[0], t).toEqual(want); expect(Object.keys(got).length, t).toBe(1) })
})

describe('machines shared out over sites', () => {
  it.each<[string, Record<string, Record<string, number>>]>([
    ['Production in Leeds, DR in Bradford. One FS7300 at each site.', { Leeds: { 'flashsystem-7300': 1 }, Bradford: { 'flashsystem-7300': 1 } }],
    ['Production in Leeds, DR in Bradford. An S1022 and an FS7300 each side.', { Leeds: { 's1022': 1, 'flashsystem-7300': 1 }, Bradford: { 's1022': 1, 'flashsystem-7300': 1 } }],
    ['Production in Leeds, DR in Bradford. FS7300 at either end.', { Leeds: { 'flashsystem-7300': 1 }, Bradford: { 'flashsystem-7300': 1 } }],
    ['Production in Leeds, DR in Bradford. Three R740s per site.', { Leeds: { r740: 3 }, Bradford: { r740: 3 } }],
    ['Production in Leeds, DR in Bradford. R740s, 2 per site.', { Leeds: { r740: 2 }, Bradford: { r740: 2 } }],
    ['Production in Leeds, DR in Bradford. We have two S1022s, one at each site.', { Leeds: { s1022: 1 }, Bradford: { s1022: 1 } }],
    ['Leeds is production and Bradford is DR. Each data center has an S1022 and two R740s.', { Leeds: { s1022: 1, r740: 2 }, Bradford: { s1022: 1, r740: 2 } }],
    ['A pair of S1022s in Leeds and one more in Bradford for DR.', { Leeds: { s1022: 2 }, Bradford: { s1022: 1 } }],
    ['Two S1022s at main campus and one more at the DR colo.', { 'Main campus': { s1022: 2 }, 'DR colo': { s1022: 1 } }],
    ['An S1022 in Leeds and another in Bradford for DR.', { Leeds: { s1022: 1 }, Bradford: { s1022: 1 } }],
    ['Three S1022s. Two in Leeds and one in Bradford.', { Leeds: { s1022: 2 }, Bradford: { s1022: 1 } }],
    ['Two S1022s. The live one is in Leeds, the other sits in Bradford as the DR box.', { Leeds: { s1022: 1 }, Bradford: { s1022: 1 } }],
    ['There are two S1022s: one in Leeds, the other in Bradford for DR.', { Leeds: { s1022: 1 }, Bradford: { s1022: 1 } }],
    ['6 R740s, 4 in Leeds, 2 in Bradford', { Leeds: { r740: 4 }, Bradford: { r740: 2 } }],
    ['We run R740s in Leeds (4) and Bradford (2)', { Leeds: { r740: 4 }, Bradford: { r740: 2 } }],
    ['A six-node VxRail cluster in Leeds and a four-node VxRail cluster in Bradford.', { Leeds: { 'dell-vxrail': 6 }, Bradford: { 'dell-vxrail': 4 } }],
  ])('%s', (t, want) => {
    const got = at(t), plain = Object.fromEntries(Object.entries(got).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([m, n]) => [m.replace(/^.*vxrail.*$/, 'dell-vxrail'), n]))]))
    expect(plain, t).toEqual(want)
  })
  it('knows which of the two is the recovery side', () => {
    const { env } = read('Two S1022s. The live one is in Leeds, the other sits in the Bradford office as their DR box.')
    expect(Object.fromEntries(env.sites.map((s) => [s.name, s.role]))).toEqual({ Leeds: 'production', Bradford: 'dr' })
  })
  it('puts nothing at a site nobody named', () => { expect(at('An S1022 at each site.')).toEqual({ 'Main site': { s1022: 1 } }) })
})
describe('partitions counted without names', () => {
  const parts = (t: string) => read(t).env.partitions.map((p) => [p.osId, p.osVersion]).sort()
  it.each<[string, string, string, number]>([
    ['S1022 with 4 LPARs all IBM i 7.4', 'ibm-i', '7.4', 4], ['S1022, 3 partitions on AIX 7.2', 'ibm-aix', '7.2', 3], ['S1022 running three IBM i 7.5 partitions', 'ibm-i', '7.5', 3], ['S1022 with IBM i 7.4, 3 lpars on it: prod, test and a web one', 'ibm-i', '7.4', 3],
    ['S1022 with two AIX 7.3 LPARs', 'ibm-aix', '7.3', 2],
  ])('%s', (t, os, v, n) => { expect(parts(t), t).toEqual(Array.from({ length: n }, () => [os, v])) })
})
