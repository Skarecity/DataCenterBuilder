import { describe, expect, it } from 'vitest'
import { distance, inMiles, spoken } from '@/ui/units'

describe('distances in the reader\'s units', () => {
  it('turns every distance in a sentence into miles', () => {
    expect(inMiles('Dayton is 115 km away, past the 100 km limit.')).toBe('Dayton is 71 miles away, past the 62 miles limit.')
    expect(inMiles('Works at 5 to 10 km, or 1,609.3 km.')).toBe('Works at 3.1 to 6.2 miles, or 1,000 miles.')
  })
  it('leaves other text alone', () => {
    for (const s of ['10 km optics', '5 µs per km', '32 Gb', 'Nothing here']) expect(inMiles(s)).toBe(s)
  })
  it('changes sentences deep inside a result and nothing else', () => {
    const apply = () => 1, r = { list: [{ text: '10 km', n: 10, apply }] }
    expect(spoken(r, true)).toEqual({ list: [{ text: '6.2 miles', n: 10, apply }] })
    expect(spoken(r, false)).toBe(r)
  })
  it('says one distance the same way everywhere', () => { expect([distance(115, true), distance(115, false), distance(1.6, true)]).toEqual(['71 miles', '115 km', '1 mile']) })
})
