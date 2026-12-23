import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { matcherFor } from '@/import/matcher'
import { read as readWith } from './import-catalog'

/** Which product a name means when the library lists it with and without its maker, in part and in full. */
const real = loadCatalog(), m = matcherFor(real)
const one = (t: string) => m.scan(t).map((h) => h.product?.id ?? h.products.length)

describe('the name that reaches furthest', () => {
  it.each([
    ['IBM z16 A02', 'ibm-z16-a02'], ['z16 A02', 'ibm-z16-a02'], ['IBM z16 Model A02', 'ibm-z16-a02'], ['z16 (Model A02)', 'ibm-z16-a02'], ['one IBM z16 Model A02 in Reno', 'ibm-z16-a02'],
  ])('%s', (t, id) => { expect(one(t)).toContain(id); expect(one(t)).toHaveLength(1) })
  it('reads the z15 T02 the same way with and without "Model"', () => { expect(one('z15 T02')).toHaveLength(1); for (const t of ['IBM z15 T02', 'z15 (Model T02)', 'IBM z15 Model T02']) expect(one(t), t).toEqual(one('z15 T02')) })
  it('holds for every short name in the library, with its maker in front', () => {
    const wrong: string[] = []
    for (const p of real.products.values()) for (const a of p.aliases) {
      const alone = m.scan(a), maker = p.vendor.split(' ')[0]!
      if (!/\d/.test(a) || a.toLowerCase().startsWith(maker.toLowerCase()) || alone.length !== 1 || alone[0]!.product !== p || alone[0]!.end !== a.length || !m.isVendor(maker)) continue
      const both = m.scan(`${maker} ${a}`)
      if (!both.some((h) => h.product === p)) wrong.push(`${maker} ${a}: ${both.map((h) => h.product?.id ?? h.products.length).join(', ')}`)
    }
    expect(wrong).toEqual([])
  })
})
describe('DB2 on a mainframe', () => {
  it.each(['z16 A02 with z/OS 2.5 and DB2 13', 'IBM z16 A02 running z/OS 2.5. DB2 13 and CICS.', 'One z15 T02, z/OS 2.5.\nDB2 12\nCICS 5.6', 'z15 T02, z/OS 2.5, CICS 5.6, DB2 12'])('%s', (t) => {
    const ids = readWith(t, real).env.software.map((x) => x.productId)
    expect(ids).toContain('ibm-db2-zos'); expect(ids).not.toContain('ibm-db2')
  })
  it('stays the other DB2 on AIX', () => { expect(readWith('S1022 with AIX 7.3 and DB2 11.5', real).env.software.map((x) => x.productId)).toContain('ibm-db2') })
})
