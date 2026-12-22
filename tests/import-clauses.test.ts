import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { type ImportResult } from '@/import'
import { read as readWith } from './import-catalog'

/** What belongs to what inside one sentence, and what a sentence without a place or a machine is about. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const read = (t: string) => readWith(t, real)
const unread = (r: ImportResult) => r.unread.map((u) => u.text).join(' | ')
const short = (id?: string) => id?.replace(/^(?:ibm-power|dell-poweredge|microsoft|red-hat|ibm|hpe-proliant)-/, '') ?? '?'
const model = (r: ImportResult, id?: string) => short(r.env.devices.find((x) => x.id === id)?.productId)
const count = (xs: string[]) => { const n: Record<string, number> = {}; for (const x of xs) n[x] = (n[x] ?? 0) + 1; return n }
const machines = (r: ImportResult) => count(r.env.devices.filter((x) => x.productId || !/^Network switch, not/.test(x.label ?? '')).map((x) => short(x.productId)))
/** "sql-server 2016 on ? @r640": what runs, on which system, on which machine. */
const work = (r: ImportResult) => count(r.env.software.flatMap((s) => {
  const p = s.on.kind === 'partition' ? r.env.partitions.find((x) => s.on.kind === 'partition' && x.id === s.on.id) : undefined
  return p ? [`${short(s.productId)}${s.version ? ` ${s.version}` : ''} on ${short(p.osId)}${p.osVersion ? ` ${p.osVersion}` : ''} @${model(r, p.deviceId)}`] : []
}))
const systems = (r: ImportResult) => count(r.env.partitions.filter((p) => p.kind !== 'vios').map((p) => `${short(p.osId)}${p.osVersion ? ` ${p.osVersion}` : ''} @${model(r, p.deviceId)}`))
const copies = (r: ImportResult) => r.env.protections.map((p) => p.name)
const site = (r: ImportResult, id?: string) => r.env.sites.find((s) => s.id === id)?.name

