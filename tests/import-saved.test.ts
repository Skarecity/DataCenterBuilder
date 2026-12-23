import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { options } from '@/engine/options'
import { importJson, importText } from '@/import'
import { Environment, type EnvironmentInput } from '@/model/environment'
import { SAMPLES } from '@/samples'
import { northgate } from './fixtures'
import { said, sound } from './import-catalog'

/** Files the tool saved must open exactly as they were, and answers from an assistant must find their products. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const text = (x: unknown) => JSON.stringify(x, null, 2)
const TODAY = '2026-12-22'
/** With and without the library, because the reader may open a file before or after it has loaded. */
const opens = (env: Environment, what = '') => { for (const c of [undefined, real]) expect(importJson(JSON.stringify(env), c).env, what).toEqual(env) }

describe('a saved file', () => {
  it.each(SAMPLES.map((s) => [s.id, s.text] as const))('%s comes back as it was, also with each proposal applied', (id, t) => {
    const env = importText(t, real).env
    opens(env, id)
    for (const o of options(env, real, TODAY)) opens(o.apply(env), `${id}: ${o.id}`)
  }, 120_000)
  it('keeps every empty text, whether the field is needed or not', () => {
    const env = Environment.parse({ ...northgate(), name: '', industry: '', notes: '' } satisfies EnvironmentInput)
    env.devices[0] = { ...env.devices[0]!, name: '', role: '', config: { ...env.devices[0]!.config, serial: '' }, origin: '', assumed: [{ field: 'coresActive', value: '', why: '' }] }
    env.sites[0] = { ...env.sites[0]!, name: '', location: '' }
    opens(env)
  })
  it('keeps the same id in two different lists, and a tape copy the reader pointed at a cloud', () => {
    const env = northgate(), id = env.sites[0]!.id
    env.sites.push({ ...env.sites[1]!, id: 'cloud', name: 'Cloud', kind: 'cloud', role: 'cloud' })
    env.racks.push({ ...env.racks[0]!, id })
    env.protections.push({ ...env.protections[0]!, id: 'odd', kind: 'backup-tape', toSiteId: 'cloud' })
    opens(env)
  })
  it('keeps what nobody recognised under the words the client used', () => {
    const env = northgate()
    env.devices.push({ id: 'x', name: 'Power S924', siteId: env.sites[0]!.id, label: 'IBM Power S924', config: {}, assumed: [] })
    opens(env)
  })
  it('opens when one field was damaged by hand, and still keeps the empty text', () => {
    const env = northgate(), raw = JSON.parse(JSON.stringify(env)) as { devices: Record<string, unknown>[] }
    raw.devices[0] = { ...raw.devices[0]!, colour: 'blue', assumed: [{ field: 'coresActive', value: '', why: 'no figure given' }] }
    const r = sound(importJson(text(raw), real))
    expect(r.env.devices[0]!.assumed).toEqual([{ field: 'coresActive', value: '', why: 'no figure given' }])
    expect(r.env.devices.slice(1)).toEqual(env.devices.slice(1))
    expect(said(r)).toMatch(/because no figure given/)
    expect(said(r)).not.toMatch(/: ,/)
  })
  it('from before a field was added is not read as an answer', () => {
    const env = northgate(), raw = JSON.parse(JSON.stringify(env)) as { protections: Record<string, unknown>[]; devices: Record<string, unknown>[] }
    for (const p of raw.protections) delete p.automated
    raw.devices.push({ id: 'x', name: 'Old box', siteId: env.sites[0]!.id, label: 'IBM Power S924', config: {}, assumed: [] })
    expect(sound(importJson(text(raw), real)).env.devices.at(-1)).toEqual({ id: 'x', name: 'Old box', siteId: env.sites[0]!.id, label: 'IBM Power S924', config: {}, assumed: [] })
  })
})

