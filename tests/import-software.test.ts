import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { type ImportResult } from '@/import'
import { Matcher } from '@/import/matcher'
import { read as readWith } from './import-catalog'

/** Software names the way people type them: with a version stuck to them, half of a name, or only something they once heard about. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const read = (t: string) => readWith(t, real)
/** "4x rhel 9": how many partitions run what. */
const runs = (r: ImportResult) => {
  const n = new Map<string, number>()
  for (const p of r.env.partitions) if (p.kind !== 'vios') { const k = `${p.osId?.replace(/^(?:microsoft|ibm)-/, '') ?? '?'} ${p.osVersion ?? '-'}`; n.set(k, (n.get(k) ?? 0) + 1) }
  return Object.fromEntries(n)
}
const unread = (r: ImportResult) => r.unread.map((u) => u.text).join(' | ')
const soft = (r: ImportResult) => r.env.software.map((s) => s.productId ?? `? ${s.label}`)
const ids = (r: ImportResult) => [...r.env.software, ...r.env.workloads, ...r.env.protections].map((x) => x.productId).filter(Boolean)
const sites = (r: ImportResult) => r.env.sites.map((s) => s.name)
const site = (r: ImportResult, name: string) => r.env.sites.find((s) => s.name === name)

describe('a number after an operating system is its version', () => {
  it.each<[string, Record<string, number>]>([
    // what the coordinator reported
    ['Rocky Linux 9 VMs on 2 Dell R740', { 'rocky-linux 9': 1 }],
    ['4 x RHEL 9 VMs and 2 SLES 15 LPARs on a Power S1022', { 'red-hat-enterprise-linux 9': 4, 'suse-sles 15': 2 }],
    ['Oracle Linux 8 and Rocky Linux 9 VMs on 2 Dell R740', { 'oracle-linux 8': 1, 'rocky-linux 9': 1 }],
    ['Windows Server 2019 VMs on 2 Dell R740', { 'windows-server 2019': 1 }],
    ['AIX 7.3 LPARs on a Power S1022', { 'aix 7.3': 1 }],
    ['IBM i 7.5 partitions on a Power S1022', { 'i 7.5': 1 }],
    ['9 Rocky Linux VMs on 2 Dell R740', { 'rocky-linux -': 9 }],
    // my own
    ['12 AIX 7.2 LPARs on a Power E980', { 'aix 7.2': 12 }],
    ['6 Oracle Linux 8 VMs, 3 Rocky Linux 9 VMs on 2 Dell R740', { 'oracle-linux 8': 6, 'rocky-linux 9': 3 }],
    ['two RHEL 9 VMs and three Windows Server 2022 VMs on 2 Dell R740', { 'red-hat-enterprise-linux 9': 2, 'windows-server 2022': 3 }],
    ['5 RHEL 8.8 virtual machines on 2 Dell R740', { 'red-hat-enterprise-linux 8.8': 5 }],
    ['RHEL 8, RHEL 9 and SLES 15 VMs on 2 Dell R740', { 'red-hat-enterprise-linux 8': 1, 'red-hat-enterprise-linux 9': 1, 'suse-sles 15': 1 }],
    ['10 SLES 15 SP5 LPARs on a Power S1022', { 'suse-sles 15 SP5': 10 }],
    ['8 RHEL VMs on 2 Dell R740', { 'red-hat-enterprise-linux -': 8 }],
    ['3 Windows 2022 servers and 2 RHEL 9 servers as VMs on 2 Dell R740', { 'windows-server 2022': 3, 'red-hat-enterprise-linux 9': 2 }],
    ['a Power S1022 with 2 IBM i 7.5 partitions and 1 AIX 7.3 partition', { 'i 7.5': 2, 'aix 7.3': 1 }],
  ])('%s', (t, want) => {
    const r = read(t)
    expect(Object.fromEntries(Object.entries(runs(r)).map(([k, n]) => [k.replace(/^aix-\S+/, 'aix'), n]))).toEqual(want)
    expect(r.env.notes ?? '').not.toMatch(/\bVMs\b/)
  })
  it('does not count a version as a number of machines that nobody listed', () => {
    for (const t of ['Rocky Linux 9 VMs', 'Some Oracle Linux 8 VMs somewhere', 'Ubuntu 22 VMs for the web shop']) expect(JSON.stringify(read(`${t}\n2 Dell R740`).questions), t).not.toMatch(/\b(?:8|9|22) virtual machines/)
  })
})

