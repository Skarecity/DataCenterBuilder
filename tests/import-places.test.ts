import { beforeAll, describe, expect, it } from 'vitest'
import type { Catalog } from '@/catalog/load'
import { loadCatalog } from '@/catalog/node'
import { type ImportResult } from '@/import'
import { read as readWith } from './import-catalog'

/** Where things are, in the many ways people say it. */
let real: Catalog
beforeAll(() => { real = loadCatalog() })
const read = (t: string) => readWith(t, real)
const unread = (r: ImportResult) => r.unread.map((u) => u.text).join(' | ')
const own = (r: ImportResult) => Object.fromEntries(r.env.sites.filter((s) => s.kind !== 'cloud').map((s) => [s.name, s.role]))
/** Which model stands where: "Columbus: s1022". */
const where = (r: ImportResult) => {
  const out: Record<string, string[]> = {}
  for (const x of r.env.devices) if (x.productId) (out[r.env.sites.find((s) => s.id === x.siteId)!.name] ??= []).push(x.productId.replace(/^(?:ibm-power|ibm|dell-poweredge|dell)-/, ''))
  for (const v of Object.values(out)) v.sort()
  return out
}
const TWO = { Columbus: ['s1022'], Dayton: ['s914'] }

describe('the place that production runs in', () => {
  it('reads what the coordinator reported, with nothing left over', () => {
    const r = read('Columbus runs production on a Power S1022 with IBM i 7.5. Mimix replicates to Dayton every 15 minutes. Dayton has an older S914.')
    expect(own(r)).toEqual({ Columbus: 'production', Dayton: 'dr' })
    expect(where(r)).toEqual(TWO)
    expect(r.unread).toEqual([])
    expect(r.env.protections.map((p) => [p.kind, p.everyMin])).toEqual([['logical-replication', 15]])
  })
  it.each([
    'Production is in Columbus on an S1022. DR is in Dayton on an S914.',
    'Prod sits in Columbus on an S1022. Dayton has an S914 for DR.',
    'Columbus is our primary. It has an S1022. MIMIX to Dayton. Dayton has an S914.',
    'We run out of Columbus. One S1022. Mimix replicates to an S914 in Dayton.',
    "We're headquartered in Columbus, where the data center is. S1022 there. MIMIX to an S914 in Dayton.",
    'Columbus hosts production on an S1022. Dayton is DR with an S914.',
    'Everything runs in Columbus on an S1022. Mimix replicates to an S914 in Dayton.',
    'Our data center is in Columbus. S1022. Dayton has an S914 for DR',
    'Columbus is where production runs, on an S1022. Dayton gets the copies on an S914.',
    'Production lives in Columbus: S1022 with IBM i 7.5. DR in Dayton: S914',
    'Columbus OH runs prod, Dayton OH is dr. S1022 in Columbus, S914 in Dayton',
    'Our main systems are in Columbus: an S1022. The DR box is in Dayton: an S914',
    'We operate from Columbus with an S1022. DR to Dayton on an S914',
    'Headquarters is in Columbus and that is where the S1022 sits. S914 in Dayton for DR.',
    'S1022 in Columbus, Ohio. S914 in Dayton, Ohio for DR',
    'The production box is in Columbus, an S1022. The recovery box is in Dayton, an S914.',
    'Columbus is home to production on an S1022. Failover goes to Dayton, which has an S914.',
    'The Columbus data center runs production on an S1022. The Dayton data center is for DR and has an S914.',
    'Dayton is the backup data center with an S914. Columbus is the live one with an S1022.',
    'S1022 at the Columbus office runs production. An S914 at the Dayton office is for DR.',
    'WE HAVE A S1022 IN COLUMBUS. MIMIX TO A S914 IN DAYTON',
    'prod in columbus on an s1022, dr in dayton on an s914',
    'columbus runs prod on an s1022. mimix replicates to dayton. dayton has an s914',
  ])('%s', (t) => {
    const r = read(t)
    expect(where(r), t).toEqual(TWO)
    expect(Object.keys(own(r)).sort(), t).toEqual(['Columbus', 'Dayton'])
    expect(own(r).Columbus, t).toBe('production')
    expect(own(r).Dayton, t).toMatch(/^(?:dr|backup)$/)
    expect(unread(r), t).not.toMatch(/columbus|dayton|ohio/i)
  })
  it('keeps names of two words and a saint whole', () => {
    const r = read('St. Louis runs production on two S1022s. Kansas City is the failover site with one S924.')
    expect(where(r)).toEqual({ 'St. Louis': ['s1022', 's1022'], 'Kansas City': ['s924'] })
    expect(own(r)).toEqual({ 'St. Louis': 'production', 'Kansas City': 'dr' })
  })
  it('puts one of two machines at each place', () => {
    for (const t of ['Two S1022s, one in Columbus and one in Dayton', 'We have two S1022s: one in Columbus, the other in Dayton', '2 S1022, one at Columbus and one at Dayton']) expect(where(read(t)), t).toEqual({ Columbus: ['s1022'], Dayton: ['s1022'] })
  })
  it('reads a list with the place in front of each line', () => {
    const r = read('Columbus: S1022, FS7300\nDayton: S914')
    expect(where(r)).toEqual({ Columbus: ['flashsystem-7300', 's1022'], Dayton: ['s914'] })
    expect(where(read('Main site: Columbus. S1022\nDayton: S914'))).toEqual(TWO)
  })
  it.each([
    // a client, a person, a department or an application that runs or has something is not a place
    ['Acme runs production on a Power S1022 in Columbus. DR in Dayton on an S914.', ['Columbus', 'Dayton']],
    ['Client: Brightwater Foods\nBrightwater runs production on a Power S1022. DR is in Dayton on an S914.', ['Dayton', 'Main site']],
    ['PRODI runs production on a Power S1022', ['Main site']],
    ['Finance runs on an S914 and everything else on an S1022', ['Main site']],
    ['Storage: FS7300\nCompute: S1022\nBackup: TS4300', ['Main site']],
    ['Payroll: S1022\nFinance: S914', ['Main site']],
    ['We have 40 users in Toledo. S1022 in Columbus', ['Columbus']],
    ['Our IBM rep lives in Chicago. S1022 in Columbus', ['Columbus']],
    ['We met in Chicago in June. S1022 in Columbus', ['Columbus']],
    ['Headquartered in Chicago but the data center is in Columbus. S1022.', ['Columbus']],
    ['S1022 with IBM i 7.5. The upgrade is due in October', ['Main site']],
    ['S1022 in Production, S914 in Test', ['Main site']],
    ['The reports are written in German. One S1022', ['Main site']],
    ['Production runs in Active Memory Expansion mode on an S1022', ['Main site']],
    ['Dana runs production support. One S1022', ['Main site']],
  ])('%s', (t, names) => { const r = read(t); expect(Object.keys(own(r)).sort(), t).toEqual([...names].sort()) })
})

