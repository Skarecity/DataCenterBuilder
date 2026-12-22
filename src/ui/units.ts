/** The engine and the catalog speak metric. Readers who chose US units see miles, in every sentence and not only in some. */
const KM_PER_MILE = 1.609344
const round = (km: number) => { const m = km / KM_PER_MILE; return (m >= 10 ? Math.round(m) : Math.round(m * 10) / 10).toLocaleString('en-US') }
const miles = (km: number) => { const m = round(km); return `${m} ${m === '1' ? 'mile' : 'miles'}` }
export const distance = (km: number, us: boolean) => (us ? miles(km) : `${km.toLocaleString('en-US')} km`)

const NUMBER = String.raw`\d[\d,]*(?:\.\d+)?`
// "10 km optics" is the name of a part, not a distance somebody has to picture.
const RANGE = new RegExp(String.raw`(?:(${NUMBER})( to | and |-))?\b(${NUMBER}) km\b(?! (?:optic|transceiver|long))`, 'g')
const value = (s: string) => Number(s.replace(/,/g, ''))
export const inMiles = (text: string) => text.replace(RANGE, (_, from: string | undefined, join: string | undefined, to: string) => `${from ? round(value(from)) + join : ''}${miles(value(to))}`)

/** Every sentence in a result from the engine, in the reader's units. Functions and numbers stay as they are. */
export function spoken<T>(v: T, us: boolean): T {
  if (!us) return v
  const walk = (x: unknown): unknown => (typeof x === 'string' ? inMiles(x) : Array.isArray(x) ? x.map(walk) : x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)])) : x)
  return walk(v) as T
}
