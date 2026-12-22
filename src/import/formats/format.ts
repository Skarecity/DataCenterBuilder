import type { Command } from '../command'
import type { Draft } from '../draft'
import type { DPartition, DSite, Line } from '../types'

export interface Context { cmd?: Command; site?: DSite }
export interface Format {
  id: string
  title: string
  /** Index just past the last line that belongs to this format, or `i` when line `i` does not start it. */
  end(lines: Line[], i: number, cmd?: Command): number
  parse(lines: Line[], d: Draft, ctx: Context): void
}

const PURPOSES: [RegExp, NonNullable<DPartition['purpose']>][] = [
  [/vio(?:s|\d|$|-|_)|\bnim\b|template|^tmpl|hmc|vcenter|^vcsa|^vc\d|^dc\d|jump|bastion/i, 'infrastructure'],
  [/(?:^|[^a-z])dr(?:[^a-z]|$)|[a-z]DR\d*$|_dr/, 'dr'], [/(?:^|[^a-z])ha(?:[^a-z]|$)|standby/i, 'ha'],
  [/dev(?!ice)|sandbox|sbx/i, 'development'], [/test|tst|(?:^|[^a-z])(?:qa|uat|stg)|(?:qa|uat|stg)\d*$|staging|train|\btrn/i, 'test'],
  [/prod|prd/i, 'production'],
]
/** What a name says a partition is for, if it says anything. */
export const purposeOf = (name: string): DPartition['purpose'] | undefined => PURPOSES.find(([re]) => re.test(name))?.[1]
export const setPurpose = (p: DPartition) => { p.purpose ??= p.kind === 'vios' ? 'infrastructure' : purposeOf(p.name) }

/** Turns level strings into the short form people use: 7300-03-01-2520 is 7.3 TL3 SP1, V7R4M0 is 7.4. */
export function osLevel(raw: string): string | undefined {
  const aix = /\b([5-7])([1-3])00-(\d\d)(?:-(\d\d))?(?:-\d{4})?\b/.exec(raw)
  if (aix) return `${aix[1]}.${aix[2]}${+aix[3]! ? ` TL${+aix[3]!}` : ' TL0'}${aix[4] ? ` SP${+aix[4]}` : ''}`
  const i = /\bV([4-7])R(\d)(?:M(\d))?/i.exec(raw)
  if (i) return `${i[1]}.${i[2]}${i[3] && i[3] !== '0' ? `.${i[3]}` : ''}`
  const v = /\b(\d+(?:\.\d+){1,3})\b/.exec(raw)
  if (!v) return undefined
  const tl = /\bTL\s?(\d+)/i.exec(raw), sp = /\bSP\s?(\d+)/i.exec(raw), tr = /\bTR\s?(\d+)/i.exec(raw)
  return [v[1]!.replace(/^(\d\.\d)\.0$/, '$1'), tl && `TL${tl[1]}`, sp && `SP${sp[1]}`, tr && `TR${tr[1]}`].filter(Boolean).join(' ')
}
/** The catalog's operating system products, by plain name, so nothing here depends on ids. */
export function osProduct(d: Draft, words: string): string | undefined { return d.matcher.best(words, (p) => p.category === 'os' || /virtual i\/o server/i.test(p.name))?.products.find((p) => p.category === 'os' || /virtual i\/o server/i.test(p.name))?.id }
/** Host names without their domain. */
export const shortHost = (s: string) => (/^\d+(?:\.\d+){3}$/.test(s) ? s : s.split('.')[0]!)
