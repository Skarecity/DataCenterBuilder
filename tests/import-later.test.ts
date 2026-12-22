import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { type ImportResult } from '@/import'
import { drill } from '@/engine/drills'
import { SAMPLES } from '@/samples'
import { read as readWith } from './import-catalog'

/** People introduce a machine once and go on talking about it. Everything said later has to land on it, or be listed as not read. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const BASE = `Quillhaven Wholesale, meeting notes

Production - Columbus
- One Power S914 (9009-41A), 6 cores active of 8, 256GB memory
- Three LPARs on it:
    PRODI - IBM i 7.3 TR9, JD Edwards EnterpriseOne 9.2 database and batch, 3 cores, 128GB
    DEVI - IBM i 7.3, development, 1 core, 48GB
    VIOS1 - virtual I/O server, only the one
- Storage is a Storwize V5030, 40TB usable, 83% full
- 2x Dell PowerEdge R660 ESXi hosts for the JDE web and logic servers. Windows Server 2019. 32 cores and 512GB each
`
const START = BASE.split('\n').length
const after = (t: string) => readWith(`${BASE}\n${t}\n`, real)
const part = (r: ImportResult, name: string) => r.env.partitions.find((p) => p.name === name)!
const data = (r: ImportResult) => Object.fromEntries(r.env.partitions.flatMap((p) => { const tb = p.storage[0]?.usableTB; return tb === undefined ? [] : [[p.name, tb]] }))
const device = (r: ImportResult, name: string) => r.env.devices.find((x) => x.name === name)!.config
const unread = (r: ImportResult) => r.unread.filter((u) => u.line > START).map((u) => u.text).join(' | ')
const NAMES = ['DEVI', 'JD Edwards logic', 'JD Edwards web', 'PRODI', 'VIOS1']
const names = (r: ImportResult) => r.env.partitions.map((p) => p.name).sort()

describe('how much data a partition holds, said later', () => {
  it.each([
    // what the coordinator reported
    ['- PRODI is attached with NPIV and has 14TB, DEVI has 5TB', { PRODI: 14, DEVI: 5 }],
    ['PRODI holds about 14TB, DEVI about 5TB', { PRODI: 14, DEVI: 5 }],
    ['PRODI has 11 TB of data', { PRODI: 11 }],
    ['The JDE web and logic servers take about 2TB each', { 'JD Edwards web': 2, 'JD Edwards logic': 2 }],
    // a terse admin
    ['prodi 14t / devi 5t', { PRODI: 14, DEVI: 5 }],
    ['PRODI: 14TB. DEVI: 5TB.', { PRODI: 14, DEVI: 5 }],
    ['disk: PRODI=14TB DEVI=5TB', { PRODI: 14, DEVI: 5 }],
    ['web server has 2TB, logic server 1.5TB', { 'JD Edwards web': 2, 'JD Edwards logic': 1.5 }],
    ['DEVI 800GB used', { DEVI: 0.8 }],
    // a seller's notes
    ['Of that, 14TB is PRODI and 5TB is DEVI.', { PRODI: 14, DEVI: 5 }],
    ['14TB on PRODI, 5TB on DEVI', { PRODI: 14, DEVI: 5 }],
    ['PRODI and DEVI have 14TB and 5TB respectively', { PRODI: 14, DEVI: 5 }],
    ['PRODI is the big one. It has 14TB on the V5030.', { PRODI: 14 }],
    ['PRODI owns 14 of the 33 TB used', { PRODI: 14 }],
    // a forwarded email
    ['> The production LPAR holds roughly 14 TB.', { PRODI: 14 }],
    ['> The dev LPAR only has 5TB', { DEVI: 5 }],
    ['> The JDE database is about 14TB.', { PRODI: 14 }],
    ['> The i side is about 14TB for production and 5TB for dev.', { PRODI: 14, DEVI: 5 }],
    ["fyi prodi's at 14tb, devi's 5tb", { PRODI: 14, DEVI: 5 }],
    ['PRODI (the big one) has 14TB, DEVI (dev) 5TB', { PRODI: 14, DEVI: 5 }],
    ['PRODI 14TB, DEVI 5', { PRODI: 14, DEVI: 5 }],
    ['The Windows VMs take about 2TB each', { 'JD Edwards web': 2, 'JD Edwards logic': 2 }],
    ['DEVI is a copy of PRODI from last month, 14TB as well', { DEVI: 14 }],
    ['DEVI has half of what PRODI has, 7TB', { DEVI: 7 }],
    ['PRODI is 14TB and DEVI is 5TB, the web server 2TB', { PRODI: 14, DEVI: 5, 'JD Edwards web': 2 }],
    ['The V5030 is 40TB, of which PRODI takes 14TB', { PRODI: 14 }],
    ['PRODI has 14TB\nSorry, correction: PRODI is 11TB', { PRODI: 11 }],
  ] as [string, Record<string, number>][])('%s', (line, want) => {
    const r = after(line)
    expect(data(r)).toEqual(want)
    expect(names(r)).toEqual(NAMES)
    expect(unread(r)).toBe('')
  })
  it('leaves the memory and the machines alone', () => {
    const r = after('PRODI holds about 14TB, DEVI about 5TB\nThe JDE web and logic servers take about 2TB each')
    expect([part(r, 'PRODI').memoryGB, part(r, 'DEVI').memoryGB, device(r, 'Power S914').memoryGB, device(r, 'PowerEdge R660 1').memoryGB]).toEqual([128, 48, 256, 512])
  })
})

describe('other things said later', () => {
  it.each([
    ['PRODI is up to 160GB now', 'PRODI', { memoryGB: 160 }],
    ['We bumped PRODI to 4 cores last month', 'PRODI', { cores: 4 }],
    ['PRODI went from 128 to 160GB of memory in the spring', 'PRODI', { memoryGB: 160 }],
    ['> PRODI is now on 7.4 TR8', 'PRODI', { osVersion: '7.4 TR8' }],
    ['DEVI was upgraded to 7.5 in June', 'DEVI', { osVersion: '7.5' }],
    ['The web and logic boxes are 8 vCPU and 64GB each', 'JD Edwards web', { virtualProcessors: 8, memoryGB: 64 }],
    ['PRODI: now 4 cores / 192GB / 14TB', 'PRODI', { cores: 4, memoryGB: 192 }],
    ['We moved PRODI to V7R5M0 over Easter', 'PRODI', { osVersion: '7.5' }],
    ['PRODI is on IBM i 7.4 now', 'PRODI', { osVersion: '7.4' }],
    ['PRODI is at TR11 now', 'PRODI', { osVersion: '7.3 TR11' }],
    ['PRODI 4 cores now, DEVI 2', 'DEVI', { cores: 2 }],
    ['JDE logic is 8 vCPUs, 64GB', 'JD Edwards logic', { virtualProcessors: 8, memoryGB: 64 }],
  ] as [string, string, object][])('%s', (line, name, want) => {
    const r = after(line)
    expect(part(r, name)).toMatchObject(want)
    expect(names(r)).toEqual(NAMES)
    expect(r.questions.join(' ')).not.toMatch(/disagree/)
    expect(unread(r)).toBe('')
  })
  it('keeps the first figure and asks when nothing says which is newer', () => {
    const r = after('PRODI has 96GB')
    expect(part(r, 'PRODI').memoryGB).toBe(128)
    expect(r.questions.join(' ')).toMatch(/disagree about PRODI.*128 GB.*96 GB/)
  })
  it.each([
    ['The S914 has 512GB now', 'Power S914', { memoryGB: 512 }],
    ['R660s were upgraded to 768GB each', 'PowerEdge R660 2', { memoryGB: 768 }],
    ['The V5030 is at 88% now', 'Storwize V5030', { usableTB: 40, usedTB: 35.2 }],
  ] as [string, string, object][])('%s', (line, name, want) => expect(device(after(line), name)).toMatchObject(want))
  it('asks when two sizes of the same machine disagree', () => {
    const r = after('The S914 has 512GB')
    expect(device(r, 'Power S914').memoryGB).toBe(256)
    expect(r.questions.join(' ')).toMatch(/disagree about Power S914/)
  })
  it('does not take a plan for a fact', () => {
    const r = after('PRODI will go to 5 cores in January\nThey want to move DEVI to 7.5 next year')
    expect([part(r, 'PRODI').cores, part(r, 'DEVI').osVersion]).toEqual([3, '7.3'])
  })
  it('a target for the development partition is not a target for the business', () => {
    const w = after('PRODI has to be back within 4 hours\nDEVI can be down for a week').env.workloads[0]!
    expect(w.rtoTargetMin).toBe(240)
  })
  it('how long a restore took last year is not a target', () => {
    const r = after('PRODI and DEVI were restored in 9 hours last year')
    expect(r.env.workloads[0]!.rtoTargetMin).toBeUndefined()
    expect(unread(r)).toMatch(/9 hours/)
  })
  it.each(['PRODI used to have 14TB', 'They think PRODI has maybe 14TB'])('does not record what is past or in doubt: %s', (line) => {
    const r = after(line)
    expect(data(r)).toEqual({})
    expect(unread(r)).toMatch(/14TB/)
  })
  it('a newer target replaces the older one, and two bare ones raise a question', () => {
    expect(after('JDE can be down 4 hours at most\nJDE now has to be back within 2 hours').env.workloads[0]!.rtoTargetMin).toBe(120)
    const r = after('JDE can be down 4 hours at most\nJDE has to be back within 2 hours')
    expect(r.env.workloads[0]!.rtoTargetMin).toBe(240)
    expect(r.questions.join(' ')).toMatch(/disagree about JD Edwards/)
  })
})

describe('one thing, one drawing', () => {
  it.each(['The JDE web and logic servers are due a refresh', 'The JDE web server is slow on Mondays', 'JDE web and logic servers are backed up by Veeam', 'The two JDE web and logic VMs sit on the R660s'])('%s', (line) => {
    const r = after(line)
    expect(names(r)).toEqual(NAMES)
    expect(r.env.workloads.filter((w) => /JD Edwards/.test(w.name))).toHaveLength(1)
  })
  it('draws another one when the text says there is another', () => {
    const r = after('There is another JDE web server with 3TB'), web = r.env.partitions.filter((p) => /web/i.test(p.name))
    expect(web).toHaveLength(2)
    expect(web.map((p) => p.storage[0]?.usableTB)).toEqual([undefined, 3])
    expect(web[1]!.assumed.length).toBeGreaterThan(0)
  })
})

describe('misreadings found on the way', () => {
  it('a new LPAR does not take the place of an unnamed server', () => {
    const r = after('There is a second dev LPAR, DEV2I, with 2 cores and 32GB'), p = part(r, 'DEV2I')
    expect(names(r)).toEqual(['DEV2I', ...NAMES])
    expect([r.env.devices.find((x) => x.id === p.deviceId)!.name, p.cores, p.memoryGB]).toEqual(['Power S914', 2, 32])
  })
  it('two partitions are not two sites', () => {
    const r = after('total 19TB between PRODI and DEVI')
    expect(r.env.sites).toHaveLength(1)
    expect(unread(r)).toMatch(/19TB/)
  })
  it('a port speed is not memory', () => {
    const r = after('The R660s have 2 x 25Gb ports each')
    expect(device(r, 'PowerEdge R660 1').memoryGB).toBe(512)
    expect(r.questions.join(' ')).not.toMatch(/disagree/)
  })
  it('the size of the web and logic hosts does not land on the Power server', () => expect(after('').questions.join(' ')).not.toMatch(/disagree/))
  it('two data figures for one partition are not added up or guessed at', () => {
    const r = after("PRODI's database is 11TB, the rest is IFS, 3TB")
    expect([part(r, 'PRODI').memoryGB, data(r)]).toEqual([128, {}])
    expect(unread(r)).toMatch(/11TB.*3TB/)
  })
  it('a rough figure close to an exact one is no disagreement', () => expect(after('PRODI has 8.8TB\nPRODI is roughly 8TB').questions.join(' ')).not.toMatch(/disagree/))
  it('a credit union is not a banking package', () => expect(readWith('Oakhurst Credit Union\n\nOne Power S914 in Boulder with IBM i 7.4', real).env.software.map((x) => x.productId)).toEqual([]))
})

describe('disks inside the server', () => {
  it('counts them as room on the server, and memory stays memory', () => {
    const c = readWith('Dayton is the DR site.\nThere is an old Power S814 in Dayton, 4 cores, 128GB, 4TB of internal disk', real).env.devices[0]!.config
    expect([c.coresInstalled, c.memoryGB, c.usableTB]).toEqual([4, 128, 4])
  })
  it('keeps the data of a partition that has no array', () => {
    const r = readWith('One Power S814 running IBM i 7.2 with Infor ERP.\nInternal disks, one LTO-6 tape drive. It has about 900GB of data', real), p = r.env.partitions[0]!
    expect(p.storage).toEqual([{ deviceId: p.deviceId, via: 'internal', usableTB: 0.9 }])
  })
  it('asks what holds the data when no storage is described at all', () => {
    expect(readWith('One Power S914 with two LPARs: PRODI and DEVI, both IBM i 7.4\nPRODI holds 14TB', real).questions.join(' ')).toMatch(/PRODI holds 14 TB.*no storage/)
  })
})

describe('a number nobody used is not passed off as read', () => {
  it.each([
    ['PRODI has 14TB, backs up 3TB a night', /3TB a night/],
    ['PRODI and DEVI share 19TB', /19TB/],
    ['PRODI runs at 70% CPU', /70% CPU/],
    ['Latency on PRODI is 4 ms', /4 ms/],
    ['The JDE web and logic servers grow 300GB a year', /300GB a year/],
  ])('%s', (line, want) => expect(unread(after(line))).toMatch(want))
  it('says nothing when every figure was used', () => expect(unread(after('PRODI has 14TB\nBRMS saves PRODI every night, kept 30 days\nJDE can be down 4 hours at most, can lose 15 minutes of data'))).toBe(''))
})

describe('the samples say enough for a first drill', () => {
  it.each([
    ['distributor', 'PRODI', true], ['hospital', 'hildb01', true], ['manufacturer', 'torhana1', true], ['bank', 'PRDA', true],
    ['freight', 'Production IBM i', false], // nothing else there can run IBM i, so how soon a server could be found is the honest question
  ] as const)('%s: losing the server under %s', (id, name, timed) => {
    const r = readWith(SAMPLES.find((s) => s.id === id)!.text, real), p = part(r, name), w = r.env.workloads.find((x) => x.members.some((m) => m.partitionId === p.id))!
    const back = drill(r.env, real, [{ kind: 'device', id: p.deviceId }]).workloads.find((x) => x.workloadId === w.id)!.recovery!
    expect(!!back.rtoMin).toBe(timed)
    expect(back.needs.join(' ')).not.toMatch(/How much data/)
    expect(r.questions.join(' ')).not.toMatch(/disagree/)
  })
})
