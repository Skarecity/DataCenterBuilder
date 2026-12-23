import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { read as readWith } from './import-catalog'

/** What is gone, was only a price, belongs to somebody else or was a slip of the tongue must never be drawn. */
const real = loadCatalog()
const read = (t: string) => readWith(t, real)
const used = (t: string) => { const { env } = read(t); return [...new Set([...env.devices, ...env.software, ...env.protections, ...env.workloads].map((x) => x.productId).filter(Boolean))] as string[] }
const sites = (t: string) => read(t).env.sites.map((s) => s.name).sort()

describe('gone', () => {
  it.each<[string, string]>([
    ['S1022 with IBM i 7.5. The DS8870 was binned last summer.', 'ibm-ds8870'], ['S1022 with IBM i 7.5. The old S814 went in January.', 'ibm-power-s814'], ['S1022. The S814 went last year.', 'ibm-power-s814'],
    ['S1022. The two FS9200s were traded in.', 'ibm-flashsystem-9200'], ['S1022. FS9200 recycled.', 'ibm-flashsystem-9200'], ['S1022. The FS9200 got recycled when the lease ended.', 'ibm-flashsystem-9200'], ['S1022. They got shot of the FS9200.', 'ibm-flashsystem-9200'],
    ['S1022. The FS9200 was given back to the leasing company.', 'ibm-flashsystem-9200'], ['S1022. FS9200 is powered down and waiting for pickup.', 'ibm-flashsystem-9200'], ['S1022. We tore out the FS9200 in March.', 'ibm-flashsystem-9200'], ['S1022 and an FS5200. The FS5200 replaced an FS9200.', 'ibm-flashsystem-9200'],
    ['S1022 and an FS5200, which replaced the FS9200.', 'ibm-flashsystem-9200'], ['S1022. The FS9200 was replaced by an FS5200.', 'ibm-flashsystem-9200'], ['S1022. MIMIX was turned off in November.', 'precisely-assure-mimix'], ['S1022. They turned MIMIX off in November over the license.', 'precisely-assure-mimix'],
    ['S1022 in Reno, S814 in Boise. MIMIX replicates to Boise. They switched MIMIX off in November.', 'precisely-assure-mimix'], ['S1022. Zerto was dropped when the contract ran out.', 'zerto'], ['S1022. A PowerVS trial ran for a month and was torn down.', 'ibm-power-virtual-server'],
    ['S1022. PowerVS was tried in the spring and shut down again.', 'ibm-power-virtual-server'], ['S1022. We killed off the FS9200 in 2022.', 'ibm-flashsystem-9200'], ['S1022. FS9200 (decommissioned)', 'ibm-flashsystem-9200'], ['S1022. FS9200 - decom, awaiting collection', 'ibm-flashsystem-9200'],
  ])('%s', (t, gone) => { const got = used(t); expect(got, t).toContain('ibm-power-s1022'); expect(got, t).not.toContain(gone) })
  it.each(['S1022 with an FS5200 that went in last January.', 'S1022. The FS5200 went live in March.', 'S1022. The FS5200 went in when the S814 went out.', 'S1022. An FS5200 replaced the old DS8870.', 'S1022. We turned on encryption on the FS5200.', 'S1022. The FS5200 took over from the DS8870 in 2021.'])('keeps what came instead: %s', (t) => { expect(used(t), t).toContain('ibm-flashsystem-5200') })
  it('makes no site of a room that was given up', () => {
    expect(sites('We moved DR out of the Duluth room last year. S1022 in Green Bay with IBM i 7.5.')).toEqual(['Green Bay'])
    expect(sites('S1022 in Green Bay. The Duluth data center was closed in 2022.')).toEqual(['Green Bay'])
    expect(sites('GREEN BAY\n- S1022\n\nDULUTH\n- closed in 2021, ignore\n')).toEqual(['Green Bay'])
    expect(sites('S1022 in Green Bay. Duluth is empty now.')).toEqual(['Green Bay'])
  })
})

