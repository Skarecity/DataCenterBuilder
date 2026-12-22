import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import type { ImportResult } from '@/import'
import { SAMPLES } from '@/samples'
import { machines, read, siteOf } from './import-catalog'

/** The real catalog: every format sample on its own, all of them in one paste, and the five invented clients. */
let real: Catalog
beforeAll(() => { real = loadCatalog(); read('S924', real) }) // the first paste also builds the word index
const sample = (id: string) => real.formats.get(id)!.sample
const names = (r: ImportResult) => machines(r).map((x) => x.name)
const parts = (r: ImportResult) => r.env.partitions.map((p) => p.name)
const kinds = (r: ImportResult) => r.env.protections.map((p) => p.kind).sort()

const KEY: Record<string, (r: ImportResult) => void> = {
  'hmc-lssyscfg-sys': (r) => { expect(names(r)).toEqual(expect.arrayContaining(['HARV-S1024-A', 'HARV-S1024-B', 'QUAY-S924-DR', 'QUAY-S922-TEST'])); expect(machines(r)[0]).toMatchObject({ productId: 'ibm-power-s1024', config: { serial: '78EX0A1', machineType: '9105-42A' } }) },
  'hmc-lssyscfg-lpar': (r) => { expect(r.env.partitions).toHaveLength(7); expect(r.env.partitions.filter((p) => p.kind === 'vios').length).toBe(2) },
  'hmc-lshwres-proc': (r) => { expect(r.env.partitions).toHaveLength(7); expect(r.env.partitions.some((p) => p.cores !== undefined)).toBe(true) },
  'hmc-lshwres-proc-sys': (r) => expect(machines(r)[0]!.config).toMatchObject({ coresInstalled: 48, coresActive: 32 }),
  'hmc-lshwres-mem': (r) => { expect(r.env.partitions).toHaveLength(7); expect(r.env.partitions.filter((p) => p.memoryGB)).toHaveLength(6) }, // the seventh is switched off and holds none,
  'sv-lssystem': (r) => expect(machines(r)).toMatchObject([{ name: 'HARV-FS5300', productId: 'ibm-flashsystem-5300', config: { usableTB: 80 } }]),
  'sv-lsnodecanister': (r) => expect(machines(r)).toMatchObject([{ productId: 'ibm-flashsystem-5300' }]),
  'sv-lsenclosure': (r) => expect(machines(r)).toMatchObject([{ productId: 'ibm-flashsystem-5300', config: { serial: '78EXS30', machineType: '4662-7H2' } }]),
  'sv-lsmdiskgrp': (r) => expect(machines(r)).toMatchObject([{ category: 'storage-array', config: { usableTB: 240, usedTB: 178.4 } }]),
  'sv-lsvdisk': (r) => expect(kinds(r)).toEqual(['immutable-snapshot', 'snapshot']),
  'sv-lsrcrelationship': (r) => { expect(names(r)).toEqual(['HARV-FS5300', 'QUAY-V7000']); expect(kinds(r)).toEqual(['async-mirror', 'sync-mirror']) },
  'sv-lsvolumegroupreplication': (r) => expect(kinds(r)).toContain('active-active'),
  'sv-lspartnership': (r) => expect(names(r)).toEqual(['HARV-FS5300', 'QUAY-V7000', 'HARV-FS5300-HA']),
  'ibmi-dspptf-wrkhdwrsc': (r) => expect(r.env.partitions).toMatchObject([{ osId: 'ibm-i' }]),
  'ibmi-dspsyssts': (r) => expect(r.env.partitions).toMatchObject([{ osId: 'ibm-i' }]),
  'aix-prtconf': (r) => { expect(machines(r)[0]).toMatchObject({ config: { serial: '21EX0F6', machineType: '8284-22A' } }); expect(r.env.partitions).toMatchObject([{ osId: 'ibm-aix', memoryGB: 32 }]) },
  'aix-oslevel': (r) => { expect(r.env.partitions.length).toBeGreaterThan(0); expect(r.env.partitions.every((p) => p.osVersion)).toBe(true) },
  'rvtools-vinfo': (r) => { expect(names(r)).toEqual(['esx01', 'esx02', 'esx03']); expect(r.env.partitions).toHaveLength(5) },
  'rvtools-vhost': (r) => { expect(machines(r)).toHaveLength(5); expect(r.env.sites.map((s) => s.name)).toEqual(['Harbour', 'Quay']) },
  'brocade-switchshow': (r) => expect(machines(r)).toMatchObject([{ name: 'HARV-SAN-A1', productId: 'ibm-san64b-7' }]),
  'brocade-zoneshow': (r) => { expect(machines(r)).toEqual([]); expect(r.understood).toHaveLength(1) }, // zones name ports, not machines
  'cisco-show-inventory': (r) => expect(machines(r)).toMatchObject([{ productId: 'cisco-nexus-93180yc-ex' }]),
  'csv-asset-inventory': (r) => { expect(names(r)).toEqual(expect.arrayContaining(['HARV-S1024-A', 'HARV-FS5300', 'HARV-HMC1', 'HARV-SAN-A1'])); expect(r.env.racks.length).toBeGreaterThan(0); expect(r.env.sites.map((s) => s.role)).toEqual(['production', 'dr']) },
  'seller-notes': (r) => { expect(r.env.sites.map((s) => s.name)).toEqual(['Harbour DC', 'Quay Street', 'Azure']); expect(kinds(r)).toEqual(expect.arrayContaining(['async-mirror', 'backup-disk', 'backup-tape', 'logical-replication'])) },
}

