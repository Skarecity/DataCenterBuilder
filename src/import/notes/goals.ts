import type { Draft } from '../draft'
import { COUNT_WORD, span, toMinutes, UNIT } from '../text'
import type { DWorkload } from '../types'
import { appsIn } from './apps'
import { say, type Sentence } from './sentences'
import { stanceOf } from './stance'
import { copiesIn } from './techniques'

/** What the client needs, and when recovery was last proved: "RPO 15 minutes", "can be down 4 hours", "last DR test 2023". */

const VALUE = String.raw`(\d+(?:\.\d+)?|${COUNT_WORD}|an?|zero|half an?|a couple of|a few)`
const minutes = (v: string, u: string) => (/zero/i.test(v) ? 0 : /half/i.test(v) ? toMinutes('0.5', u) : /couple/i.test(v) ? toMinutes('2', u) : /few/i.test(v) ? undefined : toMinutes(v, u))
const RPO = [
  new RegExp(String.raw`\bRPO\b[^.;]{0,30}?${VALUE}\s*-?\s*(${UNIT})\b`, 'i'), new RegExp(String.raw`\b${VALUE}\s*-?\s*(${UNIT})\s+RPO\b`, 'i'),
  new RegExp(String.raw`\b(?:lose|losing|lost|loss of|data loss (?:of)?)\s+(?:up to |at most |no more than |more than |about |around |only )*${VALUE}\s*-?\s*(${UNIT})\b`, 'i'), new RegExp(String.raw`\b${VALUE}\s*-?\s*(${UNIT})\s+of\s+(?:data(?: loss)?|transactions|work)\b`, 'i'),
]
const RTO = [
  new RegExp(String.raw`\bRTO\b[^.;]{0,30}?${VALUE}\s*-?\s*(${UNIT})\b`, 'i'), new RegExp(String.raw`\b${VALUE}\s*-?\s*(${UNIT})\s+RTO\b`, 'i'),
  new RegExp(String.raw`\b(?:be |survive |tolerate |stand |live with |afford )(?:down|offline|out|without (?:it|the system)|an outage)\s*(?:for |of |more than |longer than |up to |at most |about )*${VALUE}\s*-?\s*(${UNIT})\b`, 'i'),
  new RegExp(String.raw`\b(?:back|running|recovered?|restored?|up)\s+(?:again |up |and running )*(?:with)?in\s+${VALUE}\s*-?\s*(${UNIT})\b`, 'i'), new RegExp(String.raw`\b${VALUE}\s*-?\s*(${UNIT})\s+(?:of\s+)?(?:downtime|outage)\b`, 'i'),
]
const ACHIEVED = /\b(?:passed|completed|test|took|takes|taking|last time|actual(?:ly)?|measured|in the test|during the test)\b/i

