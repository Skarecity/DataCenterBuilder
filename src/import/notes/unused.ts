import type { Draft } from '../draft'
import { num, toMinutes } from '../text'
import type { DObject } from '../types'
import type { Sentence } from './sentences'

/**
 * Checks every figure in a sentence against what the sentence led to. A figure that appears nowhere in the result was
 * ignored, and an ignored figure has to be shown to the person who pasted it.
 */

type Kind = 'size' | 'cores' | 'percent' | 'time' | 'delay' | 'speed' | 'distance' | 'level'
interface Fig { at: number; end: number; kind: Kind; v: number; text: string }

const N = String.raw`(?<![\w.,-]|\b[A-Z]{1,4})(\d[\d,]*(?:\.\d+)?)`
const FORMS: [Kind, RegExp, (m: RegExpMatchArray) => number][] = [
  ['speed', new RegExp(String.raw`${N}\s*-?\s*(Gb|Mb|G)(?:ps|E|\/s|its?|it\/s)?(?:\b|(?=\s+FC))(?!\s*(?:of\s+)?(?:memory|ram))`, 'g'), (m) => num(m[1])! / (m[2] === 'Mb' ? 1000 : 1)],
  ['size', new RegExp(String.raw`${N}\s*(?:([TG])(?:i?B)?|([PM])i?B)\b`, 'gi'), (m) => num(m[1])! * { p: 1e6, t: 1000, g: 1, m: 0.001 }[(m[2] ?? m[3])!.toLowerCase() as 'p' | 't' | 'g' | 'm']],
  ['cores', new RegExp(String.raw`${N}[\s-]*(?:(?:active|physical|dedicated|virtual)\s+)?(?:cores?|v?CPUs?|CPs?|IFLs?|ways?)\b(?!\s+(?:switch|router|network|layer))`, 'gi'), (m) => num(m[1])!],
  ['percent', new RegExp(String.raw`${N}\s*(?:%|percent\b|pct\b)`, 'gi'), (m) => num(m[1])!],
  ['delay', new RegExp(String.raw`${N}\s*(?:ms|milliseconds?)\b`, 'gi'), (m) => num(m[1])!],
  ['time', new RegExp(String.raw`${N}\s*-?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|wks?|months?|years?|yrs?)\b`, 'gi'), (m) => toMinutes(m[1]!, m[2]!) ?? 0],
  ['distance', new RegExp(String.raw`${N}\s*-?\s*(kms?|kilomet(?:er|re)s?|miles?)\b`, 'gi'), (m) => num(m[1])! * (/^m/i.test(m[2]!) ? 1.609 : 1)],
  ['level', /(?<![\w.])(\d{1,2}\.\d{1,2}(?:\.\d+)*)(?![\w%]|\s*(?:x|TB|GB|PB|T|G|Gb|Mb|km|ms|%|percent|hours?|hrs?|min\w*|days?|weeks?|years?|months?|miles?)\b)(?:\s*(?:TR|TL|SP)\s?\d+)?|\b(?:TR|TL|SP)\s?\d+\b/g, () => 0],
]
function figures(text: string): Fig[] {
  const out: Fig[] = []
  for (const [kind, re, value] of FORMS) for (const m of text.matchAll(re)) if (!(kind === 'cores' && value(m) > 1000) && !out.some((x) => m.index < x.end && m.index + m[0].length > x.at)) out.push({ at: m.index, end: m.index + m[0].length, kind, v: value(m), text: m[0] })
  return out.sort((a, b) => a.at - b.at)
}