describe('ids from outside', () => {
  it('lose their colons, and every reference follows', () => {
    const env = northgate(), map = (id: string) => `x:${id}`
    const moved = JSON.parse(JSON.stringify(env), (k, v: unknown) => (typeof v === 'string' && /^(?:id|siteId|rackId|deviceId|partitionId|a|b|fromDeviceId|toDeviceId|toSiteId)$/.test(k) ? map(v) : /^(?:partitionIds|deviceIds)$/.test(k) ? (v as string[]).map(map) : v)) as Environment
    const want = JSON.parse(JSON.stringify(moved).replaceAll('"x:', '"x-')) as Environment
    for (const c of [undefined, real]) expect(sound(importJson(text(moved), c)).env).toEqual(want)
  })
  it('stay apart when only the colon told them apart', () => {
    const r = sound(importJson(text({ schema: 1, name: 'Q', sites: [{ id: 'a:b', name: 'One', role: 'production' }, { id: 'a-b', name: 'Two', role: 'dr' }], devices: [{ id: 'p', name: 'P', siteId: 'a:b' }, { id: 'q', name: 'Q', siteId: 'a-b' }] })))
    expect(new Set(r.env.sites.map((s) => s.id)).size).toBe(2)
    expect(r.env.devices.map((x) => r.env.sites.find((s) => s.id === x.siteId)!.name)).toEqual(['One', 'Two'])
    expect(r.env.sites.map((s) => s.id).join()).not.toContain(':')
  })
})

describe('an answer from an assistant, with the library', () => {
  const answer = {
    schema: 1, name: 'Quill', sites: [{ id: 'hq', name: 'HQ', role: 'production' }],
    devices: [
      { id: 'p', name: 'PROD', siteId: 'hq', label: 'IBM Power S924' }, { id: 'f', name: 'FLASH', siteId: 'hq', label: 'IBM FlashSystem 7300' }, { id: 'd', name: 'esx1', siteId: 'hq', label: 'Dell R740' },
      { id: 'v', name: 'Veeam server', siteId: 'hq', label: 'VMware host' }, { id: 'z', name: 'Old box', siteId: 'hq', label: 'Zorblax 9000' }, { id: 'b', name: 'esx2', siteId: 'hq', label: 'Cisco UCS B200 M5' },
    ],
    partitions: [{ id: 'l1', name: 'PRODI', deviceId: 'p', kind: 'lpar', osVersion: 'IBM i 7.4 TR8' }, { id: 'l2', name: 'DEVI', deviceId: 'p', kind: 'lpar', osId: 'IBM i', osVersion: '7.4 TR8' }, { id: 'l3', name: 'db', deviceId: 'p', kind: 'lpar', osVersion: 'AIX 7.2 TL5' }],
    software: [{ id: 's', label: 'Veeam Backup & Replication', on: { kind: 'device', id: 'd' } }],
  }
  it('finds the products, the systems and their levels', () => {
    const e = sound(importJson(text(answer), real)).env
    expect(e.devices.slice(0, 6).map((x) => x.productId ?? `?${x.label}`)).toEqual(['ibm-power-s924', 'ibm-flashsystem-7300', 'dell-poweredge-r740', '?VMware host', '?Zorblax 9000', '?Cisco UCS B200 M5'])
    expect(e.partitions.map((x) => [real.nameOf(x.osId!), x.osVersion])).toEqual([['IBM i', '7.4 TR8'], ['IBM i', '7.4 TR8'], ['IBM AIX', '7.2 TL5']])
    expect(e.software[0]!.productId).toBe('veeam')
  })
  it('gives a machine it does not know the kind its words suggest', () => { expect(sound(importJson(text(answer), real)).env.devices.find((x) => x.label === 'Cisco UCS B200 M5')!.category).toBe('server') })
  it('is read the same when every empty field was filled in', () => {
    const full = Environment.parse(answer)
    expect(sound(importJson(text(full), real)).env).toEqual(sound(importJson(text(answer), real)).env)
  })
})
