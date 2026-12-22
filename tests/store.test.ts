import { beforeEach, describe, expect, it } from 'vitest'
import { patch, remove } from '@/model/edit'
import { useStore } from '@/ui/store'
import { northgate } from './fixtures'

const s = () => useStore.getState(), first = useStore.getState()
beforeEach(() => useStore.setState(first, true))

describe('what the user has open', () => {
  it('a hand edit survives reading something else, one undo away', () => {
    s().load(northgate(), { text: 'notes' })
    s().edit(remove(s().env!, 'devices', 'fs'))
    const mine = s().env
    s().load({ ...northgate(), name: 'A sample' }, { text: 'sample' })
    expect([s().env!.name, s().text, s().edited]).toEqual(['A sample', 'sample', false])
    s().undo()
    expect([s().env === mine, s().text, s().edited]).toEqual([true, 'notes', true])
    s().undo()
    expect(s().env!.devices.some((d) => d.id === 'fs')).toBe(true)
  })
  it('typing more notes replaces the last reading without filling up undo', () => {
    s().load(northgate(), { text: 'a' })
    for (const text of ['ab', 'abc', 'abcd']) { s().setText(text); s().load(northgate(), { typed: true }) }
    expect(s().past).toHaveLength(0)
  })
  it('clearing can be undone', () => {
    s().load(northgate(), { text: 'notes' }); s().clear()
    expect([s().env, s().text]).toEqual([null, ''])
    s().undo()
    expect([s().env!.name, s().text]).toEqual([northgate().name, 'notes'])
  })
  it('a new client does not open on the last one\'s finding, faults or proposal', () => {
    s().load(northgate(), {}); s().set({ finding: 'x', faults: [{ kind: 'device', id: 'fs' }] }); s().toggleOption('second-server')
    s().load(northgate(), {})
    expect([s().finding, s().faults, s().applied, s().proposed]).toEqual([null, [], [], false])
  })
  it('an edit keeps the chosen changes and drops what was broken', () => {
    s().load(northgate(), {}); s().toggleOption('second-server'); s().set({ faults: [{ kind: 'device', id: 'fs' }] })
    s().edit(patch(s().env!, 'devices', 'fs', { u: 9 }))
    expect([s().applied, s().faults]).toEqual([['second-server'], []])
  })
})
