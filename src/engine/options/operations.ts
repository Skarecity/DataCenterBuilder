import type { Partition } from '@/model/environment'
import { CHANGED, type Ctx } from '../findings/context'
import { count, list, verb } from '../findings/text'
import type { Raised } from '../findings/types'
import type { Build } from './build'
import { limitOf } from './landing'
import type { Proposal } from './types'
import { few, names, what } from './words'

/** Day-to-day running: doing work the same way each time, seeing trouble early, and rehearsing the hard day. */

const ANSIBLE = 'red-hat-ansible', TERRAFORM = 'hashicorp-terraform', INSTANA = 'ibm-instana'

function automation(c: Ctx): Proposal[] {
  const oses = [...new Set(c.env.partitions.map((p) => p.osId))], home = c.homeSites[0] ?? c.env.sites[0]!, kinds = [oses.includes('ibm-i') && 'IBM i', oses.includes('ibm-aix') && 'AIX', oses.includes('ibm-vios') && 'Virtual I/O Servers', oses.some((o) => /linux|sles|ubuntu/.test(o ?? '')) && 'Linux', oses.includes('windows-server') && 'Windows', oses.includes('ibm-zos') && 'z/OS'].filter((x): x is string => !!x)
  return [{
    id: 'automation', area: 'operations', effort: 'months', vendorNeutral: true, products: [ANSIBLE, TERRAFORM], title: 'Write routine work down as code, with Ansible and Terraform',
    pitch: `Ansible carries out the same checked steps on every system${kinds.length ? `: ${list(kinds, 6)} here` : ''}. Terraform does the same for what is created, such as virtual servers and cloud resources. Start with two tasks: reporting which fixes are missing, and applying them.`,
    gains: [`A security fix can reach all ${count(c.env.partitions.length, 'system')} in days, with a record of what was done.`, 'The knowledge is in files that others can read, not in one person\'s head.', 'The same files can rebuild a system at another site.'],
    tradeoffs: ['The first months cost more time than they save. Someone has to learn it and be given the hours.', 'A mistake is carried out everywhere just as faithfully. Test systems and a second pair of eyes are needed.', 'The tool holds the keys to every system, so it has to be guarded like the consoles.', 'The free versions work. Support, access control and a schedule are what the paid ones add.'],
    prerequisites: [{ text: 'One person can spend a day a week on it for the first three months.', met: 'unknown' }, { text: 'There is a test system for each operating system you use.', met: c.guests.every((p) => c.guests.some((q) => q.osId === p.osId && (q.purpose === 'test' || q.purpose === 'development'))) ? true : 'unknown' }], disruption: 'None.', alternatives: ['Built-in tools for each platform, such as update servers and scripts, if you have only a handful of systems'],
    build(b) { for (const productId of [ANSIBLE, TERRAFORM]) b.addSoftware({ productId, on: { kind: 'site', id: home.id } }) },
  }]
}

function observability(c: Ctx): Proposal[] {
  const home = c.homeSites[0] ?? c.env.sites[0]!, ibm = c.env.devices.filter((d) => c.isStorage(d) && /^ibm-/.test(d.productId ?? ''))
  return [{
    id: 'observability', area: 'operations', effort: 'weeks', vendorNeutral: true, products: [INSTANA, ...(ibm.length ? ['ibm-storage-insights'] : [])], title: 'Watch applications, servers and storage in one place',
    pitch: `Small agents report how long each step of ${what(c, c.important)} takes, and whether the time goes into the application, the server or the disks.${ibm.length ? ` Storage Insights adds ${names(ibm)}.` : ''}`,
    gains: ['Trouble shows up before users call.', 'Arguments about whose fault it is end sooner, because everyone looks at the same picture.', 'A year of measurements makes the next purchase a calculation instead of a guess.'], tradeoffs: ['Too many alarms are as bad as none. Expect some weeks of tuning.', 'Most products charge by host or by volume of data, and the bill grows quietly.', 'Data about your systems may be kept in the maker\'s cloud. Check that this is allowed.', ...(ibm.length ? limitOf(c.catalog, 'ibm-storage-insights', /free edition/i) : [])],
    prerequisites: [{ text: 'Someone looks at it each morning, and someone is called at night.', met: 'unknown' }], disruption: 'None. Agents can be added while systems run in most cases.', alternatives: ['Zabbix, Prometheus with Grafana, or the monitoring you may already have for the network'],
    build(b) { b.addSoftware({ productId: INSTANA, on: { kind: 'site', id: home.id } }); if (ibm.length) b.addSoftware({ productId: 'ibm-storage-insights', on: { kind: 'site', id: home.id } }) },
  }]
}

