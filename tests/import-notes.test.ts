import { describe, expect, it } from 'vitest'
import { machines, models, named, read, said, siteOf } from './import-catalog'

describe('notes: what is there', () => {
  it.each<[string, string[]]>([
    ['Two S1022s in production, one S914 at DR', ['ibm-power-s1022', 'ibm-power-s1022', 'ibm-power-s914']],
    ['One S1022s runs everything', ['ibm-power-s1022s']],
    ['pair of SAN24B-6 switches and a FlashSystem 5200', ['ibm-flashsystem-5200', 'ibm-san24b-6', 'ibm-san24b-6']],
    ['Three Dell R760 servers', ['dell-poweredge-r760', 'dell-poweredge-r760', 'dell-poweredge-r760']],
    ['Fortinet 600F firewalls pair', ['fortinet-fortigate-600f', 'fortinet-fortigate-600f']],
    ['FS5200, S922 and a TS4300', ['ibm-flashsystem-5200', 'ibm-power-s922', 'ibm-ts4300']],
    ['The server is a 9009-41A', ['ibm-power-s914']],
    // planned, past and ruled out
    ['There is no DR.', []],
    ['Nothing replicates. We do not test.', []],
    ['Looking at PowerVS for DR next year', []],
    ['Thinking about FlashSystem 7300 to replace the V7000', ['ibm-storwize-v7000']],
    ['They used to have a DS8870, it was replaced last year by a FlashSystem 9500', ['ibm-flashsystem-9500']],
    ['No tape library any more. The TS4300 was scrapped in 2023.', []],
    ['We do not have a FlashSystem', []],
    ['Quote sent for two S1022s, no decision yet. Today it is one S814.', ['ibm-power-s814']],
    ['The S814 might still be in the rack, nobody is sure', []],
    ['Wants to move from the S914 to an S1022 next year', ['ibm-power-s914']],
  ])('%s', (text, want) => { expect(models(read(text))).toEqual(want) })

  it.each(['There is no DR.', 'Nothing replicates', 'We do not replicate', 'No replication to the second site', 'Considering MIMIX for next year', 'We used to run MIMIX', 'No backups of the S814', 'They have looked at Global Mirror but never bought it'])('never draws a copy from "%s"', (text) => {
    expect(read(`One S924 and a V5030.\n${text}`).env.protections).toEqual([])
  })

  it('uses what was ruled out in the questions', () => {
    expect(read('One S924 running JDE.\nThere is no DR.').questions[0]).toMatch(/no recovery site today/i)
    const r = read('One S924 with a TS4300. Backups go to tape every night. We have never tested a restore.')
    expect(r.env.protections.map((p) => p.lastTested)).toEqual(['never'])
  })

  it('reads configuration', () => {
    const r = read('JDE 9.2 on IBM i 7.4 TR8 runs on the S924, 8 cores active of 16, 1TB\nFlashSystem 5200, 60TB usable 85% full')
    expect(machines(r).find((x) => x.productId === 'ibm-power-s924')!.config).toMatchObject({ coresInstalled: 16, coresActive: 8, memoryGB: 1024 })
    expect(machines(r).find((x) => x.productId === 'ibm-flashsystem-5200')!.config).toMatchObject({ usableTB: 60, usedTB: 51 })
    expect(r.env.partitions[0]).toMatchObject({ osId: 'ibm-i', osVersion: '7.4 TR8' })
    expect(r.env.workloads[0]).toMatchObject({ productId: 'jde-enterpriseone' })
  })

  it('carries the site of a heading and the machine meant by "it"', () => {
    const r = read('Production - Columbus\nS924\nIt has 8 cores and 512GB of memory.\n\nDR - Dayton\nS814\n')
    const [a, b] = ['ibm-power-s924', 'ibm-power-s814'].map((id) => machines(r).find((x) => x.productId === id)!)
    expect([siteOf(r, a!).name, siteOf(r, a!).role, siteOf(r, b!).name, siteOf(r, b!).role]).toEqual(['Columbus', 'production', 'Dayton', 'dr'])
    expect(a!.config).toMatchObject({ coresInstalled: 8, memoryGB: 512 })
  })

  it('puts one array at each end of a mirror between two sites', () => {
    const r = read('Production S1022 at Reading. DR S914 at Slough, 40 km dark fiber. Global Mirror between the arrays, about 5 minutes behind')
    const p = r.env.protections[0]!, end = (id?: string) => siteOf(r, r.env.devices.find((x) => x.id === id)!).name
    expect([p.kind, p.rpoMin, end(p.fromDeviceId), end(p.toDeviceId)]).toEqual(['async-mirror', 5, 'Reading', 'Slough'])
    expect(r.env.sites.find((s) => s.name === 'Slough')!.distanceKm).toBe(40)
  })

  it('follows a database copy to the partition it names', () => {
    const r = read('AIX 7.2 TL5 LPAR called ORAPRD with Oracle 19c, Data Guard to ORADR at the second site'), at = (n: string) => r.env.partitions.find((p) => p.name === n)!
    expect(r.env.protections[0]).toMatchObject({ kind: 'db-replication', fromDeviceId: at('ORAPRD').deviceId, toDeviceId: at('ORADR').deviceId })
    expect(at('ORAPRD').deviceId).not.toBe(at('ORADR').deviceId)
    expect(at('ORADR').osId).toBe('ibm-aix')
  })

  it('leaves one switch, one VIOS and one site at one, and asks', () => {
    const r = read('S922 with LPAR PRODI on IBM i 7.4, NPIV, one VIOS. FlashSystem 5200 behind one SAN24B-6.')
    expect(r.env.partitions.filter((p) => p.kind === 'vios')).toHaveLength(1)
    expect(r.env.devices.filter((x) => x.productId === 'ibm-san24b-6')).toHaveLength(1)
    expect(r.env.sites).toHaveLength(1)
    expect(new Set(r.env.links.filter((l) => l.purpose === 'san').map((l) => l.fabric))).toEqual(new Set(['A']))
    expect(r.env.protections).toEqual([])
    expect(r.questions.join('\n')).toMatch(/only storage switch/)
  })

  it('asks five to ten different questions', () => {
    for (const t of ['', 'S924', 'S924 at Columbus running JDE, FlashSystem 5200, nightly backup to TS4300']) { const q = read(t).questions; expect(q.length).toBeGreaterThanOrEqual(5); expect(q.length).toBeLessThanOrEqual(10); expect(new Set(q).size).toBe(q.length) }
  })
})