describe('places written in capitals or without them', () => {
  it.each([
    ['DR in OKC on an S914. S1022 in Dallas', { OKC: ['s914'], Dallas: ['s1022'] }],
    ['The OKC site has an S914. S1022 in Dallas', { OKC: ['s914'], Dallas: ['s1022'] }],
    ['S1022 in DFW. Mimix replicates to OKC. S914 in OKC', { OKC: ['s914'], DFW: ['s1022'] }],
    ['S1022 in Dallas. DR - OKC: S914', { OKC: ['s914'], Dallas: ['s1022'] }],
    ['the box in kansas city is an s914. s1022 in omaha', { 'Kansas City': ['s914'], Omaha: ['s1022'] }],
    ['prod is in st louis on an s1022, dr site is in fort wayne w/ an s914', { 'St Louis': ['s1022'], 'Fort Wayne': ['s914'] }],
    ['Prod in columbus on an S1022. Dr in tulsa on an S914', { Columbus: ['s1022'], Tulsa: ['s914'] }],
    ['the reno site has an s914, main site is in boise with an s1022', { Reno: ['s914'], Boise: ['s1022'] }],
  ])('%s', (t, places) => { const r = read(t); expect(where(r), t).toEqual(places); expect(unread(r), t).toBe('') })
  it.each([
    ['PRODI replicates to DFW with MIMIX. PRODI is on an S1022', 'DFW'], ['S1022 with IBM i 7.5. If it is lost we fail over to OKC', 'OKC'], ['s1022 with ibm i 7.5. mimix replicates to spokane every 15 minutes', 'Spokane'],
    ['s1022, ibm i 7.5, dr in tulsa', 'Tulsa'], ['s1022 with ibm i 7.5, mirrored to cedar rapids', 'Cedar Rapids'], ['s1022 ibm i 7.4 w/ mimix to boise', 'Boise'],
  ])('%s', (t, name) => { const r = read(t); expect(own(r)[name], t).toBe('dr'); expect(unread(r), t).toBe('') })
  it.each([
    'PRODI replicates to HAI with MIMIX. PRODI is on an S1022', 'S1022. JDE is in QA', 'S1022 with everything in RAID', 's1022 with ibm i 7.5. dr in progress', 's1022 with ibm i 7.5. dr in place but never tested', 's1022, dr in house', 's1022, the dr plan is in review', 's1022, backups replicate to tape',
    's1022, prod in rack 4', 's1022, mimix replicates to another box', 's1022, everything is mirrored to disk', 's1022, dr in name only', 's1022, everything replicates to azure', 's1022, prod runs in lpar 1', 's1022, we fail over to manual processes', 's1022. the whole site is on one ups', 's1022, dr in two buildings', 's1022, prod is in good shape',
    'S1022, prod is in the basement', 's1022, the db is mirrored to keep it safe', 's1022, dr in scope for next year', 's1022, the other site is empty',
  ])('makes no place of: %s', (t) => { const names = Object.keys(own(read(t))).filter((n) => !/^(?:Main|DR|Production|Second|Other) site$/i.test(n)); expect(names, t).toEqual([]) })
})

