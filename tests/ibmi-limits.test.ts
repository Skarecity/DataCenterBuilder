import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { clashes, options } from '@/engine/advice'
import { drill } from '@/engine/drills'
import { fitOn } from '@/engine/drills-place'
import { baseline, World } from '@/engine/drills-world'
import { ibmiCap, overCap } from '@/engine/ibmi'
import { Environment } from '@/model/environment'
import { importText } from '@/import'
import { SAMPLES } from '@/samples'

/** IBM limits how much IBM i can use on small servers, however large the box is. That has to hold in the drills, the findings and the options alike. */
const real = loadCatalog(), TODAY = '2026-12-22'
const part = (id: string, more: object = {}) => ({ id, name: id.toUpperCase(), deviceId: 'old', kind: 'lpar', osId: 'ibm-i', osVersion: '7.4', cores: 2, memoryGB: 48, purpose: 'production', ...more })
const make = (small: object, parts: object[]) => Environment.parse({
  schema: 1, name: 'Quill', sites: [{ id: 'hq', name: 'HQ', role: 'production' }],
  devices: [{ id: 'old', name: 'P1', siteId: 'hq', productId: 'ibm-power-s914', config: { coresInstalled: 8, coresActive: 6, memoryGB: 256 } }, { id: 'new', name: 'P2', siteId: 'hq', productId: 'ibm-power-s1112', config: { coresInstalled: 10, memoryGB: 512 }, ...small }],
  partitions: parts, workloads: [{ id: 'erp', name: 'ERP', criticality: 'mission', members: [{ partitionId: 'a', tier: 'all' }] }],
})
const fit = (e: Environment) => fitOn(new World(e, real, [], baseline(e, real)), e.devices[1]!, e.partitions.filter((p) => p.deviceId === 'old'))

describe('what the catalog says about IBM i on a model', () => {
  it('reads the limits, and only firm ones', () => {
    expect(ibmiCap(real.product('ibm-power-s1112'))).toEqual({ all: 4, gb: 64 })
    expect(ibmiCap(real.product('ibm-power-s1022'))).toEqual({ each: 4 })
    expect(ibmiCap(real.product('ibm-power-s1122'))).toEqual({ each: 4 })
    expect(ibmiCap(real.product('ibm-power-s1122'), 8)).toEqual({}) // two 4-core modules run it natively
    expect(ibmiCap(real.product('ibm-power-s922'))).toEqual({}) // "check it for this one" is not a limit
    expect(ibmiCap(real.product('ibm-power-s1124'))).toEqual({})
  })
  it('does not count AIX or Linux', () => {
    const e = make({}, [part('a', { osId: 'ibm-aix', memoryGB: 200 })])
    expect(overCap(real.product('ibm-power-s1112'), e.partitions)).toBeUndefined()
  })
})

describe('a small server that IBM i may not fill', () => {
  it('is too small in a drill, and says which limit applies', () => {
    expect(fit(make({}, [part('a')]))).toEqual({ fits: true, gaps: [] })
    const f = fit(make({}, [part('a', { memoryGB: 160 })]))
    expect(f.fits).toBe(false)
    expect(f.gaps).toEqual(['P2 is too small: IBM i can use at most 64 GB of memory on this model, and A uses 160 GB.'])
  })
  it('counts what already runs there', () => {
    expect(fit(make({}, [part('a'), part('b', { deviceId: 'new', memoryGB: 32 })])).gaps[0]).toMatch(/at most 64 GB of memory on this model, and the systems there would use 80 GB/)
  })
  it('is not called large enough when a size is missing', () => {
    expect(fit(make({}, [part('a'), part('b', { cores: undefined, memoryGB: undefined })])).fits).toBe('unknown')
    expect(drill(make({}, [part('a', { memoryGB: 160 })]), real, [{ kind: 'device', id: 'old' }]).workloads[0]!.status).toBe('down')
  })
})

describe('the server that is proposed', () => {
  const offers = (parts: object[], today: object = {}) => { const e = make({ productId: 'ibm-power-s1124', ...today }, parts); return options(e, real, TODAY).filter((o) => o.id === 'refresh:power').flatMap((o) => o.products) }
  it('is the smallest one only when everything fits its limits', () => {
    expect(offers([part('a')])).toEqual(['ibm-power-s1112'])
    expect(offers([part('a', { memoryGB: 160 })])).not.toContain('ibm-power-s1112')
  })
  it('allows for a system whose size nobody gave', () => { expect(offers([part('a'), part('b', { cores: undefined, memoryGB: undefined })])).not.toContain('ibm-power-s1112') })
  it('never offers the first sample client a server that cannot run their system', () => {
    const e = importText(SAMPLES[0]!.text, real).env, all = options(e, real, TODAY)
    for (const o of all) for (const d of o.apply(e).devices) if (d.productId === 'ibm-power-s1112') expect(o.closes.filter((x) => /recovery-server|site-loss|targets/.test(x))).toEqual([])
    expect(all.find((o) => o.id === 'refresh:power:recovery')?.products).toEqual(['ibm-power-s1122'])
  })
})

describe('two changes to the same machine', () => {
  const e = importText(SAMPLES[0]!.text, real).env, all = options(e, real, TODAY)
  it('give the same machines whichever is chosen first', () => {
    const boxes = (x: Environment) => x.devices.map((d) => `${d.siteId} ${d.productId}`).sort()
    for (const a of all) for (const b of all) if (a.id < b.id) expect(boxes(b.apply(a.apply(e))), `${a.id} and ${b.id}`).toEqual(boxes(a.apply(b.apply(e))))
  })
  it('never leave two machines with one name, or a new model with the old type number', () => {
    for (const x of [all, [...all].reverse()]) {
      const end = x.reduce((n, o) => o.apply(n), e), names = end.devices.map((d) => d.name)
      expect(new Set(names).size).toBe(names.length)
      for (const d of end.devices) if (d.config.machineType && e.devices.find((o) => o.id === d.id)?.productId !== d.productId) expect(real.product(d.productId)!.machineTypes).toContain(d.config.machineType)
    }
  })
  it('are reported when they disagree', () => {
    const swap = (id: string, to: string) => ({ ...all[0]!, id, apply: (x: Environment) => ({ ...x, devices: x.devices.map((d, i) => (i ? d : { ...d, productId: to })) }) }), a = swap('a', 'ibm-power-s1112'), b = swap('b', 'ibm-power-s1122')
    expect(clashes(e, [a, b], b.apply(a.apply(e)))).toEqual([{ optionId: 'a', deviceId: e.devices[0]!.id, name: e.devices[0]!.name, wanted: 'ibm-power-s1112', got: 'ibm-power-s1122', byId: 'b' }])
    expect(clashes(e, [a], a.apply(e))).toEqual([])
    expect(clashes(e, all, all.reduce((x, o) => o.apply(x), e))).toEqual([])
  })
})