describe('a place that copies are sent to', () => {
  const base = 'Production in Columbus. One Power S1022 with PRODI on IBM i 7.5. 2 Dell R740 running VMware 8.\n'
  it.each<[string, string]>([
    ['PRODI replicates to Dayton with MIMIX', 'Dayton'],
    ['Zerto replicates the VMs to Dayton', 'Dayton'],
    ['We mirror everything over to Cedar Rapids', 'Cedar Rapids'],
    ['PRODI is replicated to Fort Wayne, about 5 minutes behind', 'Fort Wayne'],
    ['If the building is lost we fail over to Reno', 'Reno'],
    ['The virtual machines get copied across to St. Louis every hour', 'St. Louis'],
    ['PRODI fails over by hand to Grand Rapids', 'Grand Rapids'],
    ['mimix is mirroring PRODI to Tulsa, OK', 'Tulsa'],
  ])('%s', (t, name) => {
    for (const text of [t, base + t]) {
      const r = read(text), s = site(r, name)
      expect(sites(r), text).toContain(name)
      expect(s!.role, text).toBe('dr')
      expect(s!.assumed.map((a) => a.field), text).toContain('role')
      expect(r.env.sites.filter((x) => x.role === 'production'), text).toHaveLength(1)
      expect(unread(r), text).not.toContain(name.split(' ')[0])
    }
    const to = read(base + t), dr = site(to, name)!
    if (/replicat|mirror|cop/.test(t)) expect(to.env.protections.some((p) => p.toSiteId === dr.id || to.env.devices.some((d) => d.id === p.toDeviceId && d.siteId === dr.id)), t).toBe(true)
  })
  it.each([
    'PRODI replicates to PRODI2 with MIMIX', 'PRODI replicates to HAI with MIMIX', 'The S1022 replicates to the S814 with MIMIX', 'Everything is copied to Disk', 'Backups are copied to Tape every Friday', 'The VMs replicate to Azure',
    'The database is copied to AWS', 'Veeam copies to Wasabi', 'Logs are copied to Splunk', 'The database is mirrored to SQL02', 'Saves are copied to Data Domain', 'The files are copied to SharePoint', 'They mirror to Always On replicas', 'Tapes are copied to LTO-9',
    'We want to replicate to Dayton', 'PRODI does not replicate to Dayton', 'We used to replicate to Dayton', 'Maybe we replicate to Dayton one day', 'We copied Dana on that and it goes to Finance', 'The report is copied to Operations', 'We fail over to Standby', 'Tapes are copied to Iron Mountain', 'It is copied to IT every Monday',
  ])('makes no place of: %s', (t) => { const r = read(base + t); expect(r.env.sites.filter((s) => s.kind !== 'cloud').map((s) => s.name)).toEqual(['Columbus']) })
  it('does not call a place that only keeps backups a recovery site', () => {
    const r = read(`${base}Veeam backups are copied to Toledo every night`)
    expect(site(r, 'Toledo')!.role).toBe('backup')
    expect(site(r, 'Toledo')!.assumed.map((a) => a.field)).toContain('role')
  })
  it('keeps what was said about a place already named', () => {
    const r = read('Production in Columbus, second office in Dayton.\nOne Power S1022 with PRODI on IBM i 7.5.\nPRODI replicates to Dayton with MIMIX')
    expect(sites(r).filter((x) => /Dayton/.test(x))).toHaveLength(1)
  })
})

