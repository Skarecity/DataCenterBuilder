import { describe, expect, it } from 'vitest'
import { modelKey } from '@/engine/model-keys'

describe('which body stands for which product', () => {
  it.each([
    ['ibm-san192c-6', 'san-director'], ['ibm-san768c-6', 'san-director'], ['ibm-san96c-6', 'san-switch-1u'], ['ibm-san256b-7', 'san-director'], ['ibm-san24b-6', 'san-switch-1u'],
    ['ibm-pcie3-expansion-emx0', 'pcie-drawer-4u'], ['cisco-catalyst-6500', 'lan-chassis-10u'], ['cisco-nexus-7000', 'lan-chassis-10u'], ['cisco-catalyst-9500', 'lan-switch-36q'],
    ['dell-poweredge-r640', 'x86-1u'], ['dell-poweredge-r740', 'x86-2u'], ['hpe-bladesystem-c7000', 'blade-chassis-7u'], ['cisco-ucs-c220-m5', 'x86-1u'],
  ])('%s is drawn as %s', (id, key) => expect(modelKey(id, 'server')).toBe(key))
})