describe('an application belongs to the clause it is in', () => {
  it('keeps the two databases the coordinator reported apart', () => {
    const r = read('Our SQL Server 2016 box runs on a R640 and we use PostgreSQL 14 on 3 Ubuntu 22.04 VMs')
    expect(work(r)).toEqual({ 'sql-server 2016 on ? @r640': 1, 'postgresql 14 on ubuntu-server 22.04 @r640': 3 })
    const vms = r.env.partitions.filter((p) => p.osId === 'ubuntu-server')
    for (const p of vms) { expect(p.name).toMatch(/^PostgreSQL \d$/); expect(p.kind).toBe('vm'); expect(p.assumed.map((a) => a.field)).toContain('device') }
    expect(r.questions.join(' ')).toMatch(/PostgreSQL/)
    expect(r.unread).toEqual([])
    expect(r.env.workloads.map((w) => w.members.length).sort()).toEqual([1, 3])
  })
  it.each<[string, Record<string, number>]>([
    ['SQL Server on 2 Windows 2019 VMs and PostgreSQL on 3 Ubuntu 22.04 VMs, all on 2 Dell R640', { 'sql-server on windows-server 2019 @r640': 2, 'postgresql on ubuntu-server 22.04 @r640': 3 }],
    ['RHEL 9 running Oracle 19c, AIX 7.3 running Db2 on an S1022', { 'oracle-database 19c on enterprise-linux 9 @s1022': 1, 'db2 on aix 7.3 @s1022': 1 }],
    ['We run Oracle on an S1022 and SQL Server on a R740', { 'oracle-database on ? @s1022': 1, 'sql-server on ? @r740': 1 }],
    ['Windows 2019 with SQL Server, Ubuntu 22.04 with PostgreSQL, on a R750', { 'sql-server on windows-server 2019 @r750': 1, 'postgresql on ubuntu-server 22.04 @r750': 1 }],
    ['4 RHEL 8 VMs for Oracle, 2 Windows 2022 VMs for SQL Server on 3 R750', { 'oracle-database on enterprise-linux 8 @r750': 4, 'sql-server on windows-server 2022 @r750': 2 }],
    ['SQL Server 2016 box on a R640, PostgreSQL 14 on 3 Ubuntu 22.04 VMs', { 'sql-server 2016 on ? @r640': 1, 'postgresql 14 on ubuntu-server 22.04 @r640': 3 }],
    ['One R640 with Windows 2016 and SQL Server 2016 while PostgreSQL 14 sits on RHEL 9 LPARs on an S1022', { 'sql-server 2016 on windows-server 2016 @r640': 1, 'postgresql 14 on enterprise-linux 9 @s1022': 1 }],
    ['3 Ubuntu 22.04 VMs run PostgreSQL 14; SQL Server 2016 is on a R640', { 'sql-server 2016 on ? @r640': 1, 'postgresql 14 on ubuntu-server 22.04 @r640': 3 }],
    ['Oracle 19c on AIX 7.3 on an S1022, SQL Server 2019 on Windows 2022 on a R750', { 'oracle-database 19c on aix 7.3 @s1022': 1, 'sql-server 2019 on windows-server 2022 @r750': 1 }],
    ['S1022 with AIX 7.3 for Oracle 19c, R750 for SQL Server 2019', { 'oracle-database 19c on aix 7.3 @s1022': 1, 'sql-server 2019 on ? @r750': 1 }],
    // one list of applications on one system stays together
    ['Oracle 19c and WebSphere on AIX 7.3 on an S1022', { 'oracle-database 19c on aix 7.3 @s1022': 1, 'websphere-application-server on aix 7.3 @s1022': 1 }],
    ['S1022 with AIX 7.3, Oracle 19c and WebSphere', { 'oracle-database 19c on aix 7.3 @s1022': 1, 'websphere-application-server on aix 7.3 @s1022': 1 }],
    ['An S1022 running Oracle 19c, on AIX 7.3', { 'oracle-database 19c on aix 7.3 @s1022': 1 }],
    ['Oracle 19c on an S1022, AIX 7.3', { 'oracle-database 19c on aix 7.3 @s1022': 1 }],
    ['R750 with Windows 2022 (SQL Server 2019, PostgreSQL 14)', { 'sql-server 2019 on windows-server 2022 @r750': 1, 'postgresql 14 on windows-server 2022 @r750': 1 }],
  ])('%s', (t, want) => expect(work(read(t)), t).toEqual(want))
  it('puts each system on the machine it is named with', () => {
    expect(systems(read('S1022 with IBM i 7.5 and S924 with IBM i 7.4'))).toEqual({ 'i 7.5 @s1022': 1, 'i 7.4 @s924': 1 })
    expect(systems(read('AIX 7.2 on an S924, AIX 7.3 on an S1022'))).toEqual({ 'aix 7.2 @s924': 1, 'aix 7.3 @s1022': 1 })
    expect(systems(read('3 Ubuntu 22.04 VMs run PostgreSQL 14. They sit on a R640'))).toEqual({ 'ubuntu-server 22.04 @r640': 3 })
  })
  it('shows SAP only where the text puts it', () => {
    const r = read('Oracle 19c runs on AIX 7.3 and SAP runs on SLES 15, both on an S1022'), sap = r.env.workloads.find((w) => /SAP/.test(w.name))!
    expect(sap.members.map((m) => r.env.partitions.find((p) => p.id === m.partitionId)!.osId)).toEqual(['suse-sles'])
  })
})

