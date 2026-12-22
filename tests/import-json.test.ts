import { describe, expect, it } from 'vitest'
import { aiPrompt, importJson } from '@/import'
import { loadCatalog } from '@/catalog/node'
import { northgate, northgateInput } from './fixtures'
import { read, small, sound } from './import-catalog'

const minimal = { schema: 1, name: 'Quill', sites: [{ id: 'hq', name: 'HQ', role: 'production' }], devices: [{ id: 'p', name: 'PROD', siteId: 'hq', label: 'IBM Power S924' }] }
const text = (x: unknown) => JSON.stringify(x, null, 2)

describe('importJson', () => {
  it('reads back what was saved', () => { expect(sound(importJson(text(northgate()))).env).toEqual(northgate()) })
  it.each([
    ['a code fence', `\`\`\`json\n${text(minimal)}\n\`\`\``],
    ['words around it', `Here is the result:\n\n\`\`\`\n${text({ environment: minimal })}\n\`\`\`\nLet me know if you need more.`],
    ['no fence, with words', `Sure. ${text(minimal)} Hope that helps.`],
    ['trailing commas and comments', text(minimal).replace(/"p"/, '"p" /* the big one */').replace(/\}\s*\]\s*\}$/, '},\n],\n}')],
    ['curly quotes', text(minimal).replace(/"/g, (_, i: number) => (i % 2 ? '\u201C' : '\u201D'))],
  ])('accepts %s', (_, t) => { expect(sound(importJson(t)).env.devices.map((x) => x.name)).toEqual(['PROD']) })

  it('is used by importText when an answer is pasted among other words, and finds the products', () => {
    const r = read(`The assistant said:\n\`\`\`json\n${text({ environment: minimal, questions: ['How old is it?'], unread: ['Lunch at noon'] })}\n\`\`\``)
    expect(r.env.devices[0]).toMatchObject({ productId: 'ibm-power-s924' })
    expect(r.questions).toEqual(['How old is it?'])
    expect(r.unread.map((u) => u.text)).toEqual(['Lunch at noon'])
  })

  it('repairs what can only mean one thing, and says so', () => {
    const r = sound(importJson(text({
      ...minimal, devices: [{ id: 'p', name: 'PROD', siteId: 'HQ', label: 'S924', config: { coresInstalled: '8', memoryGB: '512' } }, { id: 'p', name: 'SAN', siteId: 'hq', label: 'SAN24B' }],
      links: [{ id: 'l', a: 'PROD', b: 'SAN', kind: 'fc', purpose: 'san' }],
    })))
    expect(r.env.devices[0]!.config).toMatchObject({ coresInstalled: 8, memoryGB: 512 })
    expect(new Set(r.env.devices.map((x) => x.id)).size).toBe(2)
    expect(r.env.links[0]).toMatchObject({ a: r.env.devices[0]!.id, b: r.env.devices[1]!.id })
    expect(r.assumed.map((a) => a.text).join('\n')).toMatch(/already used/)
  })
  it('drops what points at nothing, and lists it', () => {
    const r = sound(importJson(text({ ...minimal, partitions: [{ id: 'x', name: 'PRODI', deviceId: 'gone', kind: 'lpar' }], links: [{ id: 'l', a: 'p', b: 'nowhere', kind: 'fc', purpose: 'san' }] })))
    expect([r.env.partitions, r.env.links]).toEqual([[], []])
    expect(r.unread.map((u) => u.text).join('\n')).toMatch(/PRODI/)
  })
  it.each<[string, string, RegExp]>([
    ['no JSON', 'I could not do that.', /no JSON in this text/],
    ['an answer cut short', text(minimal).slice(0, 120), /stops before the end/],
    ['a list', '[{"a":1}] {', /./],
    ['something else', '{"recipe":"soup"}', /does not describe a data center/],
    ['a newer file', text({ ...minimal, schema: 2 }), /newer version/],
    ['a wrong value', text({ ...minimal, protections: [{ id: 'x', name: 'Tape', kind: 'magic', scope: {} }] }), /protection "Tape": kind must be one of/],
  ])('explains %s in plain words', (_, t, want) => {
    expect(() => importJson(t)).toThrow(want)
    try { importJson(t) } catch (e) { expect((e as Error).message).not.toMatch(/Zod|undefined|\[object|Unexpected token/) }
  })
})