describe('every format the catalog describes', () => {
  it('has a check here', () => expect([...real.formats.keys()].sort()).toEqual(Object.keys(KEY).sort()))
  it.each(Object.keys(KEY))('%s', (id) => {
    const r = read(sample(id), real)
    KEY[id]!(r)
    if (id !== 'seller-notes') { expect(r.unread).toEqual([]); expect(r.format.map((f) => f.id)).toContain(id) }
  })
  it.each(['hmc-lssyscfg-sys', 'sv-lssystem', 'rvtools-vinfo', 'csv-asset-inventory'])('%s survives a prompt, a banner and Windows line ends', (id) => {
    const wrapped = `Last login: Tue Dec 22 09:00:00 2026 from 192.0.2.4\r\n${sample(id).replace(/\r?\n/g, '\r\n')}\r\n`
    expect(names(read(wrapped, real))).toEqual(names(read(sample(id), real)))
  })
})

describe('everything in one paste', () => {
  const all = () => [...real.formats.values()].map((f) => f.sample).join('\n\n')
  it('makes one machine of each, however many listings mention it', () => {
    const r = read(all(), real), serials = r.env.devices.map((x) => x.config.serial).filter(Boolean)
    expect(new Set(serials).size).toBe(serials.length)
    for (const n of ['HARV-S1024-A', 'HARV-S1024-B', 'HARV-FS5300', 'QUAY-V7000', 'HARV-SAN-A1', 'esx01', 'esx11']) expect(names(r).filter((x) => x.toLowerCase() === n.toLowerCase()), n).toHaveLength(1)
    expect(new Set(parts(r)).size).toBe(parts(r).length)
    expect(new Set(r.env.sites.map((s) => s.name)).size).toBe(r.env.sites.length)
    expect(r.env.sites.filter((s) => s.kind !== 'cloud')).toHaveLength(2)
  })
  it('joins an HMC listing, a storage listing and a sentence about the same machines', () => {
    const r = read(`${sample('hmc-lssyscfg-sys').split('\n')[0]}\n\n${sample('sv-lssystem')}\n\nNotes\nThe S1024 runs JD Edwards on IBM i 7.5. The FlashSystem 5300 is about 72% full.\n`, real)
    expect(machines(r).map((x) => x.productId)).toEqual(['ibm-power-s1024', 'ibm-flashsystem-5300'])
    expect(r.env.workloads).toHaveLength(1)
  })
})

describe('RVTools at size', () => {
  const rows = (n: number) => ['VM,Powerstate,Template,DNS Name,CPUs,Memory,Provisioned MiB,In Use MiB,Datacenter,Cluster,Host,OS according to the configuration file', ...Array.from({ length: n }, (_, i) => `vm-${String(i).padStart(4, '0')},poweredOn,False,vm-${i}.example,2,8192,102400,51200,Main,CL01,esx${(i % 40) + 1}.example,Red Hat Enterprise Linux 8 (64-bit)`)].join('\n')
  it('reads 2,000 rows in under two seconds and keeps every machine', () => {
    const text = rows(2000), from = performance.now(), r = read(text, real), took = performance.now() - from
    expect(r.env.partitions).toHaveLength(2000)
    expect(r.env.devices.filter((x) => /^esx\d+/.test(x.name))).toHaveLength(40)
    expect(r.env.workloads.length).toBeLessThanOrEqual(12)
    expect(new Set(r.env.partitions.map((p) => p.id)).size).toBe(2000)
    expect(took).toBeLessThan(2000)
  })
})