describe('products only looked at, quoted or heard about', () => {
  it.each([
    'We looked at an ad for Commvault once', 'They evaluated Commvault last year', 'Commvault was evaluated in 2023', 'We trialled Commvault in the lab in March', 'We trialed Commvault in March', 'Commvault was trialed last spring', 'Someone quoted Commvault at the last renewal',
    'Got a quote for Commvault', 'Commvault demoed for us in June', 'We saw a demo of Commvault', 'Commvault gave us a demo', 'We heard about Commvault at a conference', 'Heard good things about Commvault', 'Our reseller keeps sending Commvault brochures', 'We read about Commvault', 'Commvault came in to present', 'We got a price from Commvault',
    'There was a webinar on Commvault', 'Saw Commvault at a trade show',
  ])('%s', (t) => {
    for (const x of ['Commvault', 'NetBackup', 'Zerto', 'Veeam']) {
      const text = `2 Dell R740 running VMware 8\n${t.replaceAll('Commvault', x)}`, r = read(text)
      expect(ids(r).filter((i) => i !== 'vmware-vsphere' && !/vsphere/.test(i!)), text).toEqual([])
      expect(r.env.protections.map((p) => p.name), text).toEqual([])
    }
  })
  it.each([
    ['Commvault backs up everything nightly', 'commvault'], ['We looked at the reports: Commvault backs up the VMs every night', 'commvault'], ['After evaluating Zerto we went with Commvault, which backs up everything nightly', 'commvault'],
    ['We heard from the admin that Veeam backs up the VMs nightly', 'veeam'], ['Zerto replicates the VMs to the DR site, we saw it work', 'zerto'], ['NetBackup is the backup tool, demoed the restore last month', 'veritas-netbackup'], ['Got the renewal quote for Commvault, it does the nightly backups', 'commvault'], ['Commvault renewal is due in March', 'commvault'],
  ])('still in use: %s', (t, id) => { const r = read(`2 Dell R740 running VMware 8\n${t}`); expect(r.env.protections.map((p) => p.productId)).toEqual([id]) })
})

describe('VMware on its own', () => {
  it.each([
    'SRM protects the VMware side. 3 Dell R740', '3 Dell R740. SRM protects the VMware side.', 'The VMware side is 3 Dell R740', '3 Dell R740 for VMware', 'VMware runs on 3 Dell R740', 'VMware admin is Dana. 3 Dell R740', '3 Dell R740, VMware renewal is due in March', 'We have VMware. 3 Dell R740', 'VMware licenses are per core. 3 Dell R740',
  ])('%s', (t) => {
    const r = read(t)
    expect(soft(r).filter((s) => s.startsWith('?'))).toEqual([])
    const on = r.env.software.filter((s) => /vsphere/.test(s.productId ?? ''))
    expect([0, 3]).toContain(on.length)
    if (on.length) expect(new Set(on.map((s) => s.on.id)).size).toBe(3)
  })
  it('puts vSphere on the hosts when the text says VMware runs there', () => {
    for (const t of ['VMware runs on 3 Dell R740', 'The VMware side is 3 Dell R740', '3 Dell R740 for VMware']) expect(soft(read(t)).filter((s) => /vsphere/.test(s)), t).toHaveLength(3)
  })
  it('names the product that runs a failover', () => {
    expect(soft(read('3 Dell R740 running VMware 8. SRM fails over to the DR site in Bergen'))).toContain('vmware-site-recovery-manager')
    expect(soft(read('One z16. Metro Mirror between two DS8950F arrays, managed by GDPS')).filter((s) => s.startsWith('?'))).toEqual([])
  })
})

describe('Db2 on a mainframe', () => {
  it('is the mainframe product when the partition runs z/OS, and the other one elsewhere', () => {
    expect(soft(read('One z16 with an LPAR called PRDA on z/OS 3.1.\nCore banking runs on PRDA with CICS and Db2'))).toEqual(expect.arrayContaining(['ibm-db2-zos']))
    expect(soft(read('One z16 with an LPAR called PRDA on z/OS 3.1.\nCore banking runs on PRDA with CICS and Db2')).filter((s) => s.startsWith('?'))).toEqual([])
    expect(soft(read('One Power S1022 with a partition running Db2 on AIX 7.3'))).toContain('ibm-db2')
  })
})