describe('an assistant\'s answer is finished the way notes are', () => {
  const site = (id: string, role: string, more = {}) => ({ id, name: id.toUpperCase(), role, ...more }), box = (id: string, siteId: string, label: string, more = {}) => ({ id, name: id.toUpperCase(), siteId, label, ...more })
  const real = loadCatalog(), answer = (environment: object) => sound(importJson(text({ environment: { schema: 1, name: 'Quill', ...environment }, questions: ['How old is it?'], unread: [] }), real))
  const base = { sites: [site('hq', 'production')], devices: [box('p', 'hq', 'IBM Power S924'), box('fs', 'hq', 'IBM FlashSystem 5200'), box('a', 'hq', 'IBM SAN24B-6'), box('b', 'hq', 'IBM SAN24B-6')], partitions: [{ id: 'erp', name: 'ERP', deviceId: 'p', kind: 'lpar', osVersion: 'IBM i 7.4' }] }

  it('finds the array each partition uses and draws the ordinary cabling, marked as guesses', () => {
    const e = answer(base).env, san = e.links.filter((l) => l.purpose === 'san')
    expect(e.partitions[0]!.storage).toMatchObject([{ deviceId: 'fs' }])
    expect(new Set(san.map((l) => l.fabric))).toEqual(new Set(['A', 'B']))
    expect(san.every((l) => l.assumed.length)).toBe(true)
    expect(e.links.some((l) => l.purpose === 'lan')).toBe(true)
  })
  it('never doubles a path the answer gives', () => {
    const e = answer({ ...base, links: [{ id: 'one', a: 'p', b: 'a', kind: 'fc', purpose: 'san' }] }).env
    expect(e.links.filter((l) => l.purpose === 'san' && [l.a, l.b].includes('p')).map((l) => l.id)).toEqual(['one'])
  })
  it('says the same guess about many cables once', () => { expect(answer(base).assumed.filter((a) => /connections are drawn the usual way/.test(a.text)).length).toBeGreaterThan(0) })
  it('counts identical machines, and points at all of them', () => {
    const e = answer({ ...base, devices: [...base.devices, box('esx', 'hq', 'Dell R740', { count: 4, name: 'ESX host' })], protections: [{ id: 'v', name: 'Veeam', kind: 'backup-disk', scope: { deviceIds: ['esx'] } }] }).env
    expect(e.devices.filter((x) => x.productId === 'dell-poweredge-r740').map((x) => x.name)).toEqual(['ESX host 1', 'ESX host 2', 'ESX host 3', 'ESX host 4'])
    expect(e.protections[0]!.scope.deviceIds).toHaveLength(4)
  })
  it('takes a circuit between buildings, and to a cloud', () => {
    const e = answer({ ...base, sites: [site('hq', 'production'), site('dr', 'dr'), site('azure', 'cloud', { kind: 'cloud', providerId: 'azure' })], devices: [...base.devices, box('q', 'dr', 'IBM Power S914')],
      links: [{ id: 'mpls', a: 'hq', b: 'dr', kind: 'wan', purpose: 'wan', speedGb: 1 }, { id: 'er', a: 'hq', b: 'azure', kind: 'wan', purpose: 'cloud', speedGb: 10 }] }).env
    const at = (id: string) => e.devices.find((x) => x.id === id)!.siteId, far = e.links.filter((l) => at(l.a) !== at(l.b))
    expect(far.map((l) => [[at(l.a), at(l.b)].sort().join(' '), l.speedGb])).toEqual(expect.arrayContaining([['dr hq', 1], ['azure hq', 10]]))
  })
  it('knows which Db2 a mainframe runs, and reads a model given in words', () => {
    const e = answer({ sites: [site('hq', 'production')], devices: [box('z', 'hq', 'IBM z16 Model A02')], partitions: [{ id: 'zos', name: 'PRODA', deviceId: 'z', kind: 'lpar', osVersion: 'z/OS 2.5' }], software: [{ id: 'db', label: 'DB2', on: { kind: 'partition', id: 'zos' } }] }).env
    expect([e.devices[0]!.productId, e.software[0]!.productId]).toEqual(['ibm-z16-a02', 'ibm-db2-zos'])
  })
  it('never lets a copy cover everything because the system it names is missing', () => {
    const with_ = (scope: object) => answer({ ...base, protections: [{ id: 'm', name: 'MIMIX', kind: 'logical-replication', scope }] })
    const gone = with_({ partitionIds: ['TEST-LPAR'], deviceIds: [] })
    expect(gone.env.protections).toEqual([])
    expect(JSON.stringify(gone)).toMatch(/MIMIX: TEST-LPAR is not in the answer/)
    const half = with_({ partitionIds: ['erp', 'TEST-LPAR'] })
    expect(half.env.protections[0]!.scope).toEqual({ partitionIds: ['erp'], deviceIds: [] })
    expect(JSON.stringify(half)).toMatch(/TEST-LPAR is not in the answer/)
    expect(with_({ partitionIds: [], deviceIds: [] }).env.protections[0]!.scope).toEqual({ partitionIds: [], deviceIds: [] })
  })
  it('knows the database by the maker alone, and the clouds by name', () => {
    const e = answer({ ...base, sites: [...base.sites, { id: 'c', name: 'Azure East US', role: 'dr', kind: 'cloud' }, { id: 'v', name: 'PowerVS Dallas', role: 'cloud', kind: 'cloud', providerId: 'powervs' }], software: ['Oracle', 'Oracle RAC', 'Oracle 19c EE', 'Oracle Linux', 'Oracle EBS'].map((label, i) => ({ id: `s${i}`, label, on: { kind: 'environment' } })) }).env
    expect(e.software.map((x) => x.productId)).toEqual(['oracle-database', 'oracle-database', 'oracle-database', 'oracle-linux', 'oracle-ebs'])
    expect(e.sites.slice(-2).map((x) => x.providerId)).toEqual(['azure', 'ibm-power-virtual-server'])
  })
  it('names what makes a copy, not the machine it lands on', () => {
    const made = (name: string, origin = '', kind = 'backup-disk') => answer({ ...base, protections: [{ id: 'p', name, kind, scope: { partitionIds: [], deviceIds: [] }, origin }] }).env.protections[0]!.productId
    expect(made('BRMS to TS4300', '', 'backup-tape')).toBe('ibm-brms')
    expect(made('Veeam to StoreOnce')).toBe('veeam')
    expect(made('Nightly backups to StoreOnce', 'Veeam 12.1 to a StoreOnce at Bradford')).toBe('veeam')
    expect(made('Backups to Rubrik')).toBe('rubrik')
    expect(made('Backups to StoreOnce')).toBeUndefined()
    expect(made('Metro Mirror', 'Metro Mirror between them, no GDPS', 'sync-mirror')).not.toBe('ibm-gdps')
  })
  it('keeps a level of one digit', () => {
    const levels = answer({ ...base, partitions: ['RHEL 8', 'SLES 15 SP5', 'AIX 7.3', 'Windows Server 2012 R2'].map((osVersion, i) => ({ id: `q${i}`, name: `Q${i}`, deviceId: base.devices[0]!.id, osVersion })) }).env.partitions
    expect(levels.map((p) => [p.osId, p.osVersion])).toEqual([['red-hat-enterprise-linux', '8'], ['suse-sles', '15 SP5'], ['ibm-aix', '7.3'], ['windows-server', '2012 R2']])
  })
  it('takes an application as the systems that run it', () => {
    const e = answer({ ...base, workloads: [{ id: 'jde', name: 'JDE', members: [{ partitionId: 'erp', tier: 'all' }] }], protections: [{ id: 'm', name: 'MIMIX', kind: 'logical-replication', scope: { partitionIds: ['JDE'] } }] }).env
    expect(e.protections[0]!.scope.partitionIds).toEqual(['erp'])
  })
  it('leaves a saved file alone, even one with nothing the library knows', () => {
    const saved = importJson(text({ ...minimal, devices: [{ id: 'x', name: 'Box', siteId: 'hq', label: 'Homemade server', category: 'server' }] })).env
    expect(importJson(JSON.stringify(saved), real).env).toEqual(saved)
  })
})

describe('aiPrompt', () => {
  const p = aiPrompt('They have one S924.\nNo DR.')
  it('carries the notes, the rules and every field of the model', () => {
    expect(p).toContain('They have one S924.\nNo DR.')
    expect(p).toMatch(/Use only what the text says/)
    for (const k of [...Object.keys(northgateInput).filter((x) => x !== 'schema'), 'distanceKm', 'coresActive', 'osVersion', 'rpoTargetMin', 'fabric', 'lastTested', 'immutable']) expect(p).toContain(k)
  })
  it('describes how often tapes leave the building', () => { expect(p.match(/offsiteEveryMin/g)!.length).toBeGreaterThanOrEqual(2) })
  it('stays short enough to paste', () => { expect(p.length).toBeLessThan(12000) })
  it('describes a shape that importJson accepts', () => { expect(small.product('ibm-power-s924')).toBeDefined(); expect(() => importJson(text({ environment: northgateInput, questions: [], unread: [] }))).not.toThrow() })
})
