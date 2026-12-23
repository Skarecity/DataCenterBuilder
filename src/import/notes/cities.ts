import { airport, town, townsNamed, type Town } from '../gazetteer'

/** Real towns, seen from the notes: which name is one, whether it could just as well be a word or a person, and what state stands behind it. */

const seen = new Map<string, Town | undefined>()
/** The town with this name, however common the word is. States are not towns, except the two that people do mean as a city. */
export const townOf = (name: string): Town | undefined => {
  if (!seen.has(name)) seen.set(name, airport(name) ?? (isState(name) && !/^(?:new york|washington|quebec|ontario)$/i.test(name) ? undefined : town(name)))
  return seen.get(name)
}
export const isTown = (name: string) => !!townOf(name)
/** "Boise" is a place on its own. "Reading", "Marion" and "Mobile" need words around them that say so. */
export const isCity = (name: string) => townOf(name)?.common === false || !!airport(name)
export const isDouble = (name: string) => !airport(name) && townOf(name)?.common === true

const STATE_NAMES = new Set('alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|ontario|quebec|alberta|manitoba|saskatchewan|british columbia|nova scotia|new brunswick|england|scotland|wales|ireland|germany|france|spain|italy|poland|india|japan|mexico|brazil|australia|canada|netherlands|belgium|switzerland|austria|sweden|norway|denmark|finland'.split('|'))
/** "Columbus, Ohio": the state or country behind a name, written out. */
export const stateAfter = (rest: string): string | undefined => { const m = /^,\s*([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\b/.exec(rest)?.[1]; return m && STATE_NAMES.has(m.toLowerCase()) ? m : m && STATE_NAMES.has(m.split(' ')[0]!.toLowerCase()) ? m.split(' ')[0] : undefined }
export const isState = (word: string) => STATE_NAMES.has(word.toLowerCase())

/** Every town in lower-case text, longest name first: "kansas city", then "kansas". */
export function* citiesIn(text: string): Generator<{ name: string; start: number; end: number }> {
  const words = [...text.matchAll(/[a-z][a-z'-]*\.?/g)]
  for (let i = 0; i < words.length; i++) for (let n = 4; n > 0; n--) {
    const last = words[i + n - 1]
    if (!last || (n > 1 && !/^[a-z][a-z'-]*\.?(?: [a-z][a-z'-]*\.?)+$/.test(text.slice(words[i]!.index, last.index + last[0].length)))) continue
    const start = words[i]!.index, end = last.index + last[0].replace(/\.$/, '').length, name = text.slice(start, end)
    if (name.length < 4 || !isTown(name)) continue
    yield { name, start, end }
    i += n - 1
    break
  }
}

/** Region codes for names of states and countries, as the list of towns has them. */
const CODES: Record<string, string> = Object.fromEntries('alabama AL|alaska AK|arizona AZ|arkansas AR|california CA|colorado CO|connecticut CT|delaware DE|florida FL|georgia GA|hawaii HI|idaho ID|illinois IL|indiana IN|iowa IA|kansas KS|kentucky KY|louisiana LA|maine ME|maryland MD|massachusetts MA|michigan MI|minnesota MN|mississippi MS|missouri MO|montana MT|nebraska NE|nevada NV|new hampshire NH|new jersey NJ|new mexico NM|new york NY|north carolina NC|north dakota ND|ohio OH|oklahoma OK|oregon OR|pennsylvania PA|rhode island RI|south carolina SC|south dakota SD|tennessee TN|texas TX|utah UT|vermont VT|virginia VA|washington WA|west virginia WV|wisconsin WI|wyoming WY|ontario ON|quebec QC|alberta AB|manitoba MB|saskatchewan SK|british columbia BC|nova scotia NS|new brunswick NB|england GB|scotland GB|wales GB|ireland IE|germany DE|france FR|spain ES|italy IT|poland PL|india IN|japan JP|mexico MX|brazil BR|australia AU|netherlands NL|belgium BE|switzerland CH|austria AT|sweden SE|norway NO|denmark DK|finland FI'.split('|').map((x) => { const at = x.lastIndexOf(' '); return [x.slice(0, at), x.slice(at + 1)] }))
const NAMES_OF = new Map(Object.entries(CODES).filter(([n]) => !/^(?:scotland|wales)$/.test(n)).map(([n, c]) => [c, n.replace(/(?<!\w)\w/g, (x) => x.toUpperCase())]))
/** "the one in Ohio" */
export const stateName = (t: Town) => { const code = t.region.replace(/^CA-/, ''), abroad = t.lon > -60 && /^(?:IN|DE|CO)$/.test(code); const name = abroad ? { IN: 'India', DE: 'Germany' }[code] : NAMES_OF.get(code); return name ? `the one in ${name === 'England' ? 'the United Kingdom' : name}` : `the one with country code ${code}` }
/** The towns a site could be. "Portland" alone is two of them. */
export const candidates = (name: string, state?: string): Town[] => { const a = airport(name); return a ? [a] : townsNamed(name, state ? CODES[state.toLowerCase()] ?? state : undefined) }