describe('hosts that are counted before they are named', () => {
  it.each<[string, Record<string, number>]>([
    ['12 x R750', { r750: 12 }], ['We have 12 ESXi hosts on Dell R750, VMware 8', { r750: 12 }], ['12 ESXi hosts running on Dell R750', { r750: 12 }], ['Our 12 ESXi hosts are Dell R750s', { r750: 12 }], ['3 ESXi hosts, all Dell R750', { r750: 3 }],
    ['We have 4 VMware hosts (Dell R740)', { r740: 4 }], ['6 Hyper-V hosts on HPE DL380 Gen10', { 'dl380-gen10': 6 }], ['8 hosts on R750, VMware 8', { r750: 8 }], ['12 ESXi hosts. Dell R750, 512GB each', { r750: 12 }], ['5 ESXi 8 hosts on Dell R750', { r750: 5 }], ['ESXi 8 on 4 Dell R740', { r740: 4 }], ['four vmware hosts on r750', { r750: 4 }],
  ])('%s', (t, want) => { const r = read(t); expect(machines(r), t).toEqual(want); expect(unread(r), t).toBe('') })
  it('does not multiply a machine by what runs on it', () => {
    expect(machines(read('12 virtual servers on a Dell R750'))).toEqual({ r750: 1 })
    expect(machines(read('12 VMs on a Dell R750'))).toEqual({ r750: 1 })
    expect(machines(read('40 servers virtualized on 3 Dell R750'))).toEqual({ r750: 3 })
  })
})

describe('products other people talk about', () => {
  const base = '12 ESXi hosts on Dell R750, VMware 8, Pure FlashArray X50, Veeam 12 backing up to Data Domain. '
  it.each([
    'A partner showed us Cohesity at a trade show.', 'Someone showed us Cohesity.', 'Cohesity was shown to us in May.', 'A vendor told us about Cohesity.', 'The rep mentioned Cohesity.', 'Our reseller is pushing Cohesity.', 'Our reseller recommended Cohesity.', 'A consultant suggested Cohesity last year.', 'Our sister company uses Cohesity.',
    'The parent company runs Cohesity.', 'The previous admin used Cohesity at his old job.', 'Cohesity keeps calling us.', 'Cohesity showed us their appliance.', 'Cohesity was the runner-up.', 'Cohesity reached out last month.', 'They had Cohesity at the booth at a trade show.', 'A friend of mine swears by Cohesity.', 'Our competitor uses Cohesity.', 'The account manager keeps bringing up Cohesity.',
  ])('%s', (t) => {
    for (const text of [base + t, `${t} ${base}`]) {
      const r = read(text)
      expect(copies(r), text).toEqual(['Veeam to disk'])
      expect(JSON.stringify([r.env.devices, r.env.software, r.env.protections]), text).not.toMatch(/cohesity/i)
      expect(unread(r), text).toBe('')
      expect(machines(r).r750, text).toBe(12)
    }
  })
  it.each(['Our partner installed Cohesity last year.', 'A reseller set up Cohesity for the file servers.', 'Cohesity backs up the file servers.', 'The admin showed us the Cohesity cluster in the rack.', 'They bought Cohesity at a trade show.', 'Our MSP runs Cohesity for us.'])('keeps what is there: %s', (t) => expect(JSON.stringify(read(base + t).env), t).toMatch(/cohesity/i))
})

