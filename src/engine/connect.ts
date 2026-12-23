import type { Catalog } from '@/catalog/load'
import type { Environment, Link } from '@/model/environment'

/** What one connection can do: the speeds both ends share, what has to be plugged in, and how far that reaches. */
export interface Connection {
  a: number[]; b: number[] // Gb/s each machine can be ordered with; empty when the library does not say
  shared: number[] // slowest first
  speed?: number // the stated speed, or else the fastest both offer
  sure: boolean // both port lists come from a source, not from memory
  cable?: string
  problems: string[]
}

const SWITCH = new Set<string | undefined>(['san-switch', 'san-director', 'san-extension'])
/** A Fibre Channel port also runs at the two speeds below its own: a 32 Gb port at 16 and 8. The library lists every speed of a switch port, but only the cards on offer for a server or an array. */
const LADDER = [1, 2, 4, 8, 16, 32, 64, 128]
const fallback = (top: number) => LADDER.filter((x) => x <= top && x * 4 >= top)
const list = (x: number[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} or ${x.at(-1)}` : `${x[0]}`)

function speedsOf(catalog: Catalog, productId: string | undefined, l: Link, fc: boolean): { speeds: number[]; sure: boolean } {
  const p = catalog.product(productId), whole = SWITCH.has(p?.category)
  const ports = (p?.ports ?? []).filter((x) => (fc ? x.kind === 'fc' || x.kind === 'ficon' : l.kind === 'eth' && (x.kind === 'eth' || x.kind === 'iscsi' || x.kind === 'nvme-tcp')))
  const all = ports.flatMap((x) => (fc && !(whole && x.speedsGb.length > 1) ? x.speedsGb.flatMap(fallback) : x.speedsGb))
  return { speeds: [...new Set(all)].sort((x, y) => x - y), sure: ports.length > 0 && ports.every((x) => x.confidence !== 'estimated' && x.speedsGb.length > 0) }
}

/** Reach of the common shortwave optics over OM4 fiber, in meters, at the speeds the library has a source for. */
function reach(catalog: Catalog, speed: number): number | undefined {
  return speed === 16 ? catalog.limit('fc-16g-om4-m', 125) : speed === 32 ? catalog.limit('fc-32g-om4-m', 100) : speed === 64 ? catalog.limit('fc-64g-om4-m', 100) : undefined
}

function fibre(catalog: Catalog, l: Link, speed: number | undefined, lengthM: number | undefined): { cable: string; problem?: string } {
  const far = l.distanceKm !== undefined && l.distanceKm >= 0.5 ? l.distanceKm : undefined, longwave = catalog.limit('fc-lw-10km', 10)
  if (far !== undefined) {
    // Enough promises to keep the line full while the first answer is still on its way back: km x Gb/s / 2, plus 6.
    const credits = speed && ` To keep the line full at ${speed} Gb, each end needs about ${Math.ceil((far * speed) / 2 + 6).toLocaleString('en-US')} buffer credits.`
    if (far <= longwave) return { cable: `Longwave optics and single-mode fiber, which reach ${longwave} km.${credits || ''}` }
    return { cable: `Too far for ordinary longwave optics, which reach ${longwave} km. This needs extended optics, wavelength equipment (DWDM), or a gateway that carries Fibre Channel over IP.${credits || ''}` }
  }
  const m = speed && reach(catalog, speed), here = lengthM === undefined ? '' : ` The cable is about ${Math.max(1, Math.round(lengthM))} m in this layout.`
  if (!m) return { cable: `Shortwave optics and a multimode fiber pair at each end.${here}` }
  if (lengthM !== undefined && lengthM > m) return { cable: `Longwave optics and single-mode fiber.${here}`, problem: `At ${speed} Gb, shortwave optics reach ${m} m over OM4 fiber, and this cable is about ${Math.round(lengthM)} m.` }
  return { cable: `Shortwave optics and OM4 multimode fiber, which reach ${m} m at ${speed} Gb with clean connectors.${here}` }
}

/** Ethernet plugs come in kinds that do not fit each other, and optical ports do not settle on a speed by themselves. */
function ethernet(speed: number | undefined): string | undefined {
  if (!speed) return undefined
  return speed <= 10 ? 'Copper cable with RJ45 plugs, which reaches 100 m, or an optic at each end where the ports have SFP+ sockets. Both ends need the same kind.' : 'An optic at each end with fiber between them, or a short copper cable with the plugs built in. Both ends need the same speed and the same kind of plug.'
}

export function connection(env: Environment, catalog: Catalog, l: Link, lengthM?: number): Connection {
  const end = (id: string) => env.devices.find((d) => d.id === id), kindOf = (id: string) => end(id)?.category ?? catalog.product(end(id)?.productId)?.category
  const fc = l.kind === 'fc' || l.kind === 'ficon' || (l.kind === 'dark-fibre' && SWITCH.has(kindOf(l.a)) && SWITCH.has(kindOf(l.b))) // leased fiber between two storage switches carries Fibre Channel
  const a = speedsOf(catalog, end(l.a)?.productId, l, fc), b = speedsOf(catalog, end(l.b)?.productId, l, fc)
  const shared = a.speeds.filter((x) => b.speeds.includes(x)), speed = l.speedGb ?? (fc ? shared.at(-1) : undefined), problems: string[] = [], sure = a.sure && b.sure
  if (fc && a.speeds.length && b.speeds.length && !shared.length) problems.push(`These two share no speed. ${end(l.a)?.name} runs at ${list(a.speeds)} Gb, ${end(l.b)?.name} at ${list(b.speeds)} Gb.`)
  else if (l.speedGb && fc) for (const [d, x] of [[l.a, a], [l.b, b]] as const) if (x.speeds.length && !x.speeds.includes(l.speedGb)) problems.push(`The library lists no ${l.speedGb} Gb port for ${end(d)?.name}, only ${list(x.speeds)} Gb.`)
  const f = fc ? fibre(catalog, l, speed, lengthM) : undefined, cable = f?.cable ?? (l.kind === 'eth' ? ethernet(speed) : undefined)
  if (f?.problem) problems.push(f.problem)
  return { a: a.speeds, b: b.speeds, shared, ...(speed ? { speed } : {}), sure, ...(cable ? { cable } : {}), problems }
}
