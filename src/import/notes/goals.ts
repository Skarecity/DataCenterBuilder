import type { Draft } from '../draft'
import { cap, COUNT_WORD, span, toMinutes, UNIT } from '../text'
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
  new RegExp(String.raw`\b(?:be |survive |tolerate |stand |live with |afford )(?:down|offline|out|without (?:it|the system)|an outage)\s*(?:for |of |more than |longer than |up to |at most |about |around |max(?:imum)?(?: of)? |a max(?:imum)? of |only |~)*${VALUE}\s*-?\s*(${UNIT})\b`, 'i'),
  new RegExp(String.raw`\b(?:back|running|recovered?|restored?|up|flowing|working|live|going|available|operational|in service)\s+(?:again |up |online |on ?line |and running |to normal )*(?:(?:with)?in|inside(?: of)?|under|in under)\s+(?:at most |about |no more than )?${VALUE}\s*-?\s*(${UNIT})\b`, 'i'), new RegExp(String.raw`\b${VALUE}\s*-?\s*(${UNIT})\s+(?:of\s+)?(?:downtime|outage)\b`, 'i'),
]
/** "a Recovery Time Objective of eight (8) hours" is "a RTO of 8 hours". */
const plainly = (t: string) => t.replace(/\brecovery[- ]time(?:[- ](?:objectives?|targets?|goals?))?\b/gi, 'RTO').replace(/\brecovery[- ]point(?:[- ](?:objectives?|targets?|goals?))?\b/gi, 'RPO').replace(/\bRTO\s*\(RTO\)/g, 'RTO').replace(/\bRPO\s*\(RPO\)/g, 'RPO').replace(new RegExp(String.raw`\b(?:${COUNT_WORD}|[a-z]+(?:-[a-z]+)?)\s*\((\d+)\)(?=\s*(?:${UNIT})\b)`, 'gi'), '$1')
const ACHIEVED = /\b(?:passed|completed|test|took|takes|taking|last (?:time|year|month|week|spring|summer|autumn|fall|winter)|(?:was|were|got)\s+(?:\w+\s+)?(?:restored|recovered|back)|actual(?:ly)?|measured|in the test|during the test)\b/i

const BOTH = new RegExp(String.raw`(?<![\w/])${VALUE}\s*(${UNIT})\s*\/\s*${VALUE}\s*(${UNIT})\b(?:\s+(?:for|on)\s+(?:the\s+)?([\w &-]+?)(?=[,.;)]|$|\s+and\b))?`, 'gi')
/** Two figures in the order the label gives them. The first set named for a system is for it; the rest is for everything else. */
function pairs(d: Draft, s: Sentence): boolean {
  const order = /\b(RTO|RPO)\s*(?:\/|and|&|,)\s*(RPO|RTO)\b/i.exec(s.text)
  if (!order || order[1]!.toUpperCase() === order[2]!.toUpperCase()) return false
  const found = [...s.text.slice(order.index + order[0].length).matchAll(BOTH)], rtoFirst = /rto/i.test(order[1]!)
  for (const m of found) {
    const a = minutes(m[1]!, m[2]!), b = minutes(m[3]!, m[4]!), whose = m[5]?.trim().toLowerCase()
    const on = whose ? d.workloads.filter((w) => w.name.toLowerCase().includes(whose) || appsIn(d, m[5]!).some((x) => x.name === w.name)) : []
    if (whose && !on.length && !/^(?:everything|all|both|the rest|production)/.test(whose)) continue
    d.targets.push({ workloads: on, rtoMin: rtoFirst ? a : b, rpoMin: rtoFirst ? b : a, line: s.line.n, origin: s.text })
    say(s, `Target${on.length ? ` for ${on.map((w) => w.name).join(', ')}` : ''}: be back within ${span((rtoFirst ? a : b) ?? 0)}, lose at most ${span((rtoFirst ? b : a) ?? 0)} of data`, ...on)
  }
  return found.length > 0
}