/** Everything this sentence is known to have set, in the units above. */
function known(d: Draft, s: Sentence): Map<Kind, number[]> {
  const out = new Map<Kind, number[]>(), add = (k: Kind, ...v: (number | undefined)[]) => out.set(k, [...(out.get(k) ?? []), ...v.filter((x): x is number => x !== undefined)])
  const words = s.said.filter((x) => !x.startsWith('Not used')).join('. ')
  for (const f of figures(words)) add(f.kind, f.v)
  for (const m of words.matchAll(/(\d+(?:\.\d+)?) (?:active|TB|GB)?/g)) if (/active/.test(m[0])) add('cores', +m[1]!)
  if (/every day|daily|every night/i.test(words)) add('time', 1440)
  if (/every week/i.test(words)) add('time', 10080)
  const here = (x: DObject) => x.line === s.line.n || x.origin === s.text
  for (const x of new Set<DObject>([...s.objects, ...s.devices, ...s.partitions, ...d.protections.filter(here), ...d.links.filter(here)])) {
    if (x.what === 'device') {
      const c = x.config
      add('cores', c.coresInstalled, c.coresActive); add('size', c.memoryGB); add('percent', x.usedPercent); add('speed', d.switchSpeed.get(x))
      for (const tb of [c.usableTB, c.usedTB, c.effectiveTB]) if (tb !== undefined) add('size', tb * 1000)
      if (c.usableTB && c.usedTB) add('percent', (c.usedTB / c.usableTB) * 100, 100 - (c.usedTB / c.usableTB) * 100)
      for (const f of figures(c.notes ?? '')) add(f.kind, f.v)
    } else if (x.what === 'partition') { add('cores', x.cores, x.virtualProcessors); add('size', x.memoryGB); if (x.diskTB !== undefined) add('size', x.diskTB * 1000) } else if (x.what === 'protection') add('time', x.rpoMin, x.everyMin, x.offsiteEveryMin, x.testTookMin, x.retentionDays === undefined ? undefined : x.retentionDays * 1440)
    else if (x.what === 'workload') add('time', x.rpoTargetMin, x.rtoTargetMin); else if (x.what === 'link') { add('speed', x.speedGb); add('distance', x.distanceKm); add('delay', x.rttMs) } else if (x.what === 'site') add('distance', x.distanceKm)
  }
  for (const t of d.targets) if (t.line === s.line.n) add('time', t.rpoMin, t.rtoMin)
  for (const t of d.tests) if (t.line === s.line.n) add('time', t.tookMin)
  for (const c of d.circuits) { add('speed', c.speedGb); add('distance', c.distanceKm); add('delay', c.rttMs) }
  for (const x of d.sites) add('distance', x.distanceKm)
  if (/\bof (?:the |that )?\d/i.test(s.text)) for (const x of d.devices) for (const tb of [x.config.usableTB, x.config.usedTB]) if (tb !== undefined) add('size', tb * 1000) // "14 of the 33 TB used"
  return out
}
const near = (a: number, b: number) => Math.abs(a - b) <= 0.03 * Math.max(a, b) + 1e-9

/** The figures of a sentence that led to nothing. `skip` marks the words already accounted for, such as a product's name. */
export function unusedFigures(d: Draft, s: Sentence, skip: (from: number, to: number) => boolean): Fig[] {
  if (!s.partitions.length && d.remarks.some((r) => r.line === s.line.n && r.text === s.text)) return [] // the whole sentence is kept as something the client wants or no longer has
  const have = known(d, s), levels = [...s.said, ...d.partitions.map((p) => p.osVersion), ...d.software.map((x) => `${x.version ?? ''} ${x.label ?? ''}`), ...d.devices.map((x) => `${x.config.firmware ?? ''} ${x.config.notes ?? ''}`)].join(' | ').toLowerCase().replace(/\s+/g, '')
  return figures(s.text).filter((f) => {
    if (skip(f.at, f.end)) return false
    if (f.kind === 'level') return !levels.includes(f.text.toLowerCase().replace(/\s+/g, ''))
    const all = f.kind === 'speed' || f.kind === 'size' ? [...(have.get('speed') ?? []), ...(have.get('size') ?? []), ...(have.get('size') ?? []).map((x) => (x * 1000) / 1024)] : have.get(f.kind) ?? []
    return !all.some((x) => near(x, f.v))
  })
}
