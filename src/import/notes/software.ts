import type { Draft } from '../draft'
import type { Hit } from '../matcher'
import { listing, tally } from '../text'
import type { DDevice, DSoftware } from '../types'
import { isApp } from './apps'
import { isMachine } from './machines'
import { siteAt, siteRefs } from './places'
import { say, type Sentence } from './sentences'
import { stanceOf } from './stance'
import { versionAfter } from './partitions'

/** Software that is not an application, an operating system or a way of protecting data, plus the room: power and cooling. */

const HANDLED = /^(?:os|backup|ha-dr|cloud-provider|cloud-compute|cloud-storage|rack|power|cooling|drive|adapter)$/
const ROOM: [RegExp, 'ups' | 'generator', string][] = [[/\bUPS\b|\buninterruptible\b/, 'ups', 'UPS'], [/\bgenerators?\b|\bgenset\b/i, 'generator', 'generator']]

export function readSoftware(d: Draft, s: Sentence, hits: Hit[]) {
  const t = s.text, refs = siteRefs(d, t)
  const hmc = /\b(?:hmc\b.{0,16}\bvirtual|virtual hmc|vhmc)\b/i.exec(t), vhmc = hmc && stanceOf(t, hmc.index, hmc.index + hmc[0].length, s.base) === 'is' ? d.matcher.best('vHMC')?.products[0] : undefined
  if (vhmc) say(s, 'The HMC is a virtual appliance, so no separate box is drawn', d.install({ productId: vhmc.id, on: { kind: 'environment' }, origin: t, line: s.line.n }))
  for (const h of hits) {
    const p = h.product
    if (hmc && /hmc/i.test(h.text)) continue
    if (h.name || (p ? HANDLED.test(p.category) || isMachine(p) || isApp(p) || /virtual i\/o server/i.test(p.name) : !h.products.every((x) => !HANDLED.test(x.category) && !isMachine(x) && !isApp(x)))) continue
    if (/^\s*(?:admin\w*|teams?|guys?|skills?|people|person|expertise|licen[cs]es? expire)/i.test(t.slice(h.end))) continue
    if (/^vmware$/i.test(h.text) && /^\s*(?:site recovery|srm|admin)/i.test(t.slice(h.end))) continue
    if (p?.category === 'hypervisor' && d.hypervised.size && /^\s+side\b/i.test(t.slice(h.end))) continue // "tested the VMware side in May" is about hosts already read
    const name = p?.name ?? h.text, stance = stanceOf(t, h.start, h.end, s.base)
    if (stance !== 'is') { d.remarks.push({ topic: name, stance, text: t, line: s.line.n }); say(s, `${{ no: 'Not in place, so not drawn', plan: 'Only being considered, so not drawn', was: 'No longer used, so not drawn', maybe: 'In doubt, so not drawn' }[stance]}: ${name}`); continue }
    const servers = s.devices.filter((x) => d.is(x, 'server', 'mainframe', 'cloud-compute')), site = siteAt(d, refs, t, h.start, h.end, s), hyper = p?.category === 'hypervisor'
    const arch = /power/i.test(name) ? 'power' : 'x86', on: DSoftware['on'][] = []
    const hosts: DDevice[] = hyper ? (servers.filter((x) => (d.archOf(x) ?? arch) === arch).length ? servers.filter((x) => (d.archOf(x) ?? arch) === arch) : d.devices.filter((x) => d.is(x, 'server') && d.archOf(x) === arch && (!site || !x.site || x.site === site || refs.length === 0))) : servers.length === 1 || p?.category === 'container-platform' ? servers : []
    if (hyper && arch === 'x86') hosts.forEach((x) => d.hypervised.add(x))
    if (hosts.length) hosts.forEach((at) => on.push({ kind: 'device', at })); else on.push(refs.length && site ? { kind: 'site', at: site } : { kind: 'environment' })
    const made = on.map((o) => d.install({ productId: p?.id, label: p ? undefined : h.text, version: versionAfter(t, h, hits), on: o, origin: t, line: s.line.n }))
    say(s, `Software: ${name}${made[0]?.version ? ` ${made[0].version}` : ''}${hosts.length ? ` on ${tally(hosts.map((x) => x.name))}` : ''}`, ...made)
  }
  namedTools(d, s, hits)
}