/** Named in the samples because real clients have them, but not in the library today. Shown with the client's own words. */
const NOT_HELD = ['VMware Site Recovery Manager', 'GDPS', 'CICS', 'Db2', 'Microsoft SQL Server']
/** The client named the kind of machine and no model, so there is nothing to look up. */
const NO_MODEL = ['Network switch, not described', 'Hardware Management Console', 'Tape drive']

describe('the five clients', () => {
  it('has at least five, each with a title and one sentence', () => {
    expect(SAMPLES.length).toBeGreaterThanOrEqual(5)
    expect(new Set(SAMPLES.map((s) => s.id)).size).toBe(SAMPLES.length)
    for (const s of SAMPLES) { expect(s.title).toBeTruthy(); expect(s.blurb).toMatch(/^[^.!?]+[.]$/) }
  })
  it.each(SAMPLES.map((s) => [s.id, s.text] as const))('%s: every product is known and next to nothing is left over', (_, text) => {
    const r = read(text, real)
    const unknown = [...r.env.devices.filter((x) => !x.productId && !NO_MODEL.includes(x.label!)).map((x) => x.label), ...r.env.software.filter((x) => !x.productId).map((x) => x.label)].filter((x) => !NOT_HELD.includes(x!))
    expect(unknown).toEqual([])
    expect(r.unread.length).toBeLessThanOrEqual(1)
    expect(r.env.name).not.toBe('New client')
    expect(r.questions.length).toBeGreaterThanOrEqual(5)
  })
  const of = (id: string) => read(SAMPLES.find((s) => s.id === id)!.text, real)
  it('distributor: tape is the only copy, and nothing reaches the second site', () => {
    const r = of('distributor')
    expect(new Set(kinds(r))).toEqual(new Set(['backup-tape']))
    expect(r.env.protections.some((p) => p.immutable)).toBe(false)
    expect(r.env.sites.map((s) => s.role).sort()).toEqual(['dr', 'production'])
    expect(r.env.workloads.map((w) => w.productId)).toContain('jde-enterpriseone')
  })
  it('hospital: storage is mirrored, and no copy is locked', () => {
    const r = of('hospital')
    expect(kinds(r).some((k) => /mirror|active-active/.test(k))).toBe(true)
    expect(r.env.protections.some((p) => p.immutable || p.kind === 'immutable-snapshot')).toBe(false)
  })
  it('manufacturer: recovery in Power Virtual Server, with locked copies and a test', () => {
    const r = of('manufacturer')
    expect(r.env.devices.some((x) => x.productId === 'ibm-power-virtual-server' && siteOf(r, x).kind === 'cloud')).toBe(true)
    expect(kinds(r)).toContain('immutable-snapshot')
    expect(r.env.protections.some((p) => p.lastTested && p.lastTested !== 'never')).toBe(true)
  })
  it('bank: a mainframe at each site, with x86 beside it', () => {
    const r = of('bank'), z = r.env.devices.filter((x) => /^ibm-z\d/.test(x.productId ?? ''))
    expect(new Set(z.map((x) => x.siteId)).size).toBe(2)
    expect(r.env.devices.filter((x) => x.productId === 'hpe-proliant-dl380-gen11')).toHaveLength(18)
    expect(r.env.protections.map((p) => p.kind)).toContain('sync-mirror')
  })
  it('freight: hosts from the export, and the IBM i server nobody mentions', () => {
    const r = of('freight')
    expect(r.env.partitions.some((p) => p.osId === 'ibm-i')).toBe(true)
    expect(r.env.partitions.filter((p) => p.kind === 'vm').length).toBeGreaterThan(5)
    expect(r.env.devices.some((x) => /^pure-/.test(x.productId ?? ''))).toBe(true)
  })
})