describe('words that were used are not listed as unread', () => {
  it.each([
    'SRM protects the VMware side', 'Site Recovery Manager protects the VMware side', 'Zerto covers the VMware side', 'Veritas NetBackup backs up everything nightly to disk', 'Commvault backs up everything nightly to disk',
    '3 Dell R740 running VMware 8 with AD, Exchange 2019 and a Windows file server', 'AD and DNS run on the Windows servers', '2 Dell R740 with AD', 'VMs on 2 Dell R740: Active Directory, Exchange 2016',
  ])('%s', (t) => { const r = read(`${/R740/.test(t) ? '' : '3 Dell R740 running VMware 8\n'}${t}`); expect(unread(r)).not.toMatch(/SRM|Site Recovery|VMware|Zerto|NetBackup|Commvault|\bAD\b|Active Directory|Exchange/) })
  it.each<[string, string, RegExp]>([
    ['Veritas NetBackup 10.4 backs up everything nightly to disk', 'veritas-netbackup', /10\.4/], ['Commvault 11.36 backs up everything nightly to disk', 'commvault', /11\.36/], ['Zerto 9.7 replicates the VMs to the DR site', 'zerto', /9\.7/], ['Veeam 12.1 backs up the VMs every night', 'veeam', /12\.1/],
  ])('keeps the version of %s', (t, id, version) => {
    const r = read(`3 Dell R740 running VMware 8\n${t}`)
    expect(r.env.protections.map((p) => p.productId)).toContain(id)
    expect(r.understood.map((u) => u.as).join(' | ')).toMatch(version)
    expect(r.env.software.find((s) => s.productId === id)?.version).toMatch(version)
    expect(unread(r)).toBe('')
  })
  it('still lists the part that was not used', () => {
    expect(unread(read('3 Dell R740 running VMware 8\nVeritas NetBackup backs up everything nightly to disk and Quorvax watches it'))).toMatch(/Quorvax/)
    expect(unread(read('3 Dell R740 running VMware 8\nSRM protects the VMware side and Quorvax the rest'))).toMatch(/Quorvax/)
  })
})

describe('AD is Active Directory only in capitals', () => {
  it.each(['3 Dell R740 with AD', 'AD runs on 2 Dell R740', 'Two AD servers on 2 Dell R740', 'VMs on 2 Dell R740: AD, DNS'])('%s', (t) => expect(ids(read(t))).toContain('microsoft-active-directory'))
  it.each(['We saw an ad for storage. 2 Dell R740', '2 Dell R740 bought from an ad', 'ad hoc reports run on 2 Dell R740', 'The ad agency uses 2 Dell R740', 'we ran an ad. 2 Dell R740 for vmware', 'the ad server is a Dell R740'])('never: %s', (t) => expect(ids(read(t))).not.toContain('microsoft-active-directory'))
})

describe('a partition named after what runs on it', () => {
  it.each<[string, RegExp]>([
    ['One Power S1022 with a partition running Symitar on AIX 7.3', /Symitar/], ['One Power S914 with a partition running JD Edwards World on IBM i 7.3', /World/], ['One Power S914 with a partition running Infinium on IBM i 7.4', /Infinium/],
    ['One Power S914 with a partition running Infor XA on IBM i 7.4', /XA/], ['2 Dell R740 with a Windows Server 2019 VM running Prophet 21', /Prophet 21/], ['2 Dell R740 with a Windows Server 2019 VM running Active Directory', /Active Directory/], ['One Power S1022 with a partition running Oracle E-Business Suite on AIX 7.2', /E-Business Suite/],
    ['One Power S1022 with a partition running SAP ECC on AIX 7.2', /ERP Central Component|ECC/], ['2 Dell R740 with a Windows Server 2019 VM running SQL Server', /SQL Server/],
  ])('%s', (t, name) => { const r = read(t), p = r.env.partitions.filter((x) => x.kind !== 'vios'); expect(p.map((x) => x.name).join(', ')).toMatch(name); expect(p).toHaveLength(1) })
  it('says which product it is, for every application, database and middleware in the library', () => {
    const vague: string[] = [], matcher = new Matcher(real)
    for (const x of real.products.values()) {
      if (!/^(?:application|database|middleware)$/.test(x.category)) continue
      const said = x.aliases[0] ?? x.name, r = read(`One Power S1022 with a partition running ${said} on AIX 7.3`), p = r.env.partitions.find((y) => y.kind !== 'vios')
      if (!p || !r.env.workloads.some((w) => w.productId === x.id)) continue
      // the name on the partition, read back, has to lead to the same product
      if (matcher.scan(p.name)[0]?.products[0] !== x && !x.name.includes(p.name)) vague.push(`${x.id}: ${p.name}`)
      if (/^(?:Jack Henry|Infor|Epicor|Epicor Prophet|Microsoft|Microsoft Active|Oracle|Oracle E-Business|ERP Central|Windows file|IBM)$/.test(p.name)) vague.push(`${x.id}: ${p.name}`)
    }
    expect(vague).toEqual([])
  })
})