describe('only wanted, priced or heard of', () => {
  it.each<[string, string]>([
    ["S1022.\nThey'd like to see pricing on an E1180.", 'ibm-power-e1180'], ["S1022. They'd love an FS5300.", 'ibm-flashsystem-5300'], ['S1022.\n\nThings they mentioned wanting: an FS5300 for the plant', 'ibm-flashsystem-5300'], ['S1022\n\nwants\n- an FS5300\n- less tape', 'ibm-flashsystem-5300'],
    ['S1022\n\nThey asked for\n- what an E1180 would look like\n- pricing for an FS5300', 'ibm-power-e1180'], ['S1022\n\nHeard but did not see\n- a second FS5300 on a pallet', 'ibm-flashsystem-5300'], ['S1022. We floated PowerVS and an FS5300.', 'ibm-flashsystem-5300'], ['S1022. An FS5300 was quoted but never bought.', 'ibm-flashsystem-5300'],
    ['S1022. They priced an FS5300 once and never bought it.', 'ibm-flashsystem-5300'], ['S1022. Next step for us is an FS5300.', 'ibm-flashsystem-5300'],
  ])('%s', (t, id) => { const got = used(t); expect(got, t).toContain('ibm-power-s1022'); expect(got, t).not.toContain(id) })
})

describe('somebody else, another time, or a slip', () => {
  it.each<[string, string[]]>([
    ['S1022. Storage is an FS5200, scratch that, an FS7300.', ['ibm-flashsystem-5200']], ['S1022. Storage is an FS5200, sorry, FS7300.', ['ibm-flashsystem-5200']], ['S1022. An FS5200, no, that was another client. Storage is an FS7300.', ['ibm-flashsystem-5200']],
    ['Systems Manager | Tarn Freight | 2018 - Present\nRuns two S1022 servers.\n\nOperator | Blyth Insurance | 2004 - 2018\nLooked after a z13 and a DS8870 with CICS.', ['ibm-z13', 'ibm-ds8870', 'ibm-cics']],
    ['IT manager, Tarn Freight (2018 to present). Two S1022 servers.\nSystems operator, Blyth Insurance, 2004 to 2018\nDS8870 and CICS.', ['ibm-ds8870', 'ibm-cics']],
    ['S1022 with AIX 7.3.\n\nCertifications: VMware VCP, AWS Solutions Architect', ['vmware-vsphere', 'aws']], ['S1022 with AIX 7.3.\nSkills: Commvault, NetBackup, Zerto', ['commvault', 'veritas-netbackup', 'zerto']],
    ['S1022. The contractor may offer Commvault, Zerto or an FS7300.', ['commvault', 'zerto', 'ibm-flashsystem-7300']], ['S1022. Responses shall include support for VMware and Commvault.', ['commvault', 'vmware-vsphere']],
    ['S1022. Another bank they know has a DS8870.', ['ibm-ds8870']], ['S1022. Hitachi were in last week pitching a VSP 5600.', ['hitachi-vsp-5600', 'hitachi-vsp-5000']],
  ])('%s', (t, never) => { const got = used(t); expect(got, t).toContain('ibm-power-s1022'); for (const x of never) expect(got, `${t}: ${x}`).not.toContain(x) })
  it('uses the model that was meant', () => { expect(used('S1022. Storage is an FS5200, scratch that, an FS7300.')).toContain('ibm-flashsystem-7300'); expect(used('S1022. Storage is an FS5200, sorry, FS7300.')).toContain('ibm-flashsystem-7300') })
})

describe('a place as a heading, however it is dressed up', () => {
  const at = (t: string) => { const { env } = read(t), out: Record<string, string[]> = {}; for (const x of env.devices) if (x.productId) (out[env.sites.find((s) => s.id === x.siteId)!.name.toLowerCase()] ??= []).push(x.productId); return out }
  const want = { 'baton rouge': ['ibm-power-s1022'], beaumont: ['ibm-power-s914'] }
  it.each([
    '* BATON ROUGE (main) *\n- S1022\n\n* BEAUMONT (DR) *\n- S914', '=== Baton Rouge ===\nS1022\n=== Beaumont (DR) ===\nS914', 'BATON ROUGE\nS1022\nBEAUMONT\nS914', 'Baton Rouge:\nS1022\nBeaumont:\nS914', '[Baton Rouge]\nS1022\n[Beaumont - DR]\nS914',
    'Baton Rouge, LA\n- S1022\nBeaumont, TX\n- S914', '1. Baton Rouge (HQ)\n   - S1022\n2. Beaumont (plant)\n   - S914', '> Baton Rouge\nS1022\n> Beaumont\nS914', '**Baton Rouge (HQ)**\n- S1022\n**Beaumont (plant)**\n- S914', 'baton rouge (main)\n- s1022\n\nbeaumont (dr)\n- s914',
  ])('%s', (t) => { expect(at(t), t).toEqual(want) })
  it('ends with the next heading that is not a place', () => { expect(at('BEAUMONT (DR)\n- S914\n\nBATON ROUGE (main)\n- S1022\n\nNotes\n- the FS5200 is full')).toEqual({ ...want, 'baton rouge': ['ibm-power-s1022', 'ibm-flashsystem-5200'] }) })
})
