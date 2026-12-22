import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { read as readWith } from './import-catalog'

/** Names given to a group of machines, and products that come in one edition per operating system. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const read = (t: string) => readWith(t, real)
const machines = (t: string) => read(t).env.devices.filter((x) => x.productId).map((x) => `${x.name} ${x.productId!.replace(/^(?:ibm-power|dell-poweredge|ibm)-/, '')}`)

describe('machines named as a group', () => {
  it.each<[string, string[]]>([
    ['2x IBM Power S1022, names PWR1 and PWR2', ['PWR1 s1022', 'PWR2 s1022']], ['2x IBM Power S1022, named PWR1 and PWR2', ['PWR1 s1022', 'PWR2 s1022']], ['Two Power S1022 called PWR1 and PWR2', ['PWR1 s1022', 'PWR2 s1022']], ['Two S1022s (hostnames PWR1, PWR2)', ['PWR1 s1022', 'PWR2 s1022']],
    ['2 x S1022, hostnames: PWR1, PWR2', ['PWR1 s1022', 'PWR2 s1022']], ['3 x R750 named esx01, esx02 and esx03', ['esx01 r750', 'esx02 r750', 'esx03 r750']], ['Two FlashSystem 7300, names FS_A and FS_B', ['FS_A flashsystem-7300', 'FS_B flashsystem-7300']],
    ['S1022s named PWR1 and PWR2', ['PWR1 s1022', 'PWR2 s1022']], ['3 x S1022, names PWR1 and PWR2', ['PWR1 s1022', 'PWR2 s1022', 'S1022 s1022']], ['One S1022 called PWR1', ['PWR1 s1022']],
  ])('%s', (t, want) => { const r = read(t); expect(machines(t).map((x) => x.replace(/^Power /, '')), t).toEqual(want); expect(r.env.partitions, t).toEqual([]); expect(r.unread, t).toEqual([]) })
  it('puts what a later line says on the machine of that name', () => {
    const r = read('2x IBM Power S1022, names PWR1 and PWR2\nPWR1 runs ERPPROD, IBM i 7.5, 4 cores, 128 GB, JD Edwards\nPWR2 runs ERPDR, IBM i 7.5'), on = (id: string) => r.env.devices.find((x) => x.id === id)!.name
    expect(r.env.partitions.map((p) => [p.name, on(p.deviceId), p.osId, p.osVersion])).toEqual([['ERPPROD', 'PWR1', 'ibm-i', '7.5'], ['ERPDR', 'PWR2', 'ibm-i', '7.5']])
    expect(r.env.partitions[0]).toMatchObject({ cores: 4, memoryGB: 128 })
    expect(r.env.workloads.map((w) => w.members.map((m) => m.partitionId))).toEqual([[r.env.partitions[0]!.id]])
  })
  it.each([
    'S1022 called PWR1. S1022 called PWR2.\nPWR1 hosts ERPPROD, IBM i 7.5\nPWR2 hosts ERPDR, IBM i 7.5', 'PWR1: S1022\nPWR2: S1022\nPWR1 hosts ERPPROD, IBM i 7.5\nPWR2 hosts ERPDR, IBM i 7.5', 'PWR1 is an S1022\nPWR2 is an S1022\nLPAR ERPPROD on PWR1, IBM i 7.5\nLPAR ERPDR on PWR2, IBM i 7.5',
  ])('knows a named machine when it is named again: %s', (t) => {
    const r = read(t)
    expect(r.env.partitions.map((p) => [p.name, r.env.devices.find((x) => x.id === p.deviceId)!.name])).toEqual([['ERPPROD', 'PWR1'], ['ERPDR', 'PWR2']])
  })
  it.each(['DR: S914', 'Site 2: S914', 'DC2: S914'])('does not take a place for the name of a machine: %s', (t) => expect(read(t).env.devices.filter((x) => x.productId).map((x) => x.name)).toEqual(['S914']))
  it('still takes names behind the word LPARs for partitions', () => {
    const r = read('2x S1022 with LPARs named PRODA and PRODB')
    expect(r.env.partitions.map((p) => p.name)).toEqual(['PRODA', 'PRODB'])
  })
})

describe('PowerHA comes in an edition for each system', () => {
  const edition = (t: string) => { const r = read(t); return [...new Set([...r.env.protections.map((p) => p.productId), ...r.env.software.map((s) => s.productId)].filter((x) => /powerha/.test(x ?? '')))] }
  it.each<[string, string]>([
    ['Two S1022 with IBM i 7.5, PowerHA between them', 'ibm-powerha-i'], ['S1022 in Dallas with IBM i 7.5. S1022 in Tulsa with IBM i 7.5. PowerHA fails over to Tulsa.', 'ibm-powerha-i'], ['Two S1022 with AIX 7.3, PowerHA between them', 'ibm-powerha-aix'], ['PowerHA on the two S1022s. They run IBM i 7.4.', 'ibm-powerha-i'],
    ['Two S1022, PowerHA for i', 'ibm-powerha-i'], ['Two S1022 with AIX 7.3 and PowerHA 7.2', 'ibm-powerha-aix'],
  ])('%s', (t, want) => expect(edition(t), t).toEqual([want]))
})

describe('products whose name holds the name of something else', () => {
  const copies = (t: string) => { const r = read(t); return r.env.protections.map((p) => [p.kind, r.env.sites.find((s) => s.id === p.toSiteId)?.name]) }
  it('sends Azure Backup and Azure Site Recovery to Azure', () => {
    expect(copies('3 R750 with VMware 8. Azure Backup nightly.')).toEqual([['backup-cloud', 'Azure']])
    expect(copies('3 R750 with VMware 8. Azure Site Recovery replicates the 12 VMs.')).toEqual([['async-mirror', 'Azure']])
    expect(copies('Two R650 with Hyper-V. ASR to Azure for all VMs.')).toEqual([['async-mirror', 'Azure']])
    const aws = read('6 R750, VMware 8, AWS Elastic Disaster Recovery').env
    expect(aws.sites.map((s) => s.name).filter((n) => /elastic/i.test(n))).toEqual([])
    expect(aws.devices.filter((x) => x.productId === 'dell-poweredge-r750').map((x) => aws.sites.find((s) => s.id === x.siteId)!.role)).toEqual(Array(6).fill('production'))
    expect(aws.protections.map((p) => [p.kind, p.toDeviceId, aws.sites.find((s) => s.id === p.toSiteId)?.name])).toEqual([['async-mirror', undefined, 'AWS']])
    expect(copies('3 R750 with VMware 8, Azure Backup Server to local disk')).toEqual([['backup-disk', undefined]])
  })
  it.each(['Two Citrix ADC in front of 3 R750', '3 R750 behind a pair of Citrix NetScaler'])('%s', (t) => {
    const r = read(t)
    expect(r.env.devices.filter((x) => x.category === 'load-balancer').map((x) => /ADC|NetScaler/.test(x.label ?? ''))).toEqual([true, true])
    expect([...r.env.software.map((x) => x.productId), ...r.env.workloads.map((x) => x.name)].filter((x) => /citrix/i.test(x ?? ''))).toEqual([])
  })
  it('knows Proxmox Backup Server from Proxmox', () => {
    const r = read('3 R750 with VMware 8. Proxmox Backup Server to a Synology.')
    expect(r.env.software.filter((x) => /proxmox/.test(x.productId ?? ''))).toEqual([])
    expect(r.env.protections.map((p) => p.kind)).toEqual(['backup-disk'])
  })
  it('does not take a VSAN on a fiber channel switch for pooled disks', () => {
    const r = read('MDS 9148T with VSAN 10 and VSAN 20, 2 R750, FlashSystem 5200')
    expect(JSON.stringify(r)).not.toMatch(/pooled/)
  })
  it('draws file storage that sits in a rack', () => expect(machines('Dell PowerScale F210 and 2 R750')).toEqual(expect.arrayContaining([expect.stringMatching(/dell-powerscale/)])))
})
