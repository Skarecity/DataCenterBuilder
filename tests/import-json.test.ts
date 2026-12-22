import { describe, expect, it } from 'vitest'
import { aiPrompt, importJson } from '@/import'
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
