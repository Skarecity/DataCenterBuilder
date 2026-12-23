import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { read as readWith } from './import-catalog'

/** Where backups go, and what the business needs, in the words people use. */
const real = loadCatalog()
const read = (t: string) => readWith(t, real)
const copies = (t: string) => { const { env } = read(t); return env.protections.filter((p) => /^(?:backup|vault)/.test(p.kind)).map((p) => `${p.kind} ${p.productId ?? '-'} > ${env.devices.find((d) => d.id === p.toDeviceId)?.productId ?? env.sites.find((s) => s.id === p.toSiteId)?.providerId ?? '-'}`).sort() }

describe('where backups go', () => {
  it.each<[string, string[]]>([
    ['S1022 with IBM i 7.5. Nightly save of the libraries to LTO-8.', ['backup-tape - > -']], ['S1022 with IBM i 7.5. Save 21 once a month.', ['backup-tape - > -']], ['S1022 with IBM i 7.5. We do an option 21 save every quarter.', ['backup-tape - > -']],
    ['S1022 with IBM i 7.5 and a TS4300. BRMS runs every night.', ['backup-tape ibm-brms > ibm-ts4300']], ['S1022 with IBM i 7.5 and a TS3200. BRMS to the TS3200.', ['backup-tape ibm-brms > -']], ['S1022 with IBM i 7.5. BRMS to a TS3200 library.', ['backup-tape ibm-brms > -']],
    ['3 R750 with VMware 8. Backups go to Rubrik.', ['backup-disk rubrik > -']], ['3 R750 with VMware 8. Backups go to rubrick.', ['backup-disk rubrik > -']], ['3 R750 with VMware 8. Rubrik backs up the VMs.', ['backup-disk rubrik > -']],
    ['3 R750 with VMware 8. Veeam 12 to a StoreOnce plus an immutable copy in Wasabi.', ['backup-cloud veeam > wasabi', 'backup-disk veeam > hpe-storeonce']], ['3 R750 with VMware 8. Veeam 12 to a Data Domain and an extra copy in Azure.', ['backup-cloud veeam > azure', 'backup-disk veeam > dell-data-domain']],
    ['3 R750 with VMware 8. Veeam 12 to Data Domain.', ['backup-disk veeam > dell-data-domain']], ['3 R750 with VMware 8 and a TS4300. IBM i saves go to the TS4300. Veeam writes to the Data Domain.', ['backup-disk veeam > dell-data-domain', 'backup-tape - > ibm-ts4300']],
    ['2 S1022 with AIX 7.3. Storage Protect: disk pool first, then off to a TS4500.', ['backup-disk ibm-storage-protect > -', 'backup-tape ibm-storage-protect > ibm-ts4500']], ['2 S1022 with AIX 7.3. Storage Protect writes to a disk pool and migrates to a TS4500.', ['backup-disk ibm-storage-protect > -', 'backup-tape ibm-storage-protect > ibm-ts4500']],
  ])('%s', (t, want) => {
    const got = copies(t).map((x) => x.replace(/> (?:wasabi|azure|hpe-storeonce\S*|dell-data-domain\S*)$/, (y) => y)), id = (s: string) => s.replace(/> \S+$/, '')
    expect(got.map(id), t).toEqual(want.map(id))
    for (const w of want) if (/> ibm-/.test(w)) expect(got, t).toContain(w)
  })
  it('keeps "IBM i to the cloud" software by name', () => {
    const { env } = read('S1022 with IBM i 7.5. BRMS saves go to Cloud Object Storage using the ICC product.')
    expect(env.software.map((x) => x.productId)).toContain('ibm-icc-cloud-storage'); expect(env.protections.map((p) => p.kind)).toEqual(['backup-cloud'])
  })
  it.each(['S1022 with IBM i 7.5. We save money on licenses.', 'S1022 with IBM i 7.5. Option 21 on the menu is orders.', '3 R750 with VMware 8. We might save 21 percent.', 'S1022 with IBM i 7.5. The tape drive died and nobody missed it.'])('draws no backup from %s', (t) => { expect(copies(t), t).toEqual([]) })
  it('says how often a full save runs', () => { expect(read('S1022 with IBM i 7.5. Save 21 once a month.').env.protections[0]!.everyMin).toBe(43200) })
})

const goals = (t: string, name: RegExp) => { const w = read(t).env.workloads.find((x) => name.test(x.name)); return w ? [w.rtoTargetMin, w.rpoTargetMin] : 'no such workload' }
describe('what the business needs', () => {
  it.each<[string, RegExp, (number | undefined)[]]>([
    ['S1022 with IBM i 7.5 runs JD Edwards. JD Edwards has to be back inside 30 minutes with zero data loss.', /JD/, [30, 0]], ['S1022 with IBM i 7.5 runs JD Edwards. They want JD Edwards back inside an hour and can lose no more than 5 minutes.', /JD/, [60, 5]],
    ['S1022 with IBM i 7.5 runs JD Edwards. JD Edwards has a Recovery Time Objective of eight (8) hours and a Recovery Point Objective of one (1) hour.', /JD/, [480, 60]], ['S1022 with IBM i 7.5 runs JD Edwards. The RTO shall be four (4) hours and the RPO fifteen (15) minutes.', /JD/, [240, 15]],
    ['S1022 with IBM i 7.5 runs JD Edwards. JDE is RTO 4 hours, RPO 15 minutes.', /JD/, [240, 15]], ['S1022 with IBM i 7.5 runs JD Edwards. Recovery time objective: 4 hours. Recovery point objective: 15 minutes.', /JD/, [240, 15]],
    ['S1022 with IBM i 7.5 runs JD Edwards. JD Edwards: next day.\nRTO 24 hours', /JD/, [1440, undefined]], ['S1022 with IBM i 7.5 runs JD Edwards. They cannot be without it for more than two hours and must not lose more than an hour of orders.', /JD/, [120, 60]],
    ['S1022 with IBM i 7.5 runs JD Edwards. If it goes down they need it back in 4 hours, tops.', /JD/, [240, undefined]], ['S1022 with IBM i 7.5 runs JD Edwards. Orders have to be flowing again within 2 hours.', /JD/, [120, undefined]],
  ])('%s', (t, name, want) => { expect(goals(t, name), t).toEqual(want) })
  it('gives each application its own', () => {
    const t = 'E1080 with SLES 15 runs S/4HANA. S1022 with AIX 7.3 runs SAP ECC. S/4 is RTO 4 hours, RPO 15 minutes. ECC: next day is fine.'
    expect(goals(t, /S\/4/)).toEqual([240, 15]); expect(goals(t, /ECC|Central Component/)).toEqual([1440, undefined])
  })
  it('gives a system without a product a name when it has a target', () => {
    const { env } = read('4 Dell R750 run VMware 8. The dispatch system has a Recovery Time Objective of two (2) hours and a Recovery Point Objective of one (1) hour.'), w = env.workloads.find((x) => /dispatch/i.test(x.name))!
    expect([w.rtoTargetMin, w.rpoTargetMin]).toEqual([120, 60]); expect(w.members.length).toBeGreaterThan(0)
  })
  it.each(['S1022 with IBM i 7.5 runs JD Edwards. The last test had it back inside 30 minutes.', 'S1022 with IBM i 7.5 runs JD Edwards. The engineer was back within the hour.', 'S1022 with IBM i 7.5 runs JD Edwards. The next day they called again.'])('%s', (t) => { expect(goals(t, /JD/), t).toEqual([undefined, undefined]) })
})
