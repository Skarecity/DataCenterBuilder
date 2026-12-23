import type { Draft } from '../draft'
import type { DSite, Line } from '../types'
import { placesIn } from './places'
import type { Sentence } from './sentences'
import { stanceOf } from './stance'

/** What the shape of the notes says about places: lines set in under a site, and which site is on the receiving end. */

const PLACE_LINE = /^\s*(?:[-*\u2022]\s+)?(?:(?:primary|production|prod|main|secondary|second|dr|disaster recovery|backup|recovery|standby|ha|third|branch|remote|other)\s+)?(?:data ?cent(?:er|re)|dc|site|colo|location|facility|campus)\s*(?:#?\d|[A-C])?\s*(?::|=|\s[-\u2013\u2014])\s*[A-Z][\w'&. -]*(?:,\s*[A-Z]{2})?\s*(?:\([^)]*\))?\s*:?\s*$/i
const indent = (t: string) => /^\s*/.exec(t)![0].replace(/\t/g, '    ').length
const bullet = (t: string) => /^\s*(?:[-*\u2022\u25CF\u25E6\u2013>]|\d{1,2}[.)])\s+/.test(t)

/** "Primary DC: Reno, NV" with lines set in below it: those lines are about Reno. */
export function outline(d: Draft, lines: Line[]): Map<number, DSite> {
  const out = new Map<number, DSite>()
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i]!, next = lines[i + 1]?.text ?? ''
    if (!PLACE_LINE.test(head.text) || !next.trim() || PLACE_LINE.test(next)) continue
    const depth = indent(head.text), inside = (t: string) => t.trim() !== '' && (indent(t) > depth || (bullet(t) && !bullet(head.text)))
    if (!inside(next)) continue
    const site = placesIn(d, head.text.trim(), head, d.matcher.scan(head.text.trim()))[0]?.site
    if (site) for (let j = i + 1; j < lines.length && inside(lines[j]!.text) && !PLACE_LINE.test(lines[j]!.text); j++) out.set(lines[j]!.n, site)
  }
  return out
}

const COPIES = String.raw`\b(?:replicat\w*|mirror\w*|cop(?:y|ies|ied)|hyperswap|data ?guard|hsr|mimix|srdf\/?\w?|snapmirror|failover|fail over|fails over)\b`
/** "Metro Mirror to a second DS8910F in Hartford": nobody said which site is the main one, but Hartford receives. */
export function receivingEnd(d: Draft, all: Sentence[]) {
  const open = d.sites.filter((x) => x.kind !== 'cloud')
  if (!open.length || open.some((x) => x.roleSaid)) return
  if (open.length === 1) { // "vSphere Replication to the colo in Akron" is all that is said about places, so Akron is where the copies are
    const site = open[0]!, sent = all.find((s) => [...site.aka].some((w) => w.length > 2 && new RegExp(String.raw`${COPIES}[^.;,]{0,30}?\b(?:to|into)\s+(?:(?:an?|the|our|their|another|its)\s+)?(?:(?:second|other|remote|identical|matching|twin)\s+)?(?:(?:(?<=\b(?:second|other|another|identical|matching|twin)\s)[\w-]+|(?:[\w-]+\s+){0,2}[\w-]*\d[\w-]*)\s+(?:in|at)\s+(?:the\s+)?)?(?:(?:colo\w*|data ?cent(?:er|re)|site|facility|location|building|room)\s+(?:in|at)\s+)?${w.replace(/[^\p{L}\p{N}]/gu, '')}\b`, 'iu').test(s.text) && stanceOf(s.text, s.text.toLowerCase().indexOf(w), s.text.length, s.base) === 'is'))
    if (!sent) return
    site.role = 'dr'; site.roleSaid = true
    d.assume(site, 'role', 'recovery site', 'copies are sent there, and the text does not say what else is there')
    d.ask(2, `What is at ${site.name}: is there equipment that could run production if the main site were lost?`)
    return
  }
  const gets = open.filter((site) => all.some((s) => [...site.aka].filter((w) => w.length > 2).some((w) => {
    const m = new RegExp(String.raw`${COPIES}(?:(?!\bfrom\b)[^.;]){0,50}?\b(?:to|into|over to)\s+(?:(?!\bfrom\b)[^.;,]){0,40}?\b${w.replace(/[^\p{L}\p{N}]/gu, '')}\b`, 'iu').exec(s.text)
    return !!m && stanceOf(s.text, m.index, m.index + m[0].length, s.base) === 'is'
  })))
  if (gets.length !== 1) return
  gets[0]!.role = 'dr'; gets[0]!.roleSaid = true
  d.assume(gets[0]!, 'role', 'recovery site', 'copies are sent there')
  d.ask(2, `What is ${gets[0]!.name} used for: could it run production if the main site were lost?`)
}