describe("a former maker's name in front of another product", () => {
  it.each(['Veritas Cluster Server on AIX 7.2. One Power S1022', 'We run Veritas Volume Manager on AIX 7.2. One Power S1022', 'Activant Eclipse runs on 2 Dell R740'])('does not make a product of: %s', (t) => { const r = read(t); expect(ids(r)).not.toContain('veritas-netbackup'); expect(ids(r)).not.toContain('epicor-prophet-21'); expect(r.env.protections).toEqual([]); expect(unread(r)).toMatch(/Veritas|Activant/) })
  it.each(['Veritas NetBackup backs up everything nightly', 'Veritas backs up everything nightly', 'veritas netbackup nightly to disk', 'NetBackup from Veritas backs up everything nightly'])('still knows: %s', (t) => expect(ids(read(`2 Dell R740 running VMware 8\n${t}`))).toContain('veritas-netbackup'))
})

describe('sentences around these products', () => {
  const base = 'Production in Columbus. 2 Dell R740 running VMware 8.\n'
  it('copies the backups, not the servers, when the backup product replicates', () => {
    for (const t of ['Cohesity DataProtect 7.1 for the VMs, 35 days, replicates to Hartford', 'Cohesity keeps 35 days of the VMs and replicates to Hartford']) {
      const r = read(base + t)
      expect(r.env.protections.map((p) => p.kind).every((k) => /^backup/.test(k)), t).toBe(true)
      expect(site(r, 'Hartford')!.role, t).toBe('backup')
    }
    expect(site(read(`${base}Veeam replicates the VMs to Hartford`), 'Hartford')!.role).toBe('dr')
  })
  it('stores how often a copy is sent', () => {
    expect(read(`${base}Zerto replicates the VMs to Dayton every 5 minutes`).env.protections[0]!.everyMin).toBe(5)
    expect(read(`${base}The virtual machines get copied across to Dayton every hour`).env.protections[0]!.everyMin).toBe(60)
    expect(read(`${base}Zerto replicates the VMs to Dayton, tested every year`).env.protections[0]!.everyMin).toBeUndefined()
  })
  it('does not put a machine where its copy goes', () => {
    const r = read('Production in Columbus.\nThe Power S1022 replicates to Dayton with Global Mirror')
    expect(r.env.sites.find((s) => s.id === r.env.devices.find((d) => d.productId === 'ibm-power-s1022')!.siteId)!.name).toBe('Columbus')
  })
  it('knows a version of Veeam although the library lists none, and does not take a number of copies for one', () => {
    const version = (t: string) => read(base + t).env.software.find((s) => s.productId === 'veeam')?.version
    expect(version('Veeam 12 backs up the VMs every night')).toBe('12')
    expect(version('Veeam 14 restore points of the VMs')).toBeUndefined()
    expect(version('Veeam backs up 12 VMs every night')).toBeUndefined()
  })
  it('names a partition from "with PRODI on IBM i 7.5", and a NAS by its name', () => {
    expect(read('One Power S1022 with PRODI on IBM i 7.5').env.partitions.map((p) => `${p.name} ${p.osVersion}`)).toEqual(['PRODI 7.5'])
    expect(read(`${base}Veeam backs up to a NAS`).env.devices.map((d) => d.name)).toContain('NAS')
  })
  it('says who keeps the tapes', () => expect(unread(read('One Power S914. TSM backs up to tape, tapes go to Iron Mountain weekly'))).toBe(''))
})

