import { describe, expect, it } from 'vitest'
import { checkReferences } from '@/model/environment'
import { northgate } from './fixtures'

describe('environment', () => {
  it('the shared fixture is internally consistent', () => expect(checkReferences(northgate())).toEqual([]))
  it('reports dangling references in plain words', () => {
    const e = northgate()
    e.partitions[1]!.deviceId = 'nope'
    e.devices[0]!.rackId = 'r9'
    expect(checkReferences(e)).toEqual(['PROD-S924 is in unknown rack r9', 'partition PRODI is on unknown device nope'])
  })
  it('reports duplicate ids', () => {
    const e = northgate()
    e.devices.push({ ...e.devices[0]! })
    expect(checkReferences(e)).toContain('id "p9" is used twice')
  })
})