describe('notes: things the library does not hold', () => {
  it('keeps the client\'s words and adds nothing', () => {
    const r = read('Zorblax 9000 array, 20 TB'), x = machines(r)[0]!
    expect(machines(r)).toHaveLength(1)
    expect(x).toMatchObject({ label: 'Zorblax 9000 array', category: 'storage-array', config: { usableTB: 20 } })
    expect(x.productId).toBeUndefined()
  })
  it('does not pass one generation off as another', () => { expect(models(read('3x ESXi hosts, HPE DL380 Gen10'))).toEqual(Array(3).fill('? HPE DL380 Gen10')) })
})

describe('notes: noise and odd names', () => {
  const mail = 'Hi team,\n\nGreat to meet you all last week. The weather was lovely and the lunch was even better.\n\nBest regards,\nJo Smith\nAccount Executive\n+1 555 0100\njo@example.com\n'
  it('invents nothing from an e-mail, and lists what it did not use', () => {
    const r = read(mail)
    expect([r.env.devices, r.env.partitions, r.env.links, r.env.protections, r.env.workloads, r.env.software]).toEqual([[], [], [], [], [], []])
    expect(r.unread.map((u) => u.text).join()).toContain('Great to meet you all')
    expect(r.unread.map((u) => u.text).join()).not.toMatch(/Jo Smith|555|Best regards/)
  })
  it('finds nothing in ordinary English', () => {
    expect(machines(read('The enterprise has a new director who will power the business forward. Please connect with the core team, share the flash report and store it on the shared drive. It was a quantum leap for all of us in the west.'))).toEqual([])
  })
  it('gives two machines with one name different ids, and links each of them', () => {
    const r = read('We have a server called APP1 and another server called APP1. Both are Dell R760.\nCore is a Catalyst 9500'), apps = r.env.devices.filter((x) => x.name === 'APP1')
    expect(apps).toHaveLength(2)
    expect(new Set(apps.map((x) => x.id)).size).toBe(2)
    for (const x of apps) expect(r.env.links.filter((l) => l.a === x.id || l.b === x.id)).toHaveLength(1)
  })
  it('copes with odd characters, tabs, bullets and Windows line ends', () => {
    const r = read('\u2022\tS924 \u2013 PROD\u2122 \u201cmain\u201d\r\n* FlashSystem 5200\r\n\r\n-- \r\n\u00c5ngstr\u00f6m <b>&amp;</b> \u{1F600}\r\n')
    expect(models(r)).toEqual(['ibm-flashsystem-5200', 'ibm-power-s924'])
    for (const x of r.env.devices) expect(x.id).toMatch(/^[a-z0-9-]+$/)
  })
  it('gives the same answer twice', () => { expect(read(mail + 'S924, V7000')).toEqual(read(mail + 'S924, V7000')) })
})

