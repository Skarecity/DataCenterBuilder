import type { Draft } from '../draft'
import { num } from '../text'
import type { Circuit, DSite } from '../types'
import { distanceIn } from './figures'
import { siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { stanceOf } from './stance'

/** Cables and circuits: "32Gb SAN", "1Gb MPLS between sites, 5 ms", "dark fiber, 40 km". */

const SPEED = String.raw`(\d+(?:\.\d+)?)\s*(G|M)(?:b(?:ps|it(?:\/s)?|\/s|E)?|igabit|egabit|ig)?`
const LINE = /\b(?:mpls|dark fib(?:er|re)|dwdm|cwdm|metro ?(?:ethernet|e)|vpls|leased lines?|point[- ]to[- ]point|p2p|sd-?wan|ipsec|vpns?|site[- ]to[- ]site|internet (?:circuits?|links?|lines?|vpn)|wan (?:links?|circuits?|lines?)|wan\b|private lines?|wavelengths?|(?:inter-?site|cross-?site) (?:links?|circuits?|fib(?:er|re))|express ?route|fast ?connect|(?:cloud|partner|dedicated) interconnect|direct (?:link|connect)|circuits?|(?:links?|line|pipe|connection|fib(?:er|re)) (?:between|to) (?:the )?(?:two )?(?:sites|dr|data ?cent(?:er|re)s|buildings|colo(?:cation)?|them))\b/i

export function speedIn(t: string): number | undefined {
  const m = new RegExp(String.raw`\b${SPEED}\b(?!\s*(?:of\s+)?(?:memory|mem|ram|disk))`, 'i').exec(t.replace(/\b\d+(?:\.\d+)?\s*(?:GB|TB|MB|PB)\b/g, ' '))
  return m ? num(m[1])! / (/^m$/i.test(m[2]!) ? 1000 : 1) : undefined
}

export function readConnections(d: Draft, s: Sentence) {
  const t = s.text
  for (const m of t.matchAll(/\b(\d{1,3})\s*(?:G|Gb|Gbps|Gig|gigabit)\b\s*(?:FC\b|fib(?:er|re) channel|SAN\b|fabrics?|FICON|switch(?:es)?|ports?)|\b(?:FC|fib(?:er|re) channel|SAN|fabrics?|FICON|SAN switch(?:es)?)\b\s*(?:is |at |are |runs? at |,|:)*\s*(\d{1,3})\s*(?:G|Gb|Gbps|Gig)\b/gi)) {
    const v = +(m[1] ?? m[2])!
    if (![1, 2, 4, 8, 10, 16, 32, 64, 128].includes(v) || stanceOf(t, m.index, m.index + m[0].length, s.base) !== 'is') continue
    if (v !== 10) { d.sanSpeedGb ??= v; say(s, `Storage network runs at ${v} Gb`) }
  }
  const bare = /^\W*(\d{1,3})\s*(?:G|Gb|Gbps)\W*$/i.exec(t) // "Two SAN64B-7, separate fabrics. 32Gb"
  if (bare && [8, 16, 32, 64].includes(+bare[1]!) && d.devices.some((x) => d.is(x, 'san-switch', 'san-director'))) { d.sanSpeedGb ??= +bare[1]!; say(s, `Storage network runs at ${bare[1]} Gb`) }
  if (d.sanSpeedGb === undefined && s.devices.some((x) => d.is(x, 'san-switch', 'san-director'))) { const v = /\b(8|16|32|64)\s*(?:G|Gb|Gbps|Gig)\b(?!\s*(?:B|of|mem|ram))/i.exec(t); if (v) { d.sanSpeedGb = +v[1]!; say(s, `Storage network runs at ${v[1]} Gb`) } }

  // "10Gb link to Dayton"
  const line = LINE.exec(t) ?? (speedIn(t) !== undefined && siteRefs(d, t).some((r) => r.site !== (s.site ?? d.home)) ? /\b(?:links?|lines?|pipes?|connections?)\b(?=\s+(?:to|between|from)\b)/i.exec(t) : null)
  if (!line || (/^(?:wan|vpn|vpns|circuits?)$/i.test(line[0]) && speedIn(t) === undefined && !/\bbetween\b/i.test(t))) { late(d, s); return }
  const stance = stanceOf(t, line.index, line.index + line[0].length, s.base)
  if (stance !== 'is') { d.remarks.push({ topic: 'link between sites', stance, text: t, line: s.line.n }); say(s, stance === 'plan' ? 'A link that is only being considered, so not drawn' : stance === 'no' ? 'No such link between the sites' : `A link that is ${stance === 'was' ? 'gone' : 'in doubt'}, so not drawn`); return }
  const w = line[0].toLowerCase(), clause = near(t, line.index)
  const kind: Circuit['kind'] = /dark|dwdm|cwdm|wavelength/.test(w) || /\bdark fib(?:er|re)|dwdm/i.test(clause) ? 'dark-fibre' : /ipsec|vpn|internet|sd-?wan|site.to.site/.test(w) ? 'internet' : 'wan'
  // these lines only ever run to a cloud
  const cloud = /express|fast ?connect|interconnect|^direct/.test(w), sites = cloud && s.clouds?.length ? s.clouds.slice(0, 1) : cloud ? d.sites.filter((x) => x.kind === 'cloud').slice(0, 1) : [...new Set(siteRefs(d, t).map((r) => r.site))], km = distanceIn(clause) ?? distanceIn(t), pair = /\b(?:two|dual|redundant|2\s*x|diverse|pair of)\b/i.test(clause.slice(0, clause.toLowerCase().indexOf(w) + w.length))
  const c: Circuit = { kind, speedGb: speedIn(clause) ?? speedIn(t.replace(/\b\d+\s*Gb?\s*(?:FC|SAN)\b/gi, '')), distanceKm: km, rttMs: rttIn(t), count: pair ? 2 : undefined, encrypted: /\b(?:ipsec|vpn|encrypted|macsec)\b/i.test(t) && !/\bnot encrypted|unencrypted\b/i.test(t) ? true : /\b(?:not encrypted|unencrypted)\b/i.test(t) ? false : undefined, sites: sites as DSite[], cloud: cloud || undefined, origin: t, line: s.line.n }
  const same = d.circuits.find((x) => x.kind === kind && !x.cloud === !cloud && !(sites.length && x.sites.length && !sites.some((y) => x.sites.includes(y) && y !== d.home)))
  if (same) { for (const k of ['speedGb', 'distanceKm', 'rttMs', 'count', 'encrypted'] as const) if (same[k] === undefined) (same as unknown as Record<string, unknown>)[k] = c[k] } else d.circuits.push(c)
  say(s, `${cloud ? `Link to ${sites[0]?.name ?? 'the cloud'}` : 'Link between sites'}: ${line[0]}${c.speedGb ? `, ${c.speedGb >= 1 ? `${c.speedGb} Gb` : `${Math.round(c.speedGb * 1000)} Mb`}` : ''}${km ? `, ${km} km` : ''}${c.rttMs ? `, ${c.rttMs} ms` : ''}`)
}
export const rttIn = (t: string) => num(/(\d+(?:\.\d+)?)\s*(?:ms|milliseconds?)\b/i.exec(t)?.[1])
/** Round-trip time given on its own: "Latency is about 6 ms". */
function late(d: Draft, s: Sentence) {
  const ms = rttIn(s.text)
  if (ms === undefined || !/\b(?:latency|round[- ]trip|rtt|ping|between|sites|link)\b/i.test(s.text)) return
  if (s.partitions.length || (s.devices.length && !/\b(?:between|sites|link|round[- ]trip|rtt)\b/i.test(s.text))) return // how fast a disk answers, not a line between sites
  const c = d.circuits.at(-1)
  if (c) c.rttMs ??= ms; else d.circuits.push({ kind: 'wan', rttMs: ms, sites: [], origin: s.text, line: s.line.n })
  say(s, `Round trip between the sites: ${ms} ms`)
}
const near = (t: string, at: number) => { const from = Math.max(t.lastIndexOf(';', at), t.lastIndexOf('. ', at)) + 1, to = t.slice(at).search(/;|\.\s/); return t.slice(from, to < 0 ? undefined : at + to) }