export function readTargets(d: Draft, s: Sentence) {
  const t = s.text
  const find = (list: RegExp[]) => { for (const re of list) { const m = re.exec(t); if (m) { const v = minutes(m[1]!, m[2]!); if (v !== undefined) return { v, at: m.index } } } return undefined }
  let rpo = find(RPO)?.v
  if (rpo === undefined && /\b(?:RPO\b[^.;,]{0,12}\b(?:zero|0|none)\b|zero (?:data loss|RPO)|(?:no|without) (?:data loss|lost (?:data|transactions?|orders?|work|records?)|losing (?:any|a|data))|(?:cannot|can't|can ?not) lose (?:any|a single|anything))/i.test(t)) rpo = 0
  const rto = find(RTO)
  const real = rto && !/\bRTO\b/i.test(t) && ACHIEVED.test(t) ? undefined : rto?.v
  if (rpo === undefined && real === undefined) return
  // a delay quoted for a mirror describes the mirror, not what the business needs
  if (rpo !== undefined && real === undefined && !/\b(?:need|want|target|require|goal|business|they say|must|should|only|can|lose)\b/i.test(t) && copiesIn(d, t, d.matcher.scan(t), s.base).some((c) => c.stance === 'is' && c.layer !== 'backup')) return
  const apps = appsIn(d, t).filter((a) => a.stance !== 'no'), named = d.workloads.filter((w) => apps.some((a) => a.name === w.name) || (w.name.length > 5 && t.toLowerCase().includes(w.name.toLowerCase()))), parts = d.workloads.filter((w) => w.members.some((m) => s.partitions.includes(m.partition)))
  const on: DWorkload[] = named.length ? named : parts
  d.targets.push({ workloads: on, rpoMin: rpo, rtoMin: real, line: s.line.n, origin: t })
  say(s, `Target: ${[rpo !== undefined && (rpo === 0 ? 'lose no data' : `lose at most ${span(rpo)} of data`), real !== undefined && `be back within ${span(real)}`].filter(Boolean).join(', ')}${on.length ? ` for ${on.map((w) => w.name).join(', ')}` : ''}`, ...on)
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
export function dateIn(t: string): string | undefined {
  const iso = /\b(20\d\d)-(\d\d)(?:-(\d\d))?\b/.exec(t)
  if (iso) return iso[0]
  const named = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:of\s+)?((?:20)\d\d|'\d\d)\b/i.exec(t)
  if (named) return `${named[2]!.length === 3 ? `20${named[2]!.slice(1)}` : named[2]}-${String(MONTHS.indexOf(named[1]!.toLowerCase()) + 1).padStart(2, '0')}`
  const slash = /\b(\d{1,2})\/(20\d\d)\b/.exec(t)
  if (slash && +slash[1]! <= 12) return `${slash[2]}-${slash[1]!.padStart(2, '0')}`
  return /\b(20[012]\d)\b/.exec(t)?.[1]
}

const TEST = /\b(?:(?:dr|recovery|failover|fail-?over|restore|disaster recovery|bcp|role ?swap|switch-?over)\s+(?:tests?|testing|exercises?|drills?|rehearsals?)|(?:test|tested|testing|tests)\s+(?:the |a |our |their |full |it |any |that )*(?:dr\b|disaster recovery|recovery|restores?|restoring|failover|failing over|fail-?over|backups?|role ?swap|it\b|that\b|this\b)|(?:last|most recent|previous) (?:full )?(?:tests?|exercise|drill|role ?swap|switch-?over|failover)|(?:never|not|haven't|hasn't|don't|didn't|do not|does not|doesn't|have not|has not|been) (?:\w+ )?(?:tested|test)\b|\buntested\b|(?:restored?|failed over|role ?swap(?:ped)?) (?:for real|successfully|as a test|in (?:20\d\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)))/i
const NEVER = /\b(?:never|not|haven't|hasn't|don't|doesn't|didn't|do not|does not|have not|has not|no one has|nobody has|no|without|untested)\b/i
export function readTests(d: Draft, s: Sentence, copy: { copy?: unknown }) {
  const t = s.text, m = TEST.exec(t)
  if (!m || (/\b(?:lpar|partition|server|environment|system|box|dev)\b/i.test(m[0]) && !/\b(?:dr|recovery|failover|restore)\b/i.test(m[0]))) return
  const stance = stanceOf(t, m.index, m.index + m[0].length, s.base), before = t.slice(0, m.index + m[0].length), date = dateIn(t.slice(m.index)) ?? dateIn(t)
  const restore = /\b(?:restor\w*|backups?)\b/i.test(t), about: 'restore' | 'failover' | 'any' = restore ? 'restore' : /\b(?:dr|failover|recovery|role ?swap|switch-?over|disaster)\b/i.test(t) ? 'failover' : 'any'
  const denied = /\buntested\b/i.test(t) || stance === 'no' || (NEVER.test(before) && !/\bnot (?:since|for)\b/i.test(t) && !/\bno (?:problems?|issues?)\b/i.test(t))
  if (stance === 'plan') { d.remarks.push({ topic: 'test', stance, text: t, line: s.line.n }); say(s, 'A test is planned, not done'); return }
  const took = new RegExp(String.raw`\b(?:took|taking|lasted|needed|(?:passed|completed|finished|recovered|done|succeeded|back up|running) (?:with)?in)\s+(?:us |them |about |around |over |nearly |almost |more than )*${VALUE}\s*-?\s*(${UNIT})\b`, 'i').exec(t)
  if (took) d.tookMin = minutes(took[1]!, took[2]!)
  const servers = s.devices.filter((x) => d.is(x, 'server', 'mainframe'))
  const on = copy.copy && /\b(?:it|that|this)\b/i.test(m[0]) ? d.protections.filter((p) => p === copy.copy) : []
  if (date && !(denied && /\bnever\b/i.test(before))) { d.tests.push({ at: date, about, protections: on, servers, line: s.line.n, origin: t }); say(s, `Last ${about === 'restore' ? 'restore' : 'recovery'} test: ${date}${took ? `, which took ${took[1]} ${took[2]}` : ''}`); return }
  if (denied) { d.tests.push({ at: 'never', about, protections: on, servers, line: s.line.n, origin: t }); d.remarks.push({ topic: 'test', stance: 'no', text: t, line: s.line.n }); say(s, `${about === 'restore' ? 'Restores have' : 'Recovery has'} never been tested`); return }
  if (!d.tests.length) d.vagueTest = true
  say(s, 'Recovery is tested, with no date given')
}