describe('copied to a name that may be a person', () => {
  const base = 'Production in Columbus. One Power S1022 with PRODI on IBM i 7.5.\n'
  it.each(['The data is copied to Dana', 'Everything is copied to Dana every Friday', 'The backups are copied to Dana every night', 'The database is copied to Marisol'])('asks about: %s', (t) => {
    const r = read(base + t), name = /to ([A-Z]\w+)/.exec(t)![1]!
    expect(own(r), t).toEqual({ Columbus: 'production' })
    expect(r.env.protections.filter((p) => p.toSiteId), t).toEqual([])
    expect(r.questions.join(' '), t).toContain(name)
    expect(unread(r), t).toContain(name)
  })
  it.each(['The report is copied to Dana', 'I copied Dana on the email', 'The invoice is copied to Dana'])('says nothing much about: %s', (t) => expect(own(read(base + t)), t).toEqual({ Columbus: 'production' }))
  it.each<[string, string]>([
    ['The data is copied to Dana, WV every night', 'Dana'], ['The data is copied to the Dana site every night', 'Dana'], ['The data is copied to an S914 in Dana', 'Dana'], ['The backups are copied to Dayton every night', 'Dayton'], ['The LPARs are copied to Dayton every hour', 'Dayton'],
  ])('takes the place when the words around it settle it: %s', (t, name) => expect(Object.keys(own(read(base + t))), t).toContain(name))
  it('takes it when it is a place elsewhere in the text', () => expect(Object.keys(own(read(`${base}The data is copied to Dana. We rent a colo in Dana.`)))).toEqual(['Columbus', 'Dana']))
})