function orchestrate(c: Ctx): Proposal[] {
  const parts = c.important.filter((p) => c.liveAway(p).length && c.liveAway(p).every((x) => !x.automated)), xs = [...new Set(parts.flatMap((p) => c.liveAway(p)))]
  if (!parts.length) return []
  const power = parts.some((p) => c.arch(c.hostOf(p)) === 'power') && xs.some((x) => x.kind.endsWith('mirror')), vm = c.installed('vmware-vsphere').length > 0 && parts.some((p) => p.kind === 'vm'), there = list([...new Set(xs.map((x) => c.targetSite(x, parts.find((p) => c.protections(p).includes(x))!)?.name ?? 'the second site'))]), home = c.siteOf(parts[0])!
  const tool = [power && 'VM Recovery Manager DR for the Power partitions', vm && 'the recovery manager that goes with vSphere for the virtual machines', 'Ansible for the steps around them'].filter((x): x is string => !!x)
  return [{
    id: 'dr-orchestration', area: 'recovery', effort: 'months', vendorNeutral: !power, products: [...(power ? ['ibm-vmrm-dr'] : []), ANSIBLE], title: `Script the move to ${there}, and rehearse it twice a year`,
    pitch: `The order of storage, partitions, addresses and applications is written once and then run by software: ${list(tool)}. One person starts it, and the same script is used for tests.`, gains: [`The hours after losing ${home.name} go into deciding, not into typing.`, 'A test becomes routine, because it can run beside production in a closed network.', 'It works at three in the morning, whoever is on call.'],
    tradeoffs: ['The script is only right until the next change. Every new system has to be added to it.', 'A person still has to decide to go. That is deliberate: moving by mistake is also an outage.', 'It does not help against damaged data, which is copied like everything else.', ...(power ? ['The Power tool restarts whole partitions, so every recovery includes a boot and a check of the database.'] : [])],
    prerequisites: [{ text: `The storage and servers at ${there} are supported by the tool, at the levels in use.`, met: 'unknown' }, { text: 'Someone has the authority to declare a disaster, and a deputy.', met: 'unknown' }], disruption: 'None, apart from the tests.', alternatives: ['A printed plan that two people have walked through is a real improvement and can be done this month', { id: 'recovery-test' }],
    build(b) { for (const x of xs) b.change('protections', x.id, { automated: true }, { automated: 'Counts on the script being written and rehearsed.' }); if (power) b.addSoftware({ productId: 'ibm-vmrm-dr', on: { kind: 'site', id: home.id } }) },
  }]
}

/** Only for application servers whose vendor supports it, beside a cluster that is already there. */
function containers(c: Ctx, found: Raised[]): Proposal[] {
  const f = found.find((x) => x.ruleId === 'beside-cluster')
  if (!f) return []
  const parts = f.evidence.map((e) => c.partitions.get(e.id)).filter((p): p is Partition => !!p && p.kind !== 'container-node'), nodes = c.env.partitions.filter((p) => p.kind === 'container-node'), work = nodes.filter((p) => !/master|control|ctl|\bcp\d/i.test(p.name)), into = (work.length ? work : nodes).slice(0, 3), ws = c.workloadsOf(parts)
  return [{
    id: 'containers', area: 'operations', effort: 'months', vendorNeutral: true, products: [...new Set(c.env.software.map((s) => s.productId).filter((x): x is string => x === 'red-hat-openshift' || x === 'kubernetes'))], title: `Run the application servers of ${few(ws, 'applications')} on the cluster you already have`, pitch: `${names(parts)} ${verb(parts.map((p) => p.id), 'becomes a set', 'become sets')} of containers on ${names(into)}. The database stays where it is.`,
    gains: ['A new release goes out by replacing containers, and goes back the same way.', `${count(parts.length, 'operating system')} fewer to patch, back up and watch.`, 'The cluster starts another copy by itself when one stops.'], tradeoffs: ['It only pays off when the application is released often or needs to grow and shrink. For something that changes twice a year, a virtual machine is less work.', 'The team has to learn to build and run images, and logs and settings move to other places.', 'The cluster itself becomes more important, and so do its upgrades.', 'It does nothing for the database, which is usually the harder part.'],
    prerequisites: [{ text: `The vendor or team behind ${names(ws)} supports containers for the version in use.`, met: 'unknown' }, { text: `${names(into)} ${verb(into.map((p) => p.id), 'has', 'have')} room for it.`, met: 'unknown' }, { text: 'Both run on the same type of processor, or images exist for the cluster\'s type.', met: parts.every((p) => c.arch(c.hostOf(p)) === c.arch(c.hostOf(into[0]!))) ? true : 'unknown' }], disruption: 'Old and new can run side by side, and users move over a few at a time.', alternatives: ['Leave it as it is. Nothing is broken, and the effort may do more good elsewhere'],
    build(b) { moveIn(b, parts.map((p) => p.id), into.map((p) => p.id)) },
  }]
}
function moveIn(b: Build, partIds: string[], nodeIds: string[]) {
  const nodes = b.parts(nodeIds).map((p) => p.id), gone = new Set(b.parts(partIds).map((p) => p.id)), by = { field: CHANGED, value: b.by.id, why: `Part of the proposal "${b.by.title}".` }
  if (!nodes.length || !gone.size) return
  const env = b.env
  b.replaceWith({
    ...env, partitions: env.partitions.filter((p) => !gone.has(p.id)).map((p) => (nodes.includes(p.id) ? { ...p, assumed: [...p.assumed, by] } : p)), software: env.software.filter((s) => !(s.on.kind === 'partition' && gone.has(s.on.id ?? ''))),
    workloads: env.workloads.map((w) => { const moved = w.members.filter((m) => gone.has(m.partitionId)); if (!moved.length) return w; const kept = w.members.filter((m) => !gone.has(m.partitionId)); return { ...w, members: [...kept, ...[...new Set(moved.map((m) => m.tier))].flatMap((tier) => nodes.filter((n) => !kept.some((k) => k.partitionId === n && k.tier === tier)).map((partitionId) => ({ partitionId, tier })))] } }),
    // A copy that covered only what is gone goes too. An empty list would mean "everything at the site".
    protections: env.protections.flatMap((x) => { const left = x.scope.partitionIds.filter((p) => !gone.has(p)); return left.length || x.scope.deviceIds.length || !x.scope.partitionIds.length ? [{ ...x, scope: { ...x.scope, partitionIds: left } }] : [] }),
  })
}

export const operations = (c: Ctx, found: Raised[]): Proposal[] => {
  const has = (rule: string) => found.some((f) => f.ruleId === rule)
  return [...orchestrate(c), ...(has('automation-unknown') ? automation(c) : []), ...(has('monitoring-unknown') ? observability(c) : []), ...containers(c, found)]
}
