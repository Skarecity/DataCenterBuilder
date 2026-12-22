import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { read as readWith } from './import-catalog'

/** Short forms, spoken forms and lists, as people really type and dictate them. */
const real = loadCatalog()
const read = (t: string) => readWith(t, real)
const at = (t: string) => { const { env } = read(t), out: Record<string, Record<string, number>> = {}; for (const x of env.devices) if (x.productId) { const s = (out[env.sites.find((y) => y.id === x.siteId)!.name] ??= {}); s[x.productId] = (s[x.productId] ?? 0) + 1 } return out }
const has = (t: string) => Object.assign({}, ...Object.values(at(t))) as Record<string, number>
const parts = (t: string) => read(t).env.partitions.map((p) => `${p.osId ?? '-'} ${p.osVersion ?? ''}`.trim()).sort()
const soft = (t: string) => read(t).env.software.map((x) => `${x.productId ?? x.label} ${x.version ?? ''}`.trim())

describe('short and spoken forms', () => {
  it('knows a model written with a k', () => { expect(has('S924 and a V7k with 40 TB')).toMatchObject({ 'ibm-storwize-v7000': 1 }); expect(has('S924 and a v5k')).toMatchObject({ 'ibm-storwize-v5000': 1 }) })
  it('takes a release in words', () => { expect(soft('4 R660 with VMware, version eight.')).toContain('vmware-vsphere 8'); expect(parts('S1022 with IBM i version seven dot five.')).toContain('ibm-i 7.5') })
  it.each([['3 node hyper-v cluster on R650, server 2019 mostly', 'windows-server 2019'], ['2 R650 with Hyper-V. Server 2022 for the VMs.', 'windows-server 2022']])('%s', (t, os) => { expect(parts(t), t).toContain(os) })
  it.each(['2 R650 with VMware 8 and Exchange Server 2019', '2 R650 with SQL Server 2019', '2 R650 bought with the server 2019 budget'])('does not read Windows into %s', (t) => { expect(parts(t).filter((x) => /windows/.test(x)), t).toEqual([]) })
  it('hears past the filler of dictation', () => { expect(has('4 R660 in Memphis with VMware 8, and Veeam backing it up to, uh, I want to say a Data Domain, let me look, yes, Data Domain.')).toMatchObject({ 'dell-data-domain': 1 }); expect(has('S1022 with, um, a FS5200 I think.')).toMatchObject({ 'ibm-flashsystem-5200': 1 }) })
  it('keeps a number of a different kind out of the count', () => {
    expect(has('z16 A01 in Leeds, about 8,200 MIPS. z15 T01 in Bradford, half of that active.')).toMatchObject({ 'ibm-z16': 1, 'ibm-z15': 1 })
    expect(has('S1022 with 2,000 users. S914 for test.')).toMatchObject({ 'ibm-power-s914': 1 }); expect(has('The S1022 was $185,000. FS5200 with 20 TB.')).toMatchObject({ 'ibm-flashsystem-5200': 1 })
  })
  it('names middleware in a list after the system it runs on', () => { expect(soft('z16 A01 in Leeds with z/OS 3.1. CICS TS 6.1, DB2 v13, MQ.').join()).toMatch(/ibm-cics 6\.1.*ibm-db2-zos 13.*ibm-mq/) })
})

