import type { ReactNode } from 'react'
import { catalog } from '@/catalog/browser'
import type { Claim, Confidence, Fact } from '@/catalog/schema'
import type { Assumption, Device } from '@/model/environment'

const CONF: Record<Confidence, { text: string; help: string }> = {
  verified: { text: 'read at source', help: 'Read in a vendor datasheet, manual, Redbook, announcement or standard' },
  reported: { text: 'reported', help: 'From a secondary source or a search summary. Confirm before relying on it' },
  estimated: { text: 'estimate', help: 'Reasoned from related products, not confirmed' },
}

/** A machine the notes never mentioned, drawn because something needs it. That is not the same as one we failed to recognize. */
export const drawnByUs = (d: Device) => !d.productId && d.assumed.some((a) => a.field === 'product')

/** Where a fact comes from, always next to the fact. */
export function Cite({ owner, src, confidence }: { owner: string; src: string[]; confidence?: Confidence }) {
  const list = catalog.sourcesFor(owner, src)
  const first = list[0]
  return (
    <span className="conf" title={[confidence && CONF[confidence].help, ...list.map((s) => s.title)].filter(Boolean).join('\n')}>
      {first ? <a href={first.url} target="_blank" rel="noreferrer">{confidence ? CONF[confidence].text : 'source'}</a> : confidence && CONF[confidence].text}
      {list.length > 1 && ` and ${list.length - 1} more`}
    </span>
  )
}

export function Points({ items, owner, tone }: { items: Claim[]; owner: string; tone: 'good' | 'bad' }) {
  return <ul className={`points ${tone}`}>{items.map((c) => <li key={c.text}>{c.text}{c.detail && <small>{c.detail}</small>} <Cite owner={owner} src={c.src} confidence={c.confidence} /></li>)}</ul>
}

const show = (f: Fact) => `${typeof f.value === 'boolean' ? (f.value ? 'Yes' : 'No') : typeof f.value === 'number' ? f.value.toLocaleString('en-US') : f.value}${f.unit ? ` ${f.unit}` : ''}`

export function Facts({ items, owner }: { items: Fact[]; owner: string }) {
  const groups = new Map<string, Fact[]>()
  for (const f of items) groups.set(f.group ?? '', [...(groups.get(f.group ?? '') ?? []), f])
  return (
    <dl className="facts">
      {[...groups].map(([g, list]) => [
        g && <dt key={g} className="sub">{g}</dt>,
        ...list.map((f) => [<dt key={`${g}${f.label}`}>{f.label}</dt>, <dd key={`${g}${f.label}v`}>{show(f)} <Cite owner={owner} src={f.src} confidence={f.confidence} />{f.note && <div className="soft small" style={{ fontWeight: 400 }}>{f.note}</div>}</dd>]),
      ])}
    </dl>
  )
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return <section><div style={{ display: 'flex', gap: 12, alignItems: 'baseline', justifyContent: 'space-between' }}><h3>{title}</h3>{aside}</div>{children}</section>
}

const FIELDS: Record<string, string> = {
  osId: 'operating system', osVersion: 'level', count: 'how many', usableTB: 'usable capacity', usedTB: 'used capacity', memoryGB: 'memory', scope: 'what it protects', members: 'where it runs', to: 'where copies go', toSite: 'site that receives copies',
  from: 'where copies start', device: 'the machine', kind: 'type', path: 'route', rpoTargetMin: 'data they can afford to lose, in minutes', rtoTargetMin: 'time it can be down, in minutes', rpoMin: 'how far behind, in minutes', everyMin: 'how often, in minutes', offline: 'kept offline',
  distanceKm: 'distance in km', speedGb: 'speed in Gb', productId: 'product', siteId: 'site', deviceId: 'the machine', toDeviceId: 'where copies go', toSiteId: 'site that receives copies', fromDeviceId: 'where copies start',
}
/** A field as the person who has to confirm it would call it. */
export const fieldName = (f: string) => FIELDS[f] ?? f.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
const sentence = (s: string) => s[0]!.toUpperCase() + s.slice(1)

export function Assumed({ items }: { items: Assumption[] }) {
  if (!items.length) return null
  return <section><h3>Filled in, not told to us</h3><ul className="points">{items.map((a) => <li key={a.field}>{/^proposed/.test(a.field) ? a.why : <>{sentence(fieldName(a.field))}: {a.value}<small>{a.why}</small></>}</li>)}</ul></section>
}

/** 95 minutes reads "1 h 35 min". Rounds the way a person would say it. */
export function duration(min: number): string {
  if (min === 0) return 'none'
  if (min < 1) { const s = min * 60; return s < 1 ? 'under a second' : `${Math.round(s)} s` }
  if (min < 90) return `${Math.round(min)} min`
  if (min < 48 * 60) { const h = Math.floor(min / 60), m = Math.round((min % 60) / 5) * 5; return h >= 10 || !m || m === 60 ? `${Math.round(min / 60)} h` : `${h} h ${m} min` }
  const d = min / 1440
  return `${d < 10 ? Math.round(d * 2) / 2 : Math.round(d)} days`
}
/** An estimate, rounded the way the sentences round it: to half an hour, not to five minutes. */
const rough = (min: number) => duration(min >= 90 && min < 600 ? Math.round(min / 30) * 30 : min)
export const span = (r: { min: number; max: number } | null | undefined) => (!r ? 'not known' : r.min === r.max ? duration(r.min) : rough(r.min) === rough(r.max) ? rough(r.min) : r.min === 0 ? `up to ${rough(r.max)}` : `${rough(r.min)} to ${rough(r.max)}`)

const fmt = (v: number, unit: string) => `${v >= 100 ? Math.round(v).toLocaleString('en-US') : v >= 10 ? Math.round(v) : +v.toFixed(v >= 1 ? 1 : 2)} ${unit}`
/** A time in microseconds, in the unit that suits it. */
export function micros(us: number): string {
  if (us < 1) return fmt(us * 1000, 'ns')
  if (us < 1000) return fmt(us, 'µs')
  if (us < 1e6) return fmt(us / 1000, 'ms')
  return duration(us / 6e7)
}
/** The same time if one 100 ns memory read lasted a second. */
export function human(us: number): string {
  const s = us * 10
  if (s < 90) return `${s < 10 ? +s.toFixed(1) : Math.round(s)} seconds`
  if (s < 5400) return `${Math.round(s / 60)} minutes`
  if (s < 129600) return `${Math.round(s / 3600)} hours`
  if (s < 5184000) return `${Math.round(s / 86400)} days`
  return s < 63072000 ? `${Math.round(s / 2628000)} months` : `${Math.round(s / 31536000)} years`
}
export const microsSpan = (r: { min: number; max: number }, f = micros) => (f(r.min) === f(r.max) ? f(r.min) : `${f(r.min)} to ${f(r.max)}`)

export const metres = (m: number, us: boolean) => (us ? `${(m * 39.3701).toFixed(1)} in` : `${Math.round(m * 1000)} mm`)
export const kilos = (kg: number, us: boolean) => (us ? `${Math.round(kg * 2.20462).toLocaleString('en-US')} lb` : `${Math.round(kg).toLocaleString('en-US')} kg`)
export const when = (iso?: string) => {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  if (!m) return String(y)
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]
  return d ? `${month} ${d}, ${y}` : `${month} ${y}`
}
