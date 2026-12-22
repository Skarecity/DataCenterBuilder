import type { Draft } from '../draft'
import { appsIn, placeApp, tierNear, tierOf } from '../notes/apps'
import { cap, squash } from '../text'
import type { DPartition } from '../types'

/** VMware teams write what a machine does in its note. Machines whose notes open with the same words do one job together. */

const PLUMBING = /\b(?:domain controllers?|active directory|dns|dhcp|v-?center|print\w*|backups?|veeam|monitor\w*|jump|proxy|management (?:server|station|console|vm)|templates?|licen[cs]e|patch\w*|wsus|antivirus|archive|auditors?|decommission\w*|old|retired|spare|owner|contact|created|deployed|do not|test)\b/i
const MOST = 12

export function workFromNotes(d: Draft) {
  const groups = new Map<string, { name: string; on: DPartition[] }>()
  for (const p of d.partitions) {
    if (!p.note || p.kind !== 'vm') continue
    const job = p.note.split(/[,;:(.]|\s[-\u2013]\s/)[0]!.trim()
    if (/\b(?:domain controllers?|v-?center|veeam|print|dns|monitoring)\b/i.test(p.note) && (!p.purpose || p.purpose === 'production')) p.purpose = 'infrastructure'
    if (p.off || PLUMBING.test(job) || (p.purpose && p.purpose !== 'production') || job.length < 4 || job.length > 40 || job.split(/\s+/).length > 5 || !/[a-z]{3}/i.test(job)) continue
    const g = groups.get(squash(job)) ?? { name: job, on: [] }
    g.on.push(p); groups.set(squash(job), g)
  }
  // a job done by one machine counts when it is an application people would recognise
  const known = (g: { name: string }) => appsIn(d, g.name).filter((a) => a.stance === 'is' && a.kind === 'app')
  const worth = [...groups.values()].map((g) => ({ ...g, app: known(g)[0] })).filter((g) => g.on.length > 1 || g.app).sort((a, b) => b.on.length - a.on.length).slice(0, MOST)
  for (const g of worth) for (const p of g.on) {
    const line = { n: p.line ?? 0, text: p.origin ?? '' }, note = p.note!, rest = note.slice(g.name.length), told = tierNear(note, 0, 0), tier = tierOf(p.name) !== 'all' ? tierOf(p.name) : told !== 'all' ? told : /sql|database|\bdb\b/i.test(rest) ? 'db' : 'all'
    if (g.app) placeApp(d, { ...g.app, tier }, [p], line, p.origin ?? note)
    else { const w = d.workload(cap(g.name)); w.origin ??= `Note on ${p.name}: ${note}`; w.line ??= p.line; d.join(w, p, tier) }
    for (const a of appsIn(d, note)) if (a.kind !== 'app' && a.stance === 'is') placeApp(d, a, [p], line, p.origin ?? note)
  }
}