describe('what a second look at these sentences found', () => {
  const version = (r: ImportResult, id: string) => [...new Set(r.env.software.filter((s) => s.productId === id).map((s) => s.version))]
  it('does not give one product the version of the next', () => {
    expect(version(read('hq in Boise. 3 dell r740 w/ vmware 8. netbackup 10.4 to data domain'), 'vmware-vsphere')).toEqual(['8'])
    expect(version(read('3 Dell R740 with VMware. NetBackup 10.4 backs up the VMs'), 'vmware-vsphere')).toEqual([undefined])
    expect(version(read('3 Dell R740. The VMware side is protected by Zerto 10'), 'vmware-vsphere')).toEqual([undefined])
    expect(version(read('VMware hosts, 3 Dell R740, Commvault 11.36 for backups'), 'vmware-vsphere')).toEqual([undefined])
    expect(read('One Power S1022, the RHEL LPAR runs Oracle 19.3').env.partitions.map((p) => p.osVersion)).toEqual([undefined])
    expect(version(read('2 Dell R740 running VMware 8. SRM 8.8 with vSphere Replication to the DR site in Akron'), 'vmware-site-recovery-manager')).toEqual(['8.8'])
  })
  it('does not draw a machine from an advertisement, or retire a product that was checked', () => {
    expect(read('The ad said S1022 from $9k. We have an S914 with IBM i 7.4').env.devices.map((d) => d.productId)).not.toContain('ibm-power-s1022')
    expect(ids(read('2 Dell R740 with Windows Server 2019. Ran an AD health check last week'))).toContain('microsoft-active-directory')
  })
  it('keeps the name of a partition that opens the sentence', () => expect(read('Production in Columbus. PRODI on a Power S1022, IBM i 7.5. PRODI also replicates to the Dayton building').env.partitions.map((p) => `${p.name} ${p.osVersion}`)).toEqual(['PRODI 7.5']))
  it('lists a name it could not place, even when the name opens the sentence', () => expect(unread(read('PRODI replicates to Dayton with MIMIX'))).toMatch(/PRODI/))
  it('counts partitions when the number comes after the system', () => {
    expect(runs(read('AIX: 6 LPARs, RHEL: 4 LPARs, on a Power E980'))).toEqual({ 'aix -': 6, 'red-hat-enterprise-linux -': 4 })
    expect(runs(read('Power E980\n- AIX 7.2 - 6 LPARs\n- IBM i 7.4 (3 partitions)'))).toEqual({ 'aix 7.2': 6, 'i 7.4': 3 })
  })
  it('does not call the only place named the main site when copies go there', () => {
    for (const t of ['vSphere Replication to the colo in Akron', 'Zerto replicates to our data center in Akron']) { const r = read(`2 Dell R740 running VMware 8.\n${t}`); expect(site(r, 'Akron')?.role, t).toBe('dr'); expect(r.env.sites.map((s) => s.role), t).toContain('production') }
    expect(site(read('Data center in Akron. 2 Dell R740 running VMware 8. Backups are copied to disk at the Akron site'), 'Akron')?.role).toBe('production')
  })
  it('does not say everything is replicated when only the backups are', () => {
    for (const t of ['NetBackup 10.4 to Data Domain, Data Domain replicates to Spokane', 'netbackup 10.4 to data domain, data domain replicates to spokane', 'NetBackup writes to Data Domain nightly. The Data Domain replicates to Spokane']) {
      const r = read(`HQ in Boise. 3 Dell R740 running VMware 8.\n${t}`)
      expect(r.env.protections.filter((p) => !/^backup/.test(p.kind)), t).toEqual([])
      if (/Spokane/.test(t)) { expect(site(r, 'Spokane')?.role, t).toBe('backup'); expect(r.env.protections.some((p) => p.toSiteId === site(r, 'Spokane')!.id), t).toBe(true) } else expect(`${unread(r)} ${r.questions.join(' ')}`, t).toMatch(/spokane|where/i)
    }
  })
  it('reads "Site: Tulsa" and a client name after "notes,"', () => {
    const r = read('Discovery notes, Bramblewood Credit Union\nSite: Tulsa\n2 x S1014 with IBM i 7.5')
    expect(r.env.name).toBe('Bramblewood Credit Union')
    expect(sites(r)).toEqual(['Tulsa'])
    expect(unread(r)).toBe('')
  })
})