describe('lists of places and shares', () => {
  it.each([
    ['DS8950F in each of Hartsville and Edgefield, Metro Mirror between them.', { Hartsville: { 'ibm-ds8950f': 1 }, Edgefield: { 'ibm-ds8950f': 1 } }], ['An FS5200 in each of Leeds and Bradford.', { Leeds: { 'ibm-flashsystem-5200': 1 }, Bradford: { 'ibm-flashsystem-5200': 1 } }],
    ['FlashSystem 5045 in Memphis and another 5045 in Little Rock.', { Memphis: { 'ibm-flashsystem-5045': 1 }, 'Little Rock': { 'ibm-flashsystem-5045': 1 } }], ["It's an S1022 in Memphis and another one in Little Rock.", { Memphis: { 'ibm-power-s1022': 1 }, 'Little Rock': { 'ibm-power-s1022': 1 } }],
    ['S1022 in Memphis. R660 in Memphis, and Little Rock has one R660 by itself.', { Memphis: { 'ibm-power-s1022': 1, 'dell-poweredge-r660': 1 }, 'Little Rock': { 'dell-poweredge-r660': 1 } }],
  ])('%s', (t, want) => { expect(at(t), t).toEqual(want) })
  it('draws the smaller places named together, with what each of them has', () => {
    const t = 'HQ in Amarillo, yards in Lubbock, Midland and Hobbs NM. S914 at HQ. The yards have a switch and a Meraki MX each.', { env } = read(t)
    expect(env.sites.map((s) => `${s.name} ${s.role}`).sort()).toEqual(['Amarillo production', 'Hobbs branch', 'Lubbock branch', 'Midland branch'])
    expect(at(t)).toEqual({ Amarillo: { 'ibm-power-s914': 1 }, Hobbs: { 'cisco-meraki-mx': 1 }, Lubbock: { 'cisco-meraki-mx': 1 }, Midland: { 'cisco-meraki-mx': 1 } })
  })
  it('leaves customers and people in other towns alone', () => { expect(read('S1022 in Amarillo. Their customers are in Lubbock, Midland and Hobbs NM.').env.sites.map((s) => s.name)).toEqual(['Amarillo']) })
  it.each<[string, string[]]>([
    ['S914 with IBM i 7.4, 3 LPARs on it: prod, test and a webserver one.', ['ibm-i 7.4', 'ibm-i 7.4', 'ibm-i 7.4']], ['S914 with IBM i 7.4. It has 2 LPARs: production and development.', ['ibm-i 7.4', 'ibm-i 7.4']], ['S1022, 2 partitions (prod and test), IBM i 7.5.', ['ibm-i 7.5', 'ibm-i 7.5']],
    ['z16 A01 in Leeds. LPARs: PRD1 and PRD2, QA and a sandbox. Everything is on z/OS 3.1.', ['ibm-zos 3.1', 'ibm-zos 3.1', 'ibm-zos 3.1', 'ibm-zos 3.1']],
  ])('%s', (t, want) => { expect(parts(t), t).toEqual(want) })
  it('shows that Windows runs there when only a rough number is given', () => { expect(parts('2x R730 with VMware 6.7, approx 20 windows VMs')).toEqual(['windows-server']); expect(parts('2x R730 with VMware 6.7, around 40 VMs')).toEqual([]) })
})

describe('changes of product told as a story', () => {
  const kinds = (t: string) => read(t).env.protections.map((p) => p.productId)
  it('keeps the one they moved to', () => {
    expect(kinds('S1022 in Memphis and an S1022 in Little Rock with IBM i 7.5. It used to be iCluster, they switched to MIMIX last year, and it runs from Memphis to Little Rock.')).toEqual(['precisely-assure-mimix'])
    expect(kinds('S1022 in Memphis and an S1022 in Little Rock with IBM i 7.5. They moved from MIMIX to iCluster in 2023, Memphis to Little Rock.').join()).toMatch(/icluster/i)
  })
  it.each<[string, string]>([["S1022. They'd like to see pricing on Power11, so S1122, but the lease runs to 2028.", 'ibm-power-s1122'], ['S1022. PowerVS proof of concept ran for six weeks in the spring.', 'ibm-power-virtual-server'], ['S1022. We did a Zerto POC in May.', 'zerto'], ['S1022.\n- cio asked if azure can run ibm i', 'azure'], ['S1022. We are looking at Power11, probably an S1122.', 'ibm-power-s1122']])('%s', (t, id) => {
    const { env } = read(t); expect([...env.devices, ...env.software, ...env.protections].map((x) => x.productId), t).not.toContain(id); expect(env.sites, t).toHaveLength(1)
  })
})
