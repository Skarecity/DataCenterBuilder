import { describe, expect, it } from 'vitest'
import { loadCatalog } from '@/catalog/node'
import { cannotRun } from '@/engine/findings/lifecycle'

/** Which mainframe runs which level, against the real library. */
const c = loadCatalog()
const runs = (os: string, v: string, on: string) => !cannotRun(c, os, v, on)
describe('mainframe levels', () => {
  it.each([
    ['ibm-zvm', '7.3', ['ibm-z14', 'ibm-z15', 'ibm-z16', 'ibm-z17'], ['ibm-z13']],
    ['ibm-zvm', '7.4', ['ibm-z15', 'ibm-z16', 'ibm-z17'], ['ibm-z14', 'ibm-z13']],
    ['ibm-zvm', '7.5', ['ibm-z16', 'ibm-z17'], ['ibm-z15', 'ibm-z14', 'ibm-z13']],
    ['ibm-zos', '2.5', ['ibm-z13', 'ibm-z14', 'ibm-z15', 'ibm-z16'], []],
    ['ibm-zos', '3.1', ['ibm-z14', 'ibm-z15', 'ibm-z16', 'ibm-z17'], ['ibm-z13']],
    ['ibm-zos', '3.2', ['ibm-z15', 'ibm-z16', 'ibm-z17'], ['ibm-z14', 'ibm-z13']],
  ])('%s %s', (os, v, yes, no) => {
    for (const m of yes) expect(cannotRun(c, os, v, m), m).toBeUndefined()
    for (const m of no) expect(runs(os, v, m), m).toBe(false)
  })
})
