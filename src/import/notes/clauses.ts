import type { Draft } from '../draft'
import type { DDevice, DSite } from '../types'
import type { Sentence } from './sentences'

/** What belongs together inside one sentence: "SQL Server runs on a R640 and we use PostgreSQL on 3 Ubuntu VMs" says two things. */

export interface Mark { start: number; end: number; kind: 'app' | 'os' | 'machine'; many?: boolean }
export interface Unit { start: number; end: number; apps: number; systems: number; machines: number }

const HARD = /[;|]|(?:^|\s)(?:while|whereas|but|although)(?=\s)/

/** Cuts a sentence at its commas and conjunctions, then puts back together what only makes sense together. Nothing crosses a "but" or a semicolon. */
export function unitsOf(text: string, marks: Mark[]): Unit[] {
  const cuts: { at: number; to: number; hard: boolean; and: boolean }[] = []
  for (const m of text.matchAll(/,(?!\d)|[;|]|\s(?:and|plus|&|\+|while|whereas|but|although)(?=\s)/g)) {
    const before = text.slice(0, m.index), open = (before.match(/\(/g)?.length ?? 0) > (before.match(/\)/g)?.length ?? 0)
    if (!open && !marks.some((k) => m.index > k.start && m.index < k.end)) cuts.push({ at: m.index, to: m.index + m[0].length, hard: HARD.test(m[0]), and: /and|&|\+|plus/.test(m[0]) })
  }
  const pieces = [{ at: 0, to: 0, hard: true, and: false }, ...cuts].map((c, i, all) => {
    const start = c.to, end = all[i + 1]?.at ?? text.length, own = marks.filter((k) => k.start >= start && k.end <= end), of = (kind: Mark['kind']) => own.filter((k) => k.kind === kind)
    return { ...c, start, end, own, a: of('app').length, o: of('os').length, m: of('machine').length, many: own.some((k) => k.kind === 'os' && k.many), appFirst: own.length > 0 && own[0]!.kind === 'app' }
  })
  const out: Unit[] = []
  pieces.forEach((p, i) => {
    const cur = out.at(-1), anchored = !!cur && cur.systems + cur.machines > 0
    // "Oracle and SAP on RHEL": the first one waits for what it runs on
    const ahead = p.a > 0 && !p.o && !p.m && pieces.slice(i + 1).find((x, j, rest) => rest.slice(0, j + 1).every((y) => !y.hard) && x.own.length > 0), waits = !!ahead && ahead.appFirst && ahead.o + ahead.m > 0
    const joins = !!cur && !p.hard && (!p.own.length ? true
      : p.a && (p.o || p.m) ? !cur.systems && (!cur.apps ? !(cur.machines && p.m) || p.and : !anchored)
      : p.a ? !waits || !cur.apps
      : p.o ? !cur.systems && !(p.many && cur.apps && cur.machines) && !(p.m && cur.machines && !p.and)
      : p.and && !cur.apps && !cur.systems)
    if (joins) { cur.end = p.end; cur.apps += p.a; cur.systems += p.o; cur.machines += p.m } else out.push({ start: p.start, end: p.end, apps: p.a, systems: p.o, machines: p.m })
  })
  return out
}
export const unitAt = (units: Unit[], at: number) => units.find((u) => at >= u.start && at < u.end)

const POINTS = /\b(?:it|its|there|that|this|those|these|they|them|same|here|dr|disaster|recovery|standby|backup|replica|second|other)\b/i
/** "DR is in Tulsa on an S914. IBM i 7.5.": a statement with no place and no machine is about production, unless production is already known to differ. */
export function backHome(d: Draft, s: Sentence, server: DDevice | undefined, talked: string | undefined, fits: (x: DDevice) => boolean, settled: (x: DDevice) => boolean): DDevice[] {
  if (!server?.site || server.site.role === 'production' || s.site || s.spot || s.devices.length || POINTS.test(s.text)) return []
  // "The S914 has 8 cores. IBM i 7.4.": that was about the machine, not about where recovery is
  if (talked && /^\W*(?:the|that|this|our|their)\s+(?:\w+\s+)?[A-Z]*\d{3}/i.test(talked)) return []
  const home = d.devices.filter((x) => x !== server && fits(x) && (x.site ? x.site.role === 'production' || (!x.site.roleSaid && x.site !== server.site) : true))
  return home.length && !home.some(settled) ? home : []
}

const ALL_OF = /^\W*(?:both|all|each|they (?:all|both))\b(?!\s+(?:sites?|locations?|data|partitions?|lpars?|vms?|databases?|applications?|apps|backups?|copies|production|of (?:our|their) (?:data|apps))\b)|\bon\s+(?:both|all (?:of them|two|three|four|servers|machines|boxes)|the lot|each(?: of them)?|every (?:box|machine|server)|either)\b(?!\s+(?:sites?|lpars?|partitions?|vms?))|,\s*(?:both|all|each)\s+(?:with|on|running|run|at)\b/i
/** "Both run IBM i 7.5", "IBM i 7.4 on both": the machines meant, when the words cover more than one. */
export function everyServer(d: Draft, s: Sentence, group: DDevice[] | undefined, fits: (x: DDevice) => boolean, place: DSite | undefined): DDevice[] {
  const m = ALL_OF.exec(s.text)
  if (!m) return []
  const here = s.devices.filter(fits), pool = here.length > 1 ? here : here.length ? [] : d.devices.filter((x) => fits(x) && !x.generic && (!place || x.site === place)), both = /both|either|two/i.test(m[0])
  if (pool.length < 2) return []
  if (!both) return pool.length < 9 ? pool : []
  return pool.length === 2 ? pool : group?.length === 2 && group.every(fits) ? group : []
}
