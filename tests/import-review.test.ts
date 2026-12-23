import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { aiPrompt, importJson, type ImportResult } from '@/import'
import { SAMPLES } from '@/samples'
import type { Device } from '@/model/environment'
import { machines, read as readWith, said, siteOf } from './import-catalog'

/** What an IBM architect found wrong in the finished picture, and what must hold so that it stays right. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const read = (t: string) => readWith(t, real)
const sample = (id: string) => read(SAMPLES.find((s) => s.id === id)!.text)
const named = (r: ImportResult, name: string) => r.env.devices.find((x) => x.name === name)!
const kind = (x: Device) => real.product(x.productId)?.category ?? x.category
const prot = (r: ImportResult, k: string) => r.env.protections.filter((p) => p.kind === k)
const linksOf = (r: ImportResult, x: Device) => r.env.links.filter((l) => l.a === x.id || l.b === x.id)
const other = (r: ImportResult, x: Device, l: { a: string; b: string }) => r.env.devices.find((y) => y.id === (l.a === x.id ? l.b : l.a))!

describe('synchronous means nothing is lost', () => {
  it.each([
    ['HANA system replication from hana1 to hana2, synchronous, with automatic takeover', 'db-replication', 0, true],
    ['HSR hana1 to hana2 in sync mode', 'db-replication', 0, false],
    ['HANA system replication from hana1 to hana2. It is synchronous. Takeover is automatic.', 'db-replication', 0, true],
    ['HANA system replication hana1 to hana2, async', 'db-replication', undefined, false],
    ['HANA system replication hana1 to hana2, no automatic takeover', 'db-replication', undefined, false],
    ['HANA system replication hana1 to hana2, asynchronous, about 5 minutes behind', 'db-replication', 5, false],
    ['Metro Mirror from the FlashSystem 9500 to Dayton', 'sync-mirror', 0, false],
    ['HyperSwap between Columbus and Dayton', 'active-active', 0, false],
    ['The FlashSystem 9500 replicates to Dayton, and the replication is synchronous', 'sync-mirror', 0, false],
    ['Global Mirror from the FlashSystem 9500 to Dayton', 'async-mirror', undefined, false],
  ] as const)('%s', (line, k, rpo, auto) => {
    const r = read(`Columbus is production, Dayton is DR.\nPower S1024 and FlashSystem 9500 in Columbus. Power S1022 and FlashSystem 9500 in Dayton.\nLPARs on the S1024: hana1, hana2, both SLES 15 with SAP HANA.\n${line}`), p = prot(r, k)[0]!
    expect([p?.rpoMin, !!p?.automated]).toEqual([rpo, auto])
    expect(p.assumed.map((a) => a.field)).not.toContain('rpoMin')
  })
})

describe('every machine is cabled to every core switch', () => {
  it.each(['distributor', 'hospital', 'manufacturer', 'bank', 'freight'])('%s', (id) => {
    const r = sample(id)
    for (const s of r.env.sites.filter((x) => x.kind !== 'cloud')) {
      const here = r.env.devices.filter((x) => x.siteId === s.id), cores = here.filter((x) => kind(x) === 'lan-switch' && /core|nexus|catalyst|7050|LAN/i.test(`${x.name} ${x.role}`))
      if (cores.length < 2) continue
      for (const x of here.filter((y) => /^(?:server|mainframe|firewall|router|load-balancer|backup-appliance|management-console)$/.test(kind(y) ?? ''))) {
        const to = linksOf(r, x).filter((l) => cores.includes(other(r, x, l)))
        expect([x.name, new Set(to.map((l) => other(r, x, l).id)).size]).toEqual([x.name, cores.length])
        for (const l of to) expect([x.name, l.assumed.length]).toEqual([x.name, 1])
      }
    }
  })
  it('gives storage on the network a way in through both switches, and says it is a guess', () => {
    const r = sample('freight'), l = linksOf(r, named(r, 'FlashArray//X70'))
    expect(l.map((x) => other(r, named(r, 'FlashArray//X70'), x).name).sort()).toEqual(['Nexus 93180YC-FX3 1', 'Nexus 93180YC-FX3 2'])
    for (const x of l) { expect(x.assumed[0]!.why).toMatch(/does not describe/); expect(x.speedGb).toBe(25) }
  })
  it('says it once for each machine, however many cables', () => expect(said(sample('freight')).match(/on the network through Nexus/g)).toHaveLength(1))
  it('still leaves one switch at one', () => {
    const r = read('Single site in Toledo. Two Dell R760 with ESXi 8, a FortiGate 100F and one Nexus 5672UP.')
    expect(machines(r).filter((x) => kind(x) === 'lan-switch')).toHaveLength(1)
    expect(linksOf(r, machines(r).find((x) => kind(x) === 'firewall')!)).toHaveLength(1)
  })
  it('marks both SAN cables of a server as a guess', () => {
    const r = sample('manufacturer'), x = named(r, 'TOR-S1024-1')
    for (const l of linksOf(r, x).filter((y) => y.kind === 'fc')) expect(l.assumed).toHaveLength(1)
  })
})

describe('a tape drive belongs to the server it is described with', () => {
  let r: ImportResult
  beforeAll(() => { r = sample('freight') })
  it('is cabled to the Power server, not to a VMware host', () => { const t = r.env.devices.find((x) => x.label === 'Tape drive')!; expect(linksOf(r, t).map((l) => other(r, t, l).name)).toEqual(['Power S814']); expect(t.config.notes).toBe('LTO-6') })
  it('is a weekly backup of that server, with no restore ever tested', () => {
    const p = prot(r, 'backup-tape')[0]!, ibmi = r.env.partitions.find((x) => x.osId === 'ibm-i')!
    expect(p).toMatchObject({ everyMin: 10080, lastTested: 'never', fromDeviceId: named(r, 'Power S814').id })
    expect(p.scope.partitionIds).toEqual([ibmi.id])
    expect(r.questions.join('\n')).not.toMatch(/No backup is described/)
    expect(r.questions.join('\n')).toMatch(/What is saved to the tape/)
  })
  it('prefers the server running IBM i when the notes put the drive nowhere', () => {
    const x = read('One site in Akron.\nThree Dell R760 hosts run VMware.\nA Power S914 runs IBM i 7.4 on internal disks.\n\nBackup\nWe have an LTO-8 tape drive. Nightly backups go to tape.'), t = x.env.devices.find((y) => kind(y) === 'tape-library')!
    expect(linksOf(x, t).map((l) => other(x, t, l).name)).toEqual(['Power S914'])
    expect(prot(x, 'backup-tape')[0]!.lastTested).toBeUndefined()
  })
  it('asks once where the old tapes go', () => expect(r.questions.filter((q) => /tapes? (?:go|leave)/i.test(q))).toHaveLength(1))
  it('keeps the words about the fibre between the sites, and guesses only what it is plugged into', () => { const l = r.env.links.find((x) => x.kind === 'dark-fibre')!; expect(l.origin).toMatch(/fib/i); expect(l.assumed.map((a) => a.why)).toEqual(['the text does not say what it is plugged into']) })
  it('gives a drive named with a Dell server to that server', () => {
    const x = read('One site in Akron.\nA Power S914 runs IBM i 7.4.\nA Dell R760 with one LTO-9 tape drive is the backup server.'), t = x.env.devices.find((y) => kind(y) === 'tape-library')!
    expect(linksOf(x, t).map((l) => other(x, t, l).name)).toEqual(['R760'])
  })
})

describe('copies of virtual machines are not copies of a database', () => {
  const base = 'Oslo is production, Bergen is DR.\nThree Dell R760 with ESXi 8 and a FlashArray X70 in Oslo.\nOne Dell R660 with ESXi 8 and a PowerStore 1200T in Bergen.\nVMs on the R760: sql01 (Windows Server 2022), app01 (Windows Server 2022).\nVMs on the R660: dc09 (Windows Server 2022).\n'
  it.each([
    ['vSphere Replication to Bergen, RPO 15 minutes', 'vSphere Replication', false], ['Zerto replicates the VMs to Bergen, RPO 15 minutes', 'Zerto', false], ['RecoverPoint to Bergen, RPO 15 minutes', 'RecoverPoint', false],
    ['VMware Site Recovery Manager with vSphere Replication to Bergen, RPO 15 minutes', 'vSphere Replication', true], ['Veeam replication of the VMs to Bergen, RPO 15 minutes', 'Veeam replication', false],
  ] as const)('%s', (line, name, auto) => {
    const r = read(base + line), p = r.env.protections[0]!
    expect(r.env.protections).toHaveLength(1)
    expect({ ...p, automated: !!p?.automated }).toMatchObject({ kind: 'async-mirror', name, rpoMin: 15, automated: auto })
    expect([p.fromDeviceId, p.toDeviceId].map((id) => kind(r.env.devices.find((x) => x.id === id)!))).toEqual(['storage-array', 'storage-array'])
    expect(p.scope.partitionIds).not.toContain(r.env.partitions.find((x) => x.name === 'dc09')!.id)
  })
  it('asks what copies the data when only Site Recovery Manager is named', () => {
    const r = read(`${base}SRM fails over to Bergen`), p = r.env.protections[0]!
    expect(p).toMatchObject({ kind: 'async-mirror', automated: true })
    expect(r.questions.join('\n')).toMatch(/What copies the data for Site Recovery Manager/)
  })
  it('lets Site Recovery Manager start the copy described on another line', () => {
    const r = read(`${base}SRM fails over to Bergen\nThe FlashArray replicates to the PowerStore asynchronously`)
    expect(r.env.protections.map((p) => [p.kind, p.automated])).toEqual([['async-mirror', true]])
    expect(r.questions.join('\n')).not.toMatch(/What copies the data/)
  })
  it('sends the backups of a backup system to the second site, not the servers', () => {
    const r = read(`${base}Veeam backs up to a Data Domain in Oslo nightly, which replicates to Bergen`)
    expect(r.env.protections.map((p) => p.kind)).toEqual(['backup-disk', 'backup-disk'])
    expect(r.env.protections[1]).toMatchObject({ toSiteId: r.env.sites.find((s) => s.name === 'Bergen')!.id })
  })
  it('freight names the technique and leaves the domain controller alone', () => {
    const r = sample('freight'), p = r.env.protections.find((x) => x.name === 'vSphere Replication')!
    expect([p.kind, r.env.devices.find((x) => x.id === p.fromDeviceId)!.name, r.env.devices.find((x) => x.id === p.toDeviceId)!.name]).toEqual(['async-mirror', 'FlashArray//X70', 'PowerStore 1200T'])
    expect(said(r)).toMatch(/vSphere Replication: [^\n]*disks/)
  })
})

describe('cartridges do not travel to a cloud', () => {
  it('manufacturer: tapes go to a store away from the building', () => {
    const r = sample('manufacturer'), p = prot(r, 'backup-tape')[0]!, cloud = r.env.sites.filter((s) => s.kind === 'cloud').map((s) => s.id)
    expect(cloud).toHaveLength(1)
    expect(p).toMatchObject({ offline: true, offsiteEveryMin: 10080 })
    expect(p.toSiteId).toBeUndefined()
    expect(said(r)).toMatch(/off-site store/)
  })
  it.each(['TS4300 tape library, nightly backups to tape, tapes go off site weekly', 'Nightly backups go to tape and off site to the DR site every week'])('%s', (line) => {
    const r = read(`Production is in Reno. DR is in PowerVS in Dallas.\nPower S1022 in Reno.\n${line}`), p = prot(r, 'backup-tape')[0]!
    expect(p.toSiteId).toBeUndefined()
    expect(siteOf(r, r.env.devices.find((x) => kind(x) === 'tape-library')!).kind).toBe('own')
  })
  it('puts it right in an answer from an assistant', () => {
    const r = importJson(JSON.stringify({ schema: 1, name: 'X', sites: [{ id: 'a', name: 'Reno', role: 'production' }, { id: 'c', name: 'PowerVS', role: 'dr', kind: 'cloud' }], devices: [{ id: 't', name: 'Tape', siteId: 'a', label: 'TS4300', category: 'tape-library' }], protections: [{ id: 'p', name: 'Tape', kind: 'backup-tape', toDeviceId: 't', toSiteId: 'c' }] }))
    expect(r.env.protections[0]!.toSiteId).toBeUndefined()
    expect(said(r)).toMatch(/cannot be sent to a cloud/)
  })
})

describe('how long the last test took', () => {
  it('goes on the same copies as its date', () => {
    const r = sample('manufacturer')
    expect(r.env.protections.filter((p) => p.lastTested).map((p) => [p.lastTested, p.testTookMin])).toEqual([['2026-10', 95]])
    expect(r.env.sites.find((s) => s.id === r.env.protections.find((p) => p.lastTested)!.toSiteId)!.kind).toBe('cloud')
  })
  it.each([['DR test in October 2026 passed in 95 minutes', 95], ['Last DR test was March 2026. It took 6 hours.', 360], ['Last DR test was March 2026', undefined], ['DR has never been tested', undefined]])('%s', (line, took) => {
    const r = read(`Reno is production, Sparks is DR.\nPower S1022 and FlashSystem 7300 in Reno, FlashSystem 7300 in Sparks.\nGlobal Mirror to Sparks.\n${line}`)
    expect(prot(r, 'async-mirror')[0]!.testTookMin).toBe(took)
  })
  it('is described to an assistant', () => expect(aiPrompt('x')).toMatch(/testTookMin is how long/))
})

describe('models in the wider catalog', () => {
  it.each([
    ['IBM Power S924', 'ibm-power-s924'], ['R740', 'dell-poweredge-r740'], ['R740s', 'dell-poweredge-r740'], ['Dell R740xd', 'dell-poweredge-r740'], ['DL380 Gen10', 'hpe-proliant-dl380-gen10'], ['HPE DL380 G10', 'hpe-proliant-dl380-gen10'], ['HPE DL380 Gen10 Plus', 'hpe-proliant-dl380-gen10-plus'], ['UCS C240 M5', 'cisco-ucs-c240-m5'], ['Cisco C240 M5SX', 'cisco-ucs-c240-m5'],
    ['Catalyst 9300', 'cisco-catalyst-9300'], ['Cisco Catalyst 9300-48P', 'cisco-catalyst-9300'], ['C9300-48T-A', 'cisco-catalyst-9300'], ['Nexus 5600', 'cisco-nexus-5600'], ['Nexus 5672UP', 'cisco-nexus-5600'], ['FortiGate 100F', 'fortinet-fortigate-100f'], ['Fortinet FG-100F', 'fortinet-fortigate-100f'], ['PA-3220', 'palo-alto-pa-3200'], ['Palo Alto 3250', 'palo-alto-pa-3200'],
  ])('%s, in a sentence and in a list', (words, id) => {
    for (const t of [`We have two ${words} at the main site.`, `- 2 x ${words}`, `Name,Model,Location\nalpha,${words},Reno\nbravo,${words},Reno`]) expect([t, ...machines(read(t)).map((x) => x.productId)]).toEqual([t, id, id])
  })
  it.each([['DL380 Gen8', 'server'], ['UCS C240 M6', 'server'], ['Dell R7515', 'server'], ['R7515', 'server'], ['PA-850', 'firewall'], ['FortiGate 60F', 'firewall'], ['Catalyst 9200', 'lan-switch'], ['Nexus 5548UP', 'lan-switch']])('%s is not in the library, so it keeps its own name and gets no product', (words, category) => {
    for (const t of [`We have two ${words} at the main site.`, `Name,Model,Location\nalpha,${words},Reno\nbravo,${words},Reno`]) expect([t, ...machines(read(t)).map((x) => `${x.productId}|${x.label}|${x.category}`)]).toEqual([t, ...Array(2).fill(`undefined|${words}|${category}`)])
  })
  it('does not draw a chassis for every blade', () => {
    const r = read('Reno\n8 x Cisco UCS B200 M5 blades, ESXi 7'), x = machines(r)
    expect(x.map((y) => y.productId)).toEqual(['cisco-ucs-5108'])
    expect(x[0]!.config.notes).toMatch(/8 x UCS B200 M5/)
    expect(r.questions.join('\n')).toMatch(/How many chassis/)
    expect(machines(read('Name,Vendor,Model,Location\nesx1,Cisco,UCS B200 M5,Reno\nesx2,Cisco,UCS B200 M5,Reno')).map((y) => [y.productId, y.label])).toEqual(Array(2).fill([undefined, 'Cisco UCS B200 M5']))
  })
})

describe('notes typed in a hurry', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`spoke to Dana at Pinecrest Tool & Die this morning. notes:

theyve got one power 9 box, S914, 4 core, p05, 128 gig, internal nvme disks no san. ibm i 7.3. runs their ERP (Infor XA).
backups go to an RDX every nite, somebody swaps the cartridge and takes it home
used to have a second box in the other building but it died 2 yrs ago and nobody replaced it
no HA no DR. boss says they can live w/ a day of downtime but i dont think he's thought about it
windows side is 3 hyper-v hosts (dell r650) w/ a synology nas. veeam to the nas and copies to wasabi
wants a quote for power11 and maybe moving to skytap or powervs`) })
  it('names the client', () => expect(r.env.name).toBe('Pinecrest Tool & Die'))
  it('does not draw what they want a quote for', () => expect(machines(r).map((x) => x.name).sort()).toEqual(['S914', 'Synology NAS', 'r650 1', 'r650 2', 'r650 3']))
  it('reads a removable disk that goes home every night', () => { const p = r.env.protections.find((x) => /removable/i.test(x.name))!; expect(p).toMatchObject({ kind: 'backup-disk', everyMin: 1440, offline: true }); expect(p.scope.partitionIds).toEqual(r.env.partitions.filter((x) => x.osId === 'ibm-i').map((x) => x.id)); expect(r.questions.join('\n')).not.toMatch(/where are the copies written/) })
  it('leaves nothing important over', () => expect(r.unread.map((u) => u.text).filter((t) => !/used to have/.test(t))).toEqual([]))
})

describe('notes with a title, a mainframe and two sites', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`Meeting notes 12/9 – Calloway Regional Insurance

Mainframe
* z15 T02, 2 CPs + 1 zIIP, z/OS 2.4, running claims on CICS and Db2
* DS8910F, 120 TB, Metro Mirror to a second DS8910F in the Hartford data center
* TS7770 virtual tape at both sites, they replicate to each other

Distributed
* 12 HPE DL380 Gen10 Plus on VMware 8.0, Pure FlashArray X50, about 240 VMs
* Cohesity for the VMs, 35 days, replicates to Hartford. Not immutable as far as Renee knows.

Network
* Dual 10G DWDM between Springfield and Hartford, 38 km`) })
  it('names the client from a dated title', () => expect(r.env.name).toBe('Calloway Regional Insurance'))
  it('puts one array and one tape system at each site', () => expect(r.env.sites.map((s) => [s.name, s.role, r.env.devices.filter((x) => x.siteId === s.id && /^ibm-(?:ds|ts)/.test(x.productId ?? '')).length])).toEqual([['Springfield', 'production', 2], ['Hartford', 'dr', 2]]))
  it('copies the backups, and does not turn that into a copy of everything', () => {
    expect(r.env.protections.map((p) => p.name)).toEqual(['Metro Mirror', 'Virtual tape replication', 'Cohesity', 'Cohesity copy at Hartford'])
    expect(said(r)).not.toMatch(/Virtual tape replication: (?:everything|Storage)/)
  })
})

describe('a slide with the sites as headings', () => {
  let r: ImportResult
  beforeAll(() => { r = read(`Primary DC: Reno, NV
  Compute: 2 x Power S1022 (20 cores / 1 TB each) - AIX 7.3 TL1, Oracle 19c RAC for Kinaxis planning system;
           8 x Cisco UCS B200 M5 blades, ESXi 7
  Storage: IBM SVC (4 nodes) in front of FS7200 and an old V7000
  SAN: 2 x Cisco MDS 9148T
  Backup: Veeam + IBM Storage Protect -> TS4300 (LTO-8, 4 drives)
Secondary DC: Sparks, NV (12 miles)
  Compute: 1 x Power S922
  Storage: FS7200
  SAN: 1 x MDS 9148T
Replication: SVC stretched? They weren't sure. Data Guard for the Oracle DB
Cyber: Safeguarded Copy licensed but not configured
RTO/RPO: 4h / 15m for planning, everything else 24h/24h`) })
  it('puts the lines under each site at that site', () => expect(r.env.devices.filter((x) => siteOf(r, x).name === 'Sparks').map((x) => x.productId ?? x.label)).toEqual(['ibm-power-s922', 'ibm-flashsystem-7200', 'ibm-san48c-6', 'Network switch, not described']))
  it('does not claim a function that is licensed and not set up', () => expect(prot(r, 'immutable-snapshot')).toEqual([]))
  it('reads two pairs of targets', () => expect(r.env.workloads.find((w) => /Kinaxis/.test(w.name))).toMatchObject({ rtoTargetMin: 240, rpoTargetMin: 15 }))
  it('lets the machine that Veeam covers write the Veeam tapes', () => expect(kind(r.env.devices.find((x) => x.id === r.env.protections.find((p) => p.productId === 'veeam')!.fromDeviceId)!)).toBe('server'))
})

describe('a maker is not a model', () => {
  it('but a maker of software often is the software', () => { expect(sample('hospital').env.workloads.map((w) => w.name)).toEqual(['Clinical records', 'Lab and pharmacy']) })
  it.each([
    ['Core network is a pair of Arista 7050X3, Palo Alto PA-5400 firewalls', ['arista-7050x3', 'arista-7050x3', 'palo-alto-pa-5400', 'palo-alto-pa-5400']],
    ['a pair of Palo Alto PA-5410 in Columbus', ['palo-alto-pa-5400', 'palo-alto-pa-5400']],
    ['Palo Alto PA-3220 firewall', ['palo-alto-pa-3200']],
    ['2 Juniper EX4300 switches', [undefined, undefined]],
    ['one Palo Alto PA-850', [undefined]],
  ])('%s', (text, want) => { expect(read(text).env.devices.map((d) => d.productId)).toEqual(want) })
})