/** Pasted into the built application by the coordinator. Each block below was misread once. */
const harlow = `Client: Harlow Foods, 3 sites
Columbus OH main data center - 2 x Power S924 (9009-42A), 12 cores each, 1TB memory. Prod LPAR HARPROD IBM i 7.3 running JD Edwards 9.1, HARDEV is dev on IBM i 7.4
Storage is a FlashSystem 5035 with 80TB usable, 61TB used, attached over two SAN24B-6 switches
AIX 7.2 LPAR for Oracle 19c, 4 cores 128GB
6 Dell R740 running VMware 7.0 for Windows stuff, 90 VMs, on a NetApp FAS2750
Nightly backup to TS4300 LTO-8, tapes go offsite to Iron Mountain weekly
DR is in Dayton 70 miles away: an old S814 and a V5000. We replicate with MIMIX, about 15 min behind. Never tested a full failover.
Cisco Nexus 9300 core, Fortinet 600F firewalls pair
They also have Azure for Office 365 and some web apps, ExpressRoute 1Gb
Kris is worried about ransomware, wants RPO 15 min RTO 4 hours for JDE`

describe('notes: six things once misread', () => {
  const r = read(harlow), id = (n: string) => named(r, n)!.id, cable = (a: string, b: string) => r.env.links.filter((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))

  it('1. does not take a distance into the name of a site', () => {
    expect(r.env.sites.find((s) => s.role === 'dr')).toMatchObject({ name: 'Dayton', distanceKm: 113 })
    for (const [t, name] of [['DR is in Dayton 70 miles away', 'Dayton'], ['DR site in Slough 25 minutes away', 'Slough'], ['DR is at Reading 40 km from here', 'Reading'], ['DR is in Leeds 2 hours up the road', 'Leeds']] as const) expect(read(`S924\n${t}`).env.sites.find((s) => s.role === 'dr')!.name).toBe(name)
  })
  it('2. reads a place followed by its role as a site', () => {
    expect(r.env.sites.find((s) => s.role === 'production')).toMatchObject({ name: 'Columbus', role: 'production' })
    expect(read('Austin TX primary site - S1022').env.sites.map((s) => [s.name, s.role])).toEqual([['Austin', 'production']])
    expect(read('Main site S1022\nLeeds backup data centre: S914').env.sites.map((s) => s.name)).toContain('Leeds')
  })
  it('3. gives figures after a bracketed machine type to every machine counted', () => {
    const both = r.env.devices.filter((x) => x.productId === 'ibm-power-s924')
    expect(both.map((x) => x.config)).toEqual(Array(2).fill({ coresInstalled: 12, memoryGB: 1024, machineType: '9009-42A' }))
    expect(models(read('3 x S1022 (type 9105-22A) with 16 cores each'))).toHaveLength(3)
  })
  it('4. links the cloud, and says which part of a line was not used', () => {
    const azure = r.env.sites.find((s) => s.providerId === 'azure')!, l = r.env.links.filter((x) => x.purpose === 'cloud')
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ speedGb: 1, kind: 'wan' })
    expect(l[0]!.distanceKm).toBeUndefined()
    expect(r.env.devices.filter((x) => x.siteId === azure.id).map((x) => x.id)).toEqual([l[0]!.b])
    expect(r.unread).toEqual([{ line: 9, text: 'Office 365 and some web apps' }])
    expect(r.understood.find((u) => u.line === 9)!.as).toContain('Not used: "Office 365 and some web apps"')
    // the link to the recovery site was not described, so it carries no speed
    expect(r.env.links.find((x) => x.purpose === 'replication')!.speedGb).toBeUndefined()
    // the rest of the notes led somewhere
    expect(r.env.software.map((s) => `${s.productId} ${s.version}`)).toEqual(expect.arrayContaining(['vmware-vsphere 7.0', 'oracle-database 19c', 'jde-enterpriseone 9.1']))
    expect(r.questions.join('\n')).toMatch(/3 sites, but only 2 are described/)
    expect(r.env.notes).toMatch(/90 VMs/)
  })
  it('5. cables the tape to the machine that writes it', () => {
    const p = r.env.protections.find((x) => x.kind === 'backup-tape')!
    expect(r.env.partitions.find((x) => x.name === 'HARPROD')!.deviceId).toBe(p.fromDeviceId)
    expect(p.toDeviceId).toBe(id('TS4300'))
    expect(r.env.devices.filter((x) => x.label === 'Dell R740').flatMap((x) => cable(x.id, id('TS4300')))).toEqual([])
    expect(said(r)).toMatch(/written from Power S924 1, because no backup server is named, and IBM i production runs there/)
    const flat = read('Three Dell R760 with Windows Server 2022\nOne S914, IBM i 7.4 LPAR PRODI running JDE\nNightly backup to a TS4300'), t = flat.env.protections[0]!
    const wire = flat.env.links.filter((x) => x.purpose === 'backup')
    expect(flat.env.devices.find((x) => x.id === t.fromDeviceId)!.productId).toBe('ibm-power-s914')
    expect(wire.map((x) => [x.a, x.b].sort())).toEqual([[t.fromDeviceId, t.toDeviceId].sort()])
  })
  it('6. says how VMware reaches a file array, and asks', () => {
    const vm = r.env.partitions.find((x) => x.kind === 'vm')!, fas = id('FAS2750')
    expect(vm.storage).toMatchObject([{ deviceId: fas, via: 'nfs' }])
    expect(said(r)).toMatch(/reaches FAS2750 over the network \(NFS\), because the text does not say how/)
    expect(r.questions.join('\n')).toMatch(/How do the VMware hosts reach FAS2750/)
    expect(r.env.links.filter((l) => l.a === fas || l.b === fas).map((l) => l.kind)).toEqual(['eth'])
    // when the notes say, nothing is assumed
    const fc = read('Two Dell R760 running VMware with Windows VMs on a NetApp FAS2750 over Fibre Channel, two SAN24B-6 switches')
    expect(fc.env.partitions[0]!.storage[0]!.via).toBe('fc')
    expect(said(fc)).not.toMatch(/reaches FAS2750/)
  })
  it('does not count the 2 in "AIX 7.2 LPAR"', () => { expect(r.env.notes).not.toMatch(/AIX/) })
})