describe('a failover tool does not hide the copy it depends on', () => {
  it.each([
    'z15 T02 with z/OS 2.5, CICS 5.6, Db2 for z/OS 12, DS8910F mirrored to a second DS8910F at the Leeds site with GDPS', 'z15 T02, DS8910F mirrored to a second DS8910F in Leeds under GDPS', 'z15 T02 with GDPS. DS8910F mirrored to a second DS8910F at the Leeds site', 'z15 T02 and a DS8910F. GDPS mirrors the DS8910F to another DS8910F in Leeds',
    'z15 T02. DS8910F replicates to another DS8910F in Leeds, GDPS runs the failover.',
  ])('%s', (t) => {
    const r = read(t), at = (id?: string) => site(r, r.env.devices.find((x) => x.id === id)?.siteId), mirror = r.env.protections.filter((p) => /mirror/.test(p.kind))
    expect(mirror, t).toHaveLength(1)
    expect([model(r, mirror[0]!.fromDeviceId), at(mirror[0]!.fromDeviceId)], t).toEqual(['ds8910f', 'Main site'])
    expect([model(r, mirror[0]!.toDeviceId), at(mirror[0]!.toDeviceId)], t).toEqual(['ds8910f', 'Leeds'])
    expect(mirror[0]!.assumed.map((a) => a.field), t).toContain('kind')
    expect(mirror[0]!.automated, t).toBe(true)
    expect(at(r.env.devices.find((x) => /z15/.test(x.productId ?? ''))!.id), t).toBe('Main site')
    expect(r.env.software.map((s) => s.productId), t).toContain('ibm-gdps')
    expect(site(r, r.env.sites.find((s) => s.role === 'dr')?.id), t).toBe('Leeds')
    expect(unread(r), t).toBe('')
  })
  it('keeps a mirror that is said to be synchronous', () => {
    const r = read('z15 T02 with GDPS. DS8910F mirrored synchronously to a second DS8910F at the Leeds site')
    expect(r.env.protections.map((p) => [p.kind, p.rpoMin, p.automated])).toEqual([['sync-mirror', 0, true]])
  })
  it('asks what copies the data when only the tool is named', () => {
    const r = read('z15 T02 and a DS8910F, GDPS')
    expect(r.env.protections.filter((p) => /mirror/.test(p.kind))).toEqual([])
    expect(r.questions.join(' ')).toMatch(/GDPS/)
  })
  it('reads "Leeds (live) and Wakefield (standby)", with one machine at each', () => {
    const r = read('Leeds (live) and Wakefield (standby). Each has an E1080. SAP S/4HANA runs on SLES 15 SP4 LPARs on both, HSR between them in sync mode.')
    expect(r.env.sites.map((x) => [x.name, x.role])).toEqual([['Leeds', 'production'], ['Wakefield', 'dr']])
    expect(r.env.partitions.map((p) => [p.name, r.env.devices.find((x) => x.id === p.deviceId)!.siteId === r.env.sites[0]!.id])).toEqual([['S/4HANA', true], ['DR S/4HANA', false]])
  })
  it('leaves what sends the copy where it is when only the receiving end has a place', () => {
    const r = read('Two S1022 and a FlashSystem 9500 replicating to a FlashSystem 7300 in Dayton'), at = (m: string) => r.env.devices.filter((x) => x.productId?.endsWith(m)).map((x) => r.env.sites.find((s) => s.id === x.siteId)!.name)
    expect([at('s1022'), at('9500'), at('7300')]).toEqual([['Main site', 'Main site'], ['Main site'], ['Dayton']])
    expect(r.env.protections.map((x) => [x.kind, model(r, x.fromDeviceId), model(r, x.toDeviceId)])).toEqual([['async-mirror', 'flashsystem-9500', 'flashsystem-7300']])
  })
  it('does the same for Site Recovery Manager', () => {
    const r = read('4 R750 with VMware 8 and a FlashSystem 9500 mirrored to a FlashSystem 9500 at the Dayton site, SRM on top.'), p = r.env.protections
    expect(p.map((x) => [x.kind, model(r, x.fromDeviceId), model(r, x.toDeviceId)])).toEqual([['async-mirror', 'flashsystem-9500', 'flashsystem-9500']])
  })
})

