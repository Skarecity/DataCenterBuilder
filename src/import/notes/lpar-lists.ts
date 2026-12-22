import type { Draft } from '../draft'
import { cap, COUNT_WORD, plural } from '../text'
import type { DDevice, DPartition } from '../types'
import { siteAt, siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { stanceOf } from './stance'

/** Partitions told apart only by what they are for: "3 LPARs on it: prod, test and a webserver one". */

const LIST = new RegExp(String.raw`\b(?:(\d{1,2}|${COUNT_WORD})\s*x?\s+)?(?:[A-Za-z]+\s+)?(?:lpars?|partitions?)\b(?:\s+(?:on it|on there|there|in total|on (?:that|the) (?:box|one|server)|each))?\s*(?:[:(]|\s[-\u2013]\s|,\s*(?=one\s+(?:for|is)\b))\s*([^.;:)]+)`, 'i')
const JOB = String.raw`prod(?:uction)?|live|test(?:ing)?|qa|uat|dev(?:elopment)?|training|sand\s?box|staging|dr|ha|web(?:\s?server)?|batch|reporting|edi|hr|archive|backup`
const ITEM = new RegExp(String.raw`^(?:(?:and|plus)\s+)?(?:(?:an?|one|the)\s+)?(?:(?:is\s+)?for\s+|is\s+)?(${JOB})(?:\s+(?:one|lpar|partition|box|system|copy|environment))?(?=\s*$|\s+(?:in|at|on)\s)`, 'i')
const PURPOSE: [RegExp, NonNullable<DPartition['purpose']>][] = [[/^(?:dev|sand)/i, 'development'], [/^(?:test|qa|uat|training|staging)/i, 'test'], [/^dr$/i, 'dr'], [/^ha$/i, 'ha']]

/** Draws the ones the list adds. Names in the same list are read elsewhere, so every other entry has to be a job for this to count as a list. */
export function listedJobs(d: Draft, s: Sentence, hostOf: (site: ReturnType<typeof siteAt>, at: number) => DDevice | undefined, named: DPartition[], fresh: DPartition[]): DPartition[] {
  const m = s.base === 'is' ? LIST.exec(s.text) : null
  if (!m || stanceOf(s.text, m.index, m.index + 4, s.base) !== 'is') return []
  const from = m.index + m[0].length - m[2]!.length, items: { word: string; at: number }[] = []
  let at = from, others = 0
  for (const raw of m[2]!.split(/(\s*,\s*|\s+(?:and|&|plus)\s+|\s*\+\s*)/)) {
    const hit = named.some((p) => p.name.toLowerCase() === raw.trim().toLowerCase()) ? null : ITEM.exec(raw.trim())
    if (hit) items.push({ word: hit[1]!.toLowerCase(), at }); else if (/[A-Za-z\d]/.test(raw) && !/^\s*(?:and|&|plus)\s*$/.test(raw) && !named.some((p) => raw.toLowerCase().includes(p.name.toLowerCase()))) others++
    at += raw.length
  }
  if (!items.length || others || items.length + named.length < 2) return []
  const refs = siteRefs(d, s.text), out: DPartition[] = [], pool = [...fresh]
  for (const { word, at: pos } of items) {
    const host = hostOf(siteAt(d, refs, s.text, pos, pos + word.length, s), pos)
    if (!host) continue
    const beside = d.partitions.filter((p) => p.device === host && p.kind !== 'vios' && p.osId), os = new Set(beside.map((p) => p.osId)).size === 1 ? beside[0] : undefined, purpose = PURPOSE.find(([re]) => re.test(word))?.[1] ?? 'production'
    // the one that stood for the whole machine becomes the first on the list
    const stand = pool.shift() ?? d.partitions.find((p) => p.device === host && p.kind !== 'vios' && !p.named && !p.settled && !out.includes(p) && (p.purpose ?? 'production') === purpose)
    const system = d.shortName(stand?.osId ?? os?.osId)?.replace(/\s*\(.*\)/, ''), job = /^(?:prod|live)/.test(word) ? 'Production' : /^dev/.test(word) ? 'Development' : /^web/.test(word) ? 'Web server' : /^(?:qa|uat|dr|ha|edi|hr)$/.test(word) ? word.toUpperCase() : cap(word), said = system ? `${job} ${system}` : job
    const p = stand ?? d.partition({ said, device: host, kind: 'lpar', origin: s.text, line: s.line.n })
    p.name = said; p.purpose = purpose; p.settled = true
    p.assumed = p.assumed.filter((a) => a.field !== 'name')
    if (!p.osId && os) { p.osId = os.osId; p.osVersion = os.osVersion; d.assume(p, 'osId', `${d.catalog.nameOf(os.osId)}${os.osVersion ? ` ${os.osVersion}` : ''}`, `it is the only operating system named on ${host.name}`) }
    out.push(p)
  }
  if (out.length) say(s, `${plural(out.length, 'partition')} told apart by what they are for: ${out.map((p) => p.name).join(', ')}`, ...out)
  return out
}