/** "SRM protects the VMware side. 3 Dell R740": VMware was named before the servers were, and they are the only ones it can run on. */
export function settleHypervisor(d: Draft) {
  for (const x of d.software.filter((y) => y.on.kind === 'environment' || y.on.kind === 'site')) {
    const p = d.catalog.product(x.productId), at = 'at' in x.on ? x.on.at : undefined
    if (p?.category !== 'hypervisor' || /power|\bz\//i.test(p.name) || d.hypervised.size) continue
    const hosts = d.devices.filter((y) => d.is(y, 'server') && d.archOf(y) === 'x86' && (!at || !y.site || y.site === at) && !d.partitions.some((q) => q.device === y && q.kind === 'bare-metal' && q.osId))
    if (!hosts.length) continue
    if (new Set(hosts.map((y) => y.productId ?? y.label)).size > 1) { d.ask(4, `Which servers run ${p.name.replace(/\s*\(.*\)/, '')}?`); continue }
    d.software.splice(d.software.indexOf(x), 1)
    for (const y of hosts) { const made = d.install({ ...x, on: { kind: 'device', at: y } }); d.assume(made, 'on', y.name, 'the text names VMware without saying where it runs, and these are the only servers it could be on'); d.hypervised.add(y) }
  }
}

/** Tools and subsystems worth keeping by name even when the library has no entry for them. */
const KNOWN_BY_NAME = /\b(?:CICS|IMS(?= )|RACF|Zabbix|Nagios|PRTG|Dynatrace|Datadog|ServiceNow|SolarWinds|Puppet|Chef|SaltStack|Jenkins|Control-M|Splunk|QRadar|Instana|Turbonomic|Ansible|Terraform|CrowdStrike)\b/g
function namedTools(d: Draft, s: Sentence, hits: Hit[]) {
  for (const m of s.text.matchAll(KNOWN_BY_NAME)) {
    if (hits.some((h) => m.index < h.end && m.index + m[0].length > h.start) || stanceOf(s.text, m.index, m.index + m[0].length, s.base) !== 'is') continue
    const on: DSoftware['on'][] = s.partitions.length ? s.partitions.map((at) => ({ kind: 'partition', at })) : [{ kind: 'environment' }]
    say(s, `Software: ${m[0]}`, ...on.map((o) => d.install({ label: m[0], on: o, origin: s.text, line: s.line.n })))
  }
}

export function readRoom(d: Draft, s: Sentence) {
  const t = s.text, refs = siteRefs(d, t)
  for (const [re, key, word] of ROOM) {
    const m = re.exec(t)
    if (!m) continue
    const stance = stanceOf(t, m.index, m.index + m[0].length, s.base), site = siteAt(d, refs, t, m.index, m.index + m[0].length, s) ?? d.home
    const everywhere = /\b(?:both|all|each|every|either|two) (?:of the |the )?(?:data ?cent(?:er|re)s?|sites?|rooms?|locations?|buildings?)\b/i.test(t) ? d.sites.filter((x) => x.kind !== 'cloud') : []
    if (stance === 'is' || stance === 'no') {
      for (const at of everywhere.length ? everywhere : [site]) d.room.push({ key, has: stance === 'is', site: at })
      say(s, `${stance === 'is' ? 'Has' : 'No'} ${word}${everywhere.length > 1 ? ` at ${listing(everywhere.map((x) => x.name))}` : site?.name ? ` at ${site.name}` : ''}`)
    } else say(s, `${word}: ${stance === 'plan' ? 'only being considered' : stance === 'was' ? 'no longer there' : 'in doubt'}`)
  }
  const feeds = /\b(single|one|1|dual|two|2|both|redundant|A ?(?:and|\/|\+|&) ?B)[\s-]+(?:\w+\s+)?power (?:feeds?|paths?|sources?|circuits?|suppl(?:y|ies) to the room|grids?)\b/i.exec(t)
  if (feeds) {
    const n = /single|one|^1/i.test(feeds[1]!) ? 1 : 2, no = stanceOf(t, feeds.index, feeds.index + feeds[0].length, s.base) === 'no'
    const v: 1 | 2 = no ? (n === 2 ? 1 : 2) : n as 1 | 2
    d.room.push({ key: 'powerFeeds', has: v === 2, site: siteAt(d, refs, t, feeds.index, feeds.index + feeds[0].length, s) ?? d.home })
    say(s, v === 1 ? 'A single power feed' : 'Two power feeds')
  }
}