describe('a sentence with no place and no machine is about production', () => {
  it.each<[string, Record<string, number>]>([
    ['Two Power E1080s in Dallas, HyperSwap to a pair of FlashSystem 9500s. DR is in OKC on an E980. RHEL 9 and AIX 7.3.', { 'enterprise-linux 9 @e1080': 1, 'aix 7.3 @e1080': 1 }],
    ['S1022 in Dallas. DR is in OKC on an S914. IBM i 7.5.', { 'i 7.5 @s1022': 1 }],
    ['S1022 in Dallas. DR is an S914 in OKC. 5 AIX 7.2 LPARs.', { 'aix 7.2 @s1022': 5 }],
    ['S1022. DR: S914. AIX 7.3 and Oracle 19c', { 'aix 7.3 @s1022': 1 }],
    ['3 R750 in Dallas. DR in OKC with 2 R640. VMware 8 and Windows 2019.', { 'windows-server 2019 @r750': 1 }],
    // the words, or what is already known, point at the recovery machine
    ['S1022 in Dallas. DR is an S914 in OKC. It runs AIX 7.2.', { 'aix 7.2 @s914': 1 }],
    ['S1022 in Dallas. DR is an S914 in OKC, IBM i 7.4.', { 'i 7.4 @s914': 1 }],
    ['S1022 in Dallas with IBM i 7.5. DR is in OKC on an S914. IBM i 7.4.', { 'i 7.5 @s1022': 1, 'i 7.4 @s914': 1 }],
    ['3 R750 in Dallas. DR is an S914 in OKC. IBM i 7.4.', { 'i 7.4 @s914': 1 }],
    ['S1022 in Dallas\nDR - OKC\nS914\nIBM i 7.4', { 'i 7.4 @s914': 1 }],
    ['S1022 in Dallas. DR is an S914 in OKC. Both run IBM i 7.5.', { 'i 7.5 @s1022': 1, 'i 7.5 @s914': 1 }],
    ['S1022 in Dallas. DR is an S914 in OKC. All on IBM i 7.5.', { 'i 7.5 @s1022': 1, 'i 7.5 @s914': 1 }],
  ])('%s', (t, want) => { const r = read(t); expect(systems(r), t).toEqual(want); expect(unread(r), t).toBe('') })
  it('puts Virtual I/O Servers there as well', () => {
    const r = read('S1022 in Dallas. DR is an S914 in OKC. Dual VIOS.')
    expect(count(r.env.partitions.filter((p) => p.kind === 'vios').map((p) => model(r, p.deviceId)))).toEqual({ s1022: 2 })
  })
})

describe('a system on a server nobody named', () => {
  it.each(['PGDB01 - RHEL 8 - PostgreSQL 13.4', 'PGDB01, RHEL 8, PostgreSQL 13.4', 'PGDB01 (RHEL 8, PostgreSQL 13.4)', 'PGDB01: PostgreSQL 13.4 on RHEL 8', 'PGDB01 - RHEL 8 - PostgreSQL 13.4\nPGDB02 - RHEL 8 - PostgreSQL 13.4'])('%s', (t) => {
    const r = read(t), p = r.env.partitions[0]!, x = r.env.devices.find((y) => y.id === p.deviceId)!
    expect([p.name, p.osId, p.osVersion], t).toEqual(['PGDB01', 'red-hat-enterprise-linux', '8'])
    expect(r.env.software.map((s) => `${s.productId} ${s.version}`), t).toContain('postgresql 13.4')
    expect(x.label, t).not.toMatch(/power/i)
  })
  it('stays on Power when the words say so', () => {
    for (const t of ['LPAR PGDB01 - RHEL 8 - PostgreSQL 13.4', 'PGDB01 - RHEL 8 on Power - PostgreSQL 13.4', 'DB01 - AIX 7.3 - Oracle 19c']) { const r = read(t); expect(r.env.devices.find((y) => y.id === r.env.partitions[0]!.deviceId)!.label, t).toMatch(/power/i) }
  })
  it.each<[string, string]>([
    ['Power S1022 and R750. PostgreSQL 14', 'r750'], ['Power S1022 and R750. SQL Server 2019', 'r750'], ['Power S1022 and R750. WebSphere on AIX', 's1022'], ['Power S1022 and 2 R750. MQ on Linux', 'r750'], ['Power S1022 and R750. JD Edwards on IBM i', 's1022'],
    ['Power S1022 with AIX 7.3 and R750. Oracle 19c', 's1022'], ['Power S1022 and R750 with Windows 2022. Oracle 19c', 'r750'], ['Power S1022. Oracle 19c', 's1022'],
  ])('%s', (t, want) => { const r = read(t), on = r.env.partitions.filter((p) => r.env.software.some((s) => s.on.kind === 'partition' && s.on.id === p.id) || r.env.workloads.some((w) => w.members.some((m) => m.partitionId === p.id))); expect([...new Set(on.map((p) => model(r, p.deviceId)))], t).toEqual([want]) })
})
