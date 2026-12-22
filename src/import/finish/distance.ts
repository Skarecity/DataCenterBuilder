import type { Draft } from '../draft'
import { apart, type Town } from '../gazetteer'
import { candidates, stateName } from '../notes/cities'
import { NOUN } from '../notes/place-words'
import type { DSite } from '../types'

/** How far apart two sites are when nobody said so, but both are towns that exist. A distance the client gave is never touched. */
export function settleDistances(d: Draft, main: DSite) {
  const from = townsOf(main)
  if (!from.length) return
  for (const s of d.sites) {
    if (s === main || s.kind === 'cloud' || s.distanceKm !== undefined) continue
    const to = townsOf(s)
    if (!to.length) continue
    const likely = apart(from[0]!, to[0]!), nearest = Math.min(...from.flatMap((a) => to.map((b) => apart(a, b))))
    if (likely > nearest * 1.3 + 10) { // Boston and Portland: Maine is around the corner, Oregon is an ocean away
      const unsure = to.length > 1 ? { name: s.name!, at: to } : { name: main.name!, at: from }
      if (s.role !== 'branch') d.ask(3, `Which ${unsure.name} is it: ${stateName(unsure.at[0]!)} or ${stateName(unsure.at[1]!)}? The distance decides which kinds of copy are possible.`)
      continue
    }
    if (likely < 1) continue
    s.distanceKm = likely
    d.assume(s, 'distanceKm', `${likely} km`, `straight line between ${said(from[0]!)} and ${said(to[0]!)}; the fiber route is longer`)
  }
}
const said = (t: Town) => t.name
/** A building can be called Riverside or Westgate without standing in the town of that name. */
const BUILDING = /^(?:river|lake|hill|sea|bay|ocean|mountain|north|south|east|west|high|green|oak|pine|park|bridge|water|stone|spring)(?:side|gate|view|wood|brook|field|ridge|dale|crest|haven|shore|land|point|port|way|mont)s?$/i
function townsOf(s: DSite): Town[] {
  if (!s.name || s.named === false) return []
  const state = /,\s*([^,]+)$/.exec(s.location ?? '')?.[1], name = s.name.replace(new RegExp(String.raw`\s+(?:${NOUN})$`), '').replace(/,.*$/, '')
  return !state && BUILDING.test(name) ? [] : candidates(name, state)
}