/** "The dispatch system has a RTO of 2 hours": nobody says what product it is, but the business depends on it and it runs somewhere here. */
const NAMELESS = /\b(?:[Tt]he|[Oo]ur|[Tt]heir|[Aa]n?)\s+((?:(?!(?:whole|entire|main|new|old|current|existing|production|primary|other|same|dr|disaster|recovery|backup|operating|power|storage|critical|core|this|that|first|second|last|computer|it|and|or|of|for)\s)[A-Za-z][\w-]*\s+){1,3})(system|application|app|platform)\s+(?:has|have|needs?|must|requires?|is|shall|should|can(?:not|'t)?|wants?)\b/
function nameless(d: Draft, s: Sentence, t: string): DWorkload | undefined {
  const m = NAMELESS.exec(t)
  if (!m || s.base !== 'is' || d.matcher.scan(m[1]!).length || !d.devices.some((x) => d.is(x, 'server', 'mainframe', 'cloud-compute'))) return undefined
  const name = cap(`${m[1]!.trim()} ${/^app/i.test(m[2]!) ? 'application' : m[2]!}`), w = d.workload(name)
  if (!w.members.length && !d.unplaced.some((x) => x.app.name === name)) d.unplaced.push({ app: { start: 0, end: 0, text: name, name, tier: 'all', stance: 'is', kind: 'app' }, line: s.line, origin: s.text })
  return w
}

export function readTargets(d: Draft, s: Sentence) {
  if (pairs(d, s)) return
  const t = plainly(s.text)
  const find = (list: RegExp[]) => { for (const re of list) { const m = re.exec(t); if (m) { const v = minutes(m[1]!, m[2]!); if (v !== undefined) return { v, at: m.index } } } return undefined }
  let rpo = find(RPO)?.v
  if (rpo === undefined && /\b(?:RPO\b[^.;,]{0,12}\b(?:zero|0|none)\b|zero (?:data loss|RPO)|(?:no|without) (?:data loss|lost (?:data|transactions?|orders?|work|records?)|losing (?:any|a|data))|(?:cannot|can't|can ?not) lose (?:any|a single|anything))/i.test(t)) rpo = 0
  // "ECC: next day is fine"
  const nextDay = /\bRTO\b[^.;]{0,24}\bnext (?:business |working )?day\b|^[^:.]{2,40}:\s*(?:the )?next (?:business |working )?day\b|\bnext (?:business |working )?day (?:is|would be|will be) (?:fine|ok|okay|acceptable|good enough|soon enough|enough)\b|\b(?:back|up|running|restored) (?:by )?(?:the )?next (?:business |working )?day\b/i.exec(t)
  const rto = find(RTO) ?? (nextDay ? { v: 1440, at: nextDay.index } : undefined)
  // "It took 3 hours; the business wants one."
  const wish = d.took && s.line.n - d.took.line < 2 ? new RegExp(String.raw`\b(?:wants?|needs?|expects?|asks? for|target is|goal is|should be)\s+(?:it\s+)?(?:in\s+|under\s+)?(\d+|${COUNT_WORD})\s*[.!]?$`, 'i').exec(t)?.[1] : undefined
  const real = wish ? toMinutes(wish, d.took!.unit) : rto && !/\bRTO\b/i.test(t) && ACHIEVED.test(t) ? undefined : rto?.v
  if (rpo === undefined && real === undefined) return
  // a delay quoted for a mirror describes the mirror, not what the business needs
  if (rpo !== undefined && real === undefined && !/\b(?:need|want|target|require|goal|business|they say|must|should|only|can|lose)\b/i.test(t) && copiesIn(d, t, d.matcher.scan(t), s.base).some((c) => c.stance === 'is' && c.layer !== 'backup')) return
  const apps = appsIn(d, t).filter((a) => a.stance !== 'no'), named = d.workloads.filter((w) => apps.some((a) => a.name === w.name) || (w.name.length > 5 && t.toLowerCase().includes(w.name.toLowerCase()))), parts = d.workloads.filter((w) => w.members.some((m) => s.partitions.includes(m.partition)))
  const called = named.length || parts.length || apps.length || /\b(?:need|want|target|require|RTO|RPO|must|should|can|lose)\b/i.test(t) === false ? undefined : nameless(d, s, t)
  const on: DWorkload[] = named.length ? named : parts.length ? parts : called ? [called] : []
  // how long the development system may be down is not what the business needs
  if (!named.length && s.partitions.length && s.partitions.every((p) => /^(?:development|test)$/.test(p.purpose ?? ''))) { d.notes.push(t.trim()); say(s, `Kept as a note: a target for ${s.partitions.map((p) => p.name).join(', ')} only`); return }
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

const TEST = /\b(?:(?:never|not|haven't|hasn't) (?:\w+ )?restored\b|(?:dr|recovery|failover|fail-?over|restore|disaster recovery|bcp|role ?swap|switch-?over)\s+(?:tests?|testing|exercises?|drills?|rehearsals?)|(?:switch|swap) tests?|(?:test|tested|testing|tests)\s+(?:the |a |our |their |full |it |any |that )*(?:dr\b|disaster recovery|recovery|restores?|restoring|failover|failing over|fail-?over|backups?|role ?swap|it\b|that\b|this\b)|(?:last|most recent|previous) (?:full )?(?:tests?|exercise|drill|role ?swap|switch-?over|failover)|(?:never|not|haven't|hasn't|don't|didn't|do not|does not|doesn't|have not|has not|been) (?:\w+ )?(?:tested|test)\b|\buntested\b|(?:restored?|failed over|role ?swap(?:ped)?) (?:for real|successfully|as a test|in (?:20\d\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)))/i
const ALONE_TEST = /^\W*(?:it is |it's |we |they |this is |that is |also )?(?:gets? )?tested\b|\bfail-?over\b[^.;]{0,40}\btested\b/i
/** "Passed in 95 minutes", "it took 3 hours". */
function tookIn(t: string): { min: number; unit: string; text: string } | undefined {
  const m = new RegExp(String.raw`\b(?:took|taking|lasted|needed|(?:passed|completed|finished|recovered|done|succeeded|back up|running) (?:with)?in)\s+(?:us |them |about |around |over |nearly |almost |more than )*${VALUE}\s*-?\s*(${UNIT})\b`, 'i').exec(t), min = m && minutes(m[1]!, m[2]!)
  return m && min ? { min, unit: m[2]!, text: `${m[1]} ${m[2]}` } : undefined
}
const NEVER = /\b(?:never|not|haven't|hasn't|don't|doesn't|didn't|do not|does not|have not|has not|no one has|nobody has|no|without|untested)\b/i
export function readTests(d: Draft, s: Sentence, copy: { copy?: unknown }) {
  const t = s.text, m = TEST.exec(t) ?? (d.protections.length || /\bfail-?over\b/i.test(t) ? ALONE_TEST.exec(t) : null)
  const before_ = d.tests.at(-1), later = !m && before_ && before_.tookMin === undefined && s.line.n - before_.line < 2 && /^\W*(?:it|that|this|(?:the )?(?:last )?(?:test|recovery|failover))\b/i.test(t) ? tookIn(t) : undefined
  if (later && before_) { before_.tookMin = d.tookMin = later.min; d.took = { unit: later.unit, line: s.to }; say(s, `The test took ${later.text}`); return }
  if (!m || (/\b(?:lpar|partition|server|environment|system|box|dev)\b/i.test(m[0]) && !/\b(?:dr|recovery|failover|restore)\b/i.test(m[0]))) return
  const stance = stanceOf(t, m.index, m.index + m[0].length, s.base), before = t.slice(0, m.index + m[0].length), date = dateIn(t.slice(m.index)) ?? dateIn(t)
  const restore = /\b(?:restor\w*|backups?)\b/i.test(t), about: 'restore' | 'failover' | 'any' = restore ? 'restore' : /\b(?:dr|failover|recovery|role ?swap|switch-?over|(?:switch|swap) tests?|disaster)\b/i.test(t) ? 'failover' : 'any'
  const denied = /\buntested\b/i.test(t) || stance === 'no' || (NEVER.test(before) && !/\bnot (?:since|for)\b/i.test(t) && !/\bno (?:problems?|issues?)\b/i.test(t))
  if (stance === 'plan') { d.remarks.push({ topic: 'test', stance, text: t, line: s.line.n }); say(s, 'A test is planned, not done'); return }
  const took = tookIn(t)
  if (took) { d.tookMin = took.min; d.took = { unit: took.unit, line: s.to } }
  const servers = s.devices.filter((x) => d.is(x, 'server', 'mainframe'))
  const on = copy.copy && /\b(?:it|that|this)\b/i.test(m[0]) ? d.protections.filter((p) => p === copy.copy) : []
  if (date && !(denied && /\bnever\b/i.test(before))) { d.tests.push({ at: date, about, protections: on, servers, tookMin: took?.min, away: /\b(?:dr|disaster)\b/i.test(m[0]), line: s.line.n, origin: t }); say(s, `Last ${about === 'restore' ? 'restore' : 'recovery'} test: ${date}${took ? `, which took ${took.text}` : ''}`); return }
  if (denied) { d.tests.push({ at: 'never', about, protections: on, servers, line: s.line.n, origin: t }); d.remarks.push({ topic: 'test', stance: 'no', text: t, line: s.line.n }); say(s, `${about === 'restore' ? 'Restores have' : 'Recovery has'} never been tested`); return }
  if (!d.tests.length) d.vagueTest = true
  say(s, 'Recovery is tested, with no date given')
}
