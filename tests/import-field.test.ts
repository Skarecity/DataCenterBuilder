import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import type { ImportResult } from '@/import'
import type { Device } from '@/model/environment'
import { machines, read as readWith, said, siteOf } from './import-catalog'

/** Pastes written the way people type, against the real catalog. Every company and person in them is invented. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const read = (t: string) => readWith(t, real)
const at = (r: ImportResult, site: string) => machines(r).filter((x) => siteOf(r, x).name === site)
const with_ = (r: ImportResult, id: string) => r.env.devices.filter((x) => x.productId === id)
const name = (r: ImportResult, id?: string) => r.env.devices.find((x) => x.id === id)?.name
const cabled = (r: ImportResult, x: Device, kind: string) => r.env.links.filter((l) => l.kind === kind && (l.a === x.id || l.b === x.id)).length

describe('call notes from a utility', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`Call w/ Brightwater Municipal Utility - Tues
- 1 S1014 (8 core, 256GB) in the main office in Tulsa, IBM i 7.5, runs billing (Infinium)
- also a pair of S922s for AIX - Oracle E-Business Suite prod + a DB LPAR w/ 19c. 12 cores/server
- storage: FS5200 ~45TB used of 70
- 2 Brocade G620s
- 4 Lenovo SR650 hosts, ESXi 7.0 U3, around 65 VMs, vSAN
- Backups: Commvault to a DD6400, copy to AWS S3 weekly. IBM i saved to TS2900 daily, tapes taken home by the ops manager
- DR = nothing formal. they rent space at a colo in OKC (100 mi) but it's empty except for a router
- 10Gb link to the colo from Cox
- EBS can be down max 8 hrs, billing a day
- hmc is a 7063-CR1`) })
  it('names the client from "Call w/"', () => expect(r.env.name).toBe('Brightwater Municipal Utility'))
  it('gives "12 cores/server" to both servers', () => expect(with_(r, 'ibm-power-s922').map((x) => x.config.coresInstalled)).toEqual([12, 12]))
  it('reads "45TB used of 70"', () => expect(with_(r, 'ibm-flashsystem-5200')[0]!.config).toMatchObject({ usableTB: 70, usedTB: 45 }))
  it('does not take "19c" for 19 cores', () => { const db = r.env.partitions.find((p) => p.osId === 'ibm-aix')!; expect([db.cores, db.osVersion]).toEqual([undefined, undefined]) })
  it('hears "DR = nothing formal"', () => expect(r.understood.find((u) => /nothing formal/.test(u.text))!.as).toBe('No recovery site or plan'))
  it('draws no network switch in a room that holds only a router', () => expect(at(r, 'OKC')).toHaveLength(1))
  it('keeps vSAN hosts off the storage fabric', () => { const hosts = machines(r).filter((x) => /SR650/.test(x.name)); expect(hosts).toHaveLength(4); for (const x of hosts) expect(cabled(r, x, 'fc')).toBe(0) })
  it('draws a backup target it does not know, and gives each copy its own rhythm', () => {
    expect(machines(r).find((x) => x.name === 'DD6400')).toMatchObject({ label: 'DD6400', category: 'backup-appliance' })
    expect(r.env.protections.map((p) => [p.kind, p.everyMin])).toEqual(expect.arrayContaining([['backup-disk', undefined], ['backup-cloud', 10080], ['backup-tape', 1440]]))
  })
  it('finds the rented colo, with the router in it and the link to it', () => {
    const colo = r.env.sites.find((s) => s.kind === 'colo')!
    expect(colo).toMatchObject({ name: 'OKC', distanceKm: 161 })
    expect(at(r, 'OKC').map((x) => x.category)).toEqual(['router'])
    expect(r.env.links.filter((l) => l.speedGb === 10 && l.kind === 'wan')).toHaveLength(1)
  })
  it('reads a target given as "down max 8 hrs"', () => expect(r.env.workloads.find((w) => w.productId === 'oracle-ebs')!.rtoTargetMin).toBe(480))
})

describe('an email about two data centres', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`We run two data centres, Leeds (live) and Wakefield (standby), about 15km apart, connected with 2 x 10Gb dark fibre. Each has an E1080 with 40 cores, 4TB RAM and a FlashSystem 9500 (200TB each, Leeds is 71% full). The 9500s are in HyperSwap. SAP S/4HANA runs on SLES 15 SP4 LPARs on both, HSR between them in sync mode, Pacemaker does the failover. We also have about 30 AIX LPARs for legacy apps on an older E980 in Leeds which isn't replicated at all.

Last failover test was in May 2025 and it took 3 hours; the business wants one.

We're planning to move the AIX stuff to PowerVS in London next year, and Kubernetes is something the dev teams keep asking about.`) })
  it('puts one of each at both sites', () => {
    expect(at(r, 'Leeds').map((x) => x.productId).sort()).toEqual(['ibm-flashsystem-9500', 'ibm-power-e1080', 'ibm-power-e980'])
    expect(at(r, 'Wakefield').map((x) => x.productId).sort()).toEqual(['ibm-flashsystem-9500', 'ibm-power-e1080'])
    expect(with_(r, 'ibm-power-e1080').map((x) => x.config)).toEqual(Array(2).fill({ coresInstalled: 40, memoryGB: 4096 }))
  })
  it('gives "Leeds is 71% full" to Leeds only', () => expect(with_(r, 'ibm-flashsystem-9500').map((x) => [siteOf(r, x).name, x.config.usableTB, x.config.usedTB])).toEqual([['Leeds', 200, 142], ['Wakefield', 200, undefined]]))
  it('mirrors, replicates and clusters between the two sites', () => {
    for (const p of r.env.protections.filter((x) => /^(?:active-active|db-replication|cluster-ha)$/.test(x.kind))) expect([p.name, siteOf(r, r.env.devices.find((x) => x.id === p.fromDeviceId)!).name, siteOf(r, r.env.devices.find((x) => x.id === p.toDeviceId)!).name]).toEqual([p.name, 'Leeds', 'Wakefield'])
    expect(r.env.protections).toHaveLength(3)
  })
  it('does not claim to mirror what "isn\'t replicated at all"', () => {
    const swap = r.env.protections.find((p) => p.kind === 'active-active')!, aix = r.env.partitions.filter((p) => p.osId === 'ibm-aix').map((p) => p.id)
    expect(aix).toHaveLength(30)
    expect(swap.scope.partitionIds!.length).toBeGreaterThan(0)
    expect(swap.scope.partitionIds!.filter((id) => aix.includes(id))).toEqual([])
    expect(said(r)).toMatch(/HyperSwap: everything at Leeds except 30 partitions, because the text says they are not replicated/)
  })
  it('keeps the service pack', () => expect(r.env.partitions.find((p) => p.osId === 'suse-sles')!.osVersion).toBe('15 SP4'))
  it('says once that thirty names were given', () => expect(said(r).match(/names? given here[^\n]*AIX/g)).toHaveLength(1))
  it('draws nothing that is only being talked about', () => { expect(r.env.sites.map((s) => s.name)).toEqual(['Leeds', 'Wakefield']); expect(r.env.software.map((s) => s.productId)).not.toContain('kubernetes') })
  it('reads the target from "the business wants one"', () => expect(r.env.workloads.find((w) => w.productId === 'sap-s4hana')!.rtoTargetMin).toBe(60))
})

describe('an asset list whose first column is the kind of machine', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`Asset\tMake\tModel\tSerial\tLocation\tQty\tNotes
Server\tIBM\tPower S1024\t78A1B2C\tMemphis\t1\t24 cores, 1TB, prod IBM i + 2 VIOS
Server\tIBM\tS1022\t78A1B2D\tBoise\t1\tHA box
Storage\tIBM\tFlashSystem 7300\t78F0001\tMemphis\t1\t150 TB usable
Storage\tIBM\tFlashSystem 5300\t78F0002\tBoise\t1\t
SAN switch\tBrocade\tG720\t\tMemphis\t2\t
Server\tHPE\tDL380 Gen11\t\tMemphis\t5\tVMware 8
Firewall\tPalo Alto\tPA-3220\t\tMemphis\t2\tHA pair
UPS\tAPC\tSymmetra PX 40kW\t\tMemphis\t1\t

Assure MIMIX between Memphis and Boise, switch test last done Nov 2025. ERP is Infor LX on the Power box.
RPO 5 min / RTO 1 hour agreed with the board.`) })
  it('names machines by model, not "Server"', () => { expect(machines(r).map((x) => x.name)).toEqual(expect.arrayContaining(['S1024', 'S1022', 'FlashSystem 7300'])); expect(machines(r).filter((x) => /^(?:Server|Storage|SAN switch)\b/i.test(x.name))).toEqual([]) })
  it('does not give a 40 kW UPS the facts of a 100 kW one', () => { const ups = r.env.devices.find((x) => /Symmetra/.test(`${x.name} ${x.label}`))!; expect([ups.productId, ups.category]).toEqual([undefined, 'power']); expect(r.env.sites[0]!.ups).toBe(true) })
  it('says in the review what the notes column gave', () => expect(r.understood.find((u) => /S1024/.test(u.text))!.as).toMatch(/IBM i on S1024\. 2 Virtual I\/O Servers on S1024/))
  it('reads the notes column', () => {
    const p = with_(r, 'ibm-power-s1024')[0]!, on = r.env.partitions.filter((x) => x.deviceId === p.id)
    expect(p.config).toMatchObject({ coresInstalled: 24, memoryGB: 1024, serial: '78A1B2C' })
    expect(on.map((x) => x.osId).sort()).toEqual(['ibm-i', 'ibm-vios', 'ibm-vios'])
    expect(r.env.software.filter((x) => x.productId === 'vmware-vsphere')).toHaveLength(5)
  })
  it('takes the site that receives the copies as the recovery site, and says it assumed so', () => {
    expect(r.env.sites.map((s) => [s.name, s.role])).toEqual([['Memphis', 'production'], ['Boise', 'dr']])
    expect(said(r)).toMatch(/Boise: recovery site, because/)
    expect(r.env.protections[0]).toMatchObject({ kind: 'logical-replication', lastTested: '2025-11' })
    expect([name(r, r.env.protections[0]!.fromDeviceId), name(r, r.env.protections[0]!.toDeviceId)]).toEqual(['S1024', 'S1022'])
  })
})

describe('short notes from a credit union', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`Customer is Oakhurst Credit Union. Single site in Boulder.
They've got an old iSeries, think it's an 8203-E4A, running V7R1. Core banking app is Symitar on AIX 7.1 on a p740.
EMC VNX5400 for storage.
no SAN switches, everything direct attached
Backups to LTO5 tape. Tapes sit in the server room.
No DR plan. Auditor flagged it.
Virtual servers on 2 Cisco UCS C220s w/ Hyper-V
Budget for new hardware in Q3. Interested in cloud DR with IBM or Azure
UPS is 10 years old, no generator`) })
  it('has one site, called Boulder', () => { expect(r.env.name).toBe('Oakhurst Credit Union'); expect(r.env.sites.map((s) => [s.name, s.ups, s.generator])).toEqual([['Boulder', true, false]]) })
  it('keeps the two Power servers apart', () => {
    const power = machines(r).filter((x) => /8203|740/.test(`${x.name} ${x.config.machineType}`))
    expect(power.map((x) => x.config.machineType ?? x.name).sort()).toEqual(['8203-E4A', 'p740'])
    expect(new Set(r.env.partitions.filter((p) => /^ibm-(?:i|aix)$/.test(p.osId ?? '')).map((p) => p.deviceId)).size).toBe(2)
    expect(r.questions.join('\n')).toMatch(/8203-E4A/)
  })
  it('draws an array it does not know', () => expect(machines(r).find((x) => x.label === 'EMC VNX5400')).toMatchObject({ category: 'storage-array' }))
  it('knows that machines running Hyper-V are servers', () => { const c = machines(r).filter((x) => /C220/.test(x.name)); expect(c.map((x) => real.product(x.productId)?.category ?? x.category)).toEqual(['server', 'server']); expect(r.env.software.filter((s) => /hyper-v/.test(s.productId ?? '')).every((s) => s.on.kind === 'device')).toBe(true) })
  it('does not find a machine in "server room"', () => expect(r.understood.find((u) => /server room/.test(u.text))!.as).not.toMatch(/Power/))
  it('takes "everything direct attached" as said, and does not ask it again', () => { expect(said(r)).toMatch(/connected directly to EMC VNX5400, because the text says so/); expect(r.questions.join('\n')).not.toMatch(/reach the storage/) })
  it('keeps the tape generation', () => { expect(machines(r).find((x) => x.category === 'tape-library')!.config.notes).toBe('LTO-5'); expect(r.questions.join('\n')).not.toMatch(/which LTO/) })
  it('draws no switch, second site or cloud', () => expect(r.env.devices.filter((x) => /san-switch|cloud/.test(real.product(x.productId)?.category ?? x.category ?? ''))).toEqual([]))
})

describe('the paste the coordinator tried', () => {
  it('reads the same with the real catalog', () => {
    const r = read(readFileSync(new URL('./import-notes.test.ts', import.meta.url), 'utf8').split('const harlow = `')[1]!.split('`')[0]!)
    expect(r.env.sites.map((s) => s.name)).toEqual(['Columbus', 'Dayton', 'Azure'])
    expect(r.unread.map((u) => u.text)).toEqual(['Office 365 and some web apps'])
    expect(r.env.devices.filter((x) => x.productId === 'cisco-nexus-9300')).toHaveLength(1) // the family is known, the model is not
  })
})