describe('notes: tapes leaving the building', () => {
  it.each<[string, number | undefined, number | undefined]>([ // [text, how often tapes leave, how often backups run]
    ['Nightly backup to TS4300 LTO-8, tapes go offsite to Iron Mountain weekly', 10080, 1440],
    ['Nightly saves to a TS4300. The tapes leave the building every morning.', 1440, 1440],
    ['Weekly full to LTO-8 tape, offsite daily', 1440, 10080],
    ['Backup to TS4300 every night, offsite nightly', 1440, 1440],
    ['Backups nightly to tape. Tapes offsite monthly.', 43200, 1440],
    ['Nightly backup to a TS4300 and every Friday the tapes go to the bank vault', 10080, 1440],
    ['Tapes: nightly, sent off site twice a week, kept 30 days', 5040, 1440],
    ['BRMS full save every night to a TS4300, tapes collected by courier on Mondays', 10080, 1440],
    ['Nightly backup to a TS4300. Tapes go offsite with a courier.', undefined, 1440],
  ])('%s', (text, away, every) => {
    const r = read(`S914\n${text}`), p = r.env.protections.find((x) => x.kind === 'backup-tape')!
    expect([p.offline, p.offsiteEveryMin, p.everyMin]).toEqual([true, away, every])
    expect(r.questions.some((q) => /How often do the tapes leave/.test(q))).toBe(away === undefined)
  })
  it.each(['Nightly backup to a TS4300. The tapes stay in the library.', 'Nightly backup to tape. Tapes are not taken offsite.'])('%s', (text) => {
    expect(read(`S914\n${text}`).env.protections[0]).toMatchObject({ offline: false })
    expect(read(`S914\n${text}`).env.protections[0]!.offsiteEveryMin).toBeUndefined()
  })
})
