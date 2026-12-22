import { isComputeHa, isSnapshot } from '../drills-protection'
import { carries, CLEAN_ROOM, DETECTION, type Ctx } from '../findings/context'
import { lockedOnline } from '../findings/cyber'
import { num } from '../findings/text'
import type { Raised } from '../findings/types'
import { holders } from './copies'
import { able, limitOf } from './landing'
import type { Proposal } from './types'
import { few, names, what } from './words'

/** Being sure of the copies, and keeping intruders away from them: a place to open them, a test, an alarm, a second factor, encryption. */

function cleanArea(c: Ctx): Proposal[] {
  const parts = c.important.filter((p) => lockedOnline(c, p).length), home = c.siteOf(parts[0])
  if (!parts.length || !home) return []
  const biggest = [...parts].sort((a, b) => (b.memoryGB ?? 0) - (a.memoryGB ?? 0))[0]!, host = c.hostOf(biggest)!, room = c.env.devices.find((d) => d.id !== host.id && c.isServer(d) && c.arch(d) === c.arch(host) && c.sites.get(d.siteId)?.kind !== 'cloud' && carries(c, d, [biggest]))
  const at = room ?? host, defender = c.catalog.product('ibm-storage-defender') ? ['ibm-storage-defender'] : []
  return [{
    id: 'clean-room', area: 'cyber', effort: 'weeks', vendorNeutral: true, products: defender, title: 'Set up a closed area where copies can be opened and checked',
    pitch: `A partition on ${at.name} with its own network, its own passwords and no route to production. Locked copies of ${what(c, parts)} are opened there every week and scanned, so you know which one is clean before you ever need it.`,
    gains: ['After an attack, the search for a clean copy takes hours instead of days, because most have been checked already.', 'It doubles as the place to practise recovery without touching production.'],
    tradeoffs: [`It needs ${biggest.memoryGB ? `${num(biggest.memoryGB)} GB of` : 'enough'} memory whenever a full copy is opened. On a shared server, that comes from somewhere else.`, 'Weekly checks are real work. An area that nobody uses is only a drawing.', 'A scan finds known patterns and strange changes. It does not prove that a copy is clean.', ...(parts.some((p) => p.kind !== 'vm') ? limitOf(c.catalog, 'ibm-storage-defender', /clean room automation/i) : [])],
    prerequisites: [{ text: `${at.name} has room to open the largest copy, ${biggest.name}.`, met: room ? (room.config.memoryGB ? true : 'unknown') : false }, { text: 'The network team can build a segment with no route to anything else.', met: 'unknown' }], disruption: 'None.', alternatives: ['A recovery area rented from a provider, opened only for tests and emergencies'],
    build(b) {
      if (!b.device(at.id)) return
      b.addSoftware({ label: CLEAN_ROOM, on: { kind: 'device', id: at.id } })
      b.addPartition({ name: b.freeName('CLEANROOM'), deviceId: at.id, kind: biggest.kind === 'vm' ? 'vm' : 'lpar', ...(biggest.osId ? { osId: biggest.osId } : {}), ...(biggest.osVersion ? { osVersion: biggest.osVersion } : {}), purpose: 'test', cores: 1, memoryGB: 16, why: { memoryGB: 'Small while idle. It grows for the hours when a copy is opened.' } })
    },
  }]
}

function detection(c: Ctx): Proposal[] {
  if (!c.important.length) return []
  const home = c.homeSites[0]!, arrays = holders(c, c.important)
  if (arrays.length && arrays.every((d) => able(c, c.product(d)?.id, 'ransomware-detection'))) return [{ // the arrays they own can do it, so nothing else has to be bought
    id: 'attack-detection', area: 'cyber', effort: 'days', vendorNeutral: arrays.every((d) => !/^ibm-/.test(c.product(d)!.id)), products: [...new Set(arrays.map((d) => c.product(d)!.id))], title: `Turn on the watch for encryption that ${few(arrays)} ${arrays.length > 1 ? 'offer' : 'offers'}`,
    pitch: `${names(arrays)} can look for data that suddenly starts to look encrypted, while it is written, and raise the alarm within minutes. It covers ${what(c, c.important)} without anything installed on the servers.`,
    gains: ['An attack that is noticed in an hour costs an hour of data. One that is noticed by users on Monday morning costs a weekend or more.', 'It marks the last copy that looked healthy, which saves time in the search for a clean one.'],
    tradeoffs: ['It will raise false alarms at year end or during a migration, and someone has to look at each one.', 'It sees damage that has started. It does not keep intruders out.', 'It sees blocks of data, not files or users, so finding the source takes other tools.'],
    prerequisites: [{ text: `The licence and software level on ${names(arrays)} include it.`, met: 'unknown' }, { text: 'Someone is on call to answer the alarm at night.', met: 'unknown' }], disruption: 'None.', alternatives: [{ id: 'immutable-snapshots' }, 'The security software you run on servers may already cover part of this'],
    build(b) { for (const d of arrays) if (b.device(d.id)) b.addSoftware({ label: DETECTION, on: { kind: 'device', id: d.id } }) },
  }]
  return [{
    id: 'attack-detection', area: 'cyber', effort: 'weeks', vendorNeutral: false, products: ['ibm-storage-defender'], title: 'Watch the backups and copies for signs of encryption',
    pitch: `Software compares each new copy of ${what(c, c.important)} with the last and raises the alarm when far more has changed than usual, or when files start to look like random data.`, gains: ['An attack that is noticed in an hour costs an hour of data. One that is noticed by users on Monday morning costs a weekend or more.', 'It marks the last copy that looked healthy, which saves time in the search for a clean one.'],
    tradeoffs: ['It will raise false alarms at year end or during a migration, and someone has to look at each one.', 'It sees damage that has started. It does not keep intruders out.', ...(c.important.some((p) => p.kind !== 'vm') ? limitOf(c.catalog, 'ibm-storage-defender', /no sensors for/i) : []), 'It is one more subscription and one more console.'],
    prerequisites: [{ text: 'Someone is on call to answer the alarm at night.', met: 'unknown' }], disruption: 'None.', alternatives: [{ id: 'immutable-snapshots' }, ...(arrays.some((d) => !able(c, c.product(d)?.id, 'ransomware-detection')) ? ['Newer arrays from several makers do this themselves, so it can come with the next storage replacement'] : []), 'The security software you run on servers may already cover part of this'],
    build: (b) => void b.addSoftware({ productId: 'ibm-storage-defender', label: 'Detection of unusual changes in copies', on: { kind: 'site', id: home.id } }),
  }]
}

function secondFactor(c: Ctx): Proposal[] {
  const power = c.env.devices.some((d) => c.arch(d) === 'power'), doors = names(c.env.devices.filter((d) => c.is(d, 'management-console') || c.isStorage(d)))
  return [{
    id: 'mfa', area: 'cyber', effort: 'weeks', vendorNeutral: true, products: power ? ['ibm-powersc', 'ibm-verify'] : ['ibm-verify'], title: 'Ask administrators for a second factor',
    pitch: `Sign-in to ${doors || 'servers, storage and consoles'} asks for a code or a key as well as a password, ideally through the same service your staff use for mail.`, gains: ['A stolen password alone no longer opens the consoles that can delete servers and storage.', 'Most cyber insurers and auditors now ask for exactly this.'],
    tradeoffs: ['If the sign-in service is down, nobody gets in. Keep two sealed emergency accounts, and test them.', 'Old consoles and scripts that sign in by themselves will break until each one is dealt with.', 'It protects the front door. A person who is already signed in, or a hole in the software, is another matter.'],
    prerequisites: [{ text: 'Consoles and arrays run levels that can use an outside sign-in service.', met: 'unknown' }, { text: 'Every administrator has a personal account. Shared ones cannot be protected this way.', met: 'unknown' }],
    disruption: 'None for users. Administrators sign in differently from the day it starts.', alternatives: ['A separate, locked-down computer as the only way to reach the consoles, as a first step', ...limitOf(c.catalog, 'ibm-i', /multi-factor|MFA/i).map((x) => x.replace(/\.$/, ''))],
    build: (b) => void b.addSoftware({ label: 'Multi-factor sign-in for administrators', on: { kind: 'environment' } }),
  }]
}

function encryptData(c: Ctx): Proposal[] {
  const ds = c.env.devices.filter((d) => d.config.encrypted === false && (c.isStorage(d) || c.is(d, 'tape-library', 'virtual-tape', 'backup-appliance')))
  if (!ds.length) return []
  return [{
    id: 'encrypt-storage', area: 'cyber', effort: 'days', vendorNeutral: true, products: [...new Set(ds.map((d) => d.productId).filter((x): x is string => !!x))], title: `Turn on encryption for ${few(ds)}`, pitch: `Data on ${names(ds)} becomes unreadable without the key, so a drive or tape that leaves the building gives nothing away.`,
    gains: ['Failed drives can go back to the maker without a worry.', 'It is an item you can tick off for most audits.'], tradeoffs: ['Lose the keys and you lose the data. They need a safe home, away from the machine itself.', 'It does nothing against someone who is signed in. To them, the data looks normal.', 'Some machines can only encrypt what is written after it is switched on, so existing data has to be moved once.'],
    prerequisites: ds.map((d) => ({ text: `${d.name} has the licence and hardware for encryption.`, met: able(c, c.product(d)?.id, 'encryption-at-rest') ? (c.can(c.product(d)?.id, 'encryption-at-rest') === 'built-in' ? true : 'unknown') : 'unknown' })), disruption: 'None while it runs, or a slow night if data has to be rewritten.', alternatives: ['Encrypt in the operating system or database instead, at the cost of processor time and compression'],
    build(b) { for (const d of ds) { const now = b.device(d.id); if (now) b.change('devices', d.id, { config: { ...now.config, encrypted: true } }) } },
  }]
}

function recoveryTest(c: Ctx): Proposal[] {
  const xs = c.env.protections.filter((x) => !isSnapshot(x) && x.kind !== 'restart-ha' && c.important.some((p) => c.protections(p).includes(x))), parts = c.important.filter((p) => xs.some((x) => c.protections(p).includes(x)))
  if (!xs.length) return []
  return [{
    id: 'recovery-test', area: 'recovery', effort: 'days', vendorNeutral: true, products: [], title: `Recover ${c.called(parts)} for real, once, on a quiet weekend`, pitch: `Restore ${names(parts)} from ${names(xs)} onto separate equipment, let users check the result, and write down every step and how long it took. Repeat it twice a year.`,
    gains: ['Estimates become facts: you will know the hours, the gaps and the missing passwords.', 'The people who would do it at three in the morning will have done it before.', 'Auditors and insurers accept a dated test report. They do not accept a plan.'],
    tradeoffs: ['It takes a weekend from several people, and the first try often fails. That is the point.', 'It needs somewhere to restore to. Without a spare server, rent one for the week.', 'A test proves that day\'s setup. It has to be repeated after every larger change.'],
    prerequisites: [{ text: `A server with room for ${names(parts)} is free or rented for the test, on a network that cannot reach production.`, met: 'unknown' }], disruption: 'None for users if it is done on separate equipment.', alternatives: ['Start with a single library, table or virtual machine this month, and do the full test later'],
    build(b) { for (const x of b.env.protections) if (!isSnapshot(x) && !(isComputeHa(x) && x.kind === 'restart-ha') && b.c.important.some((p) => b.c.protections(p).includes(x))) b.change('protections', x.id, { lastTested: b.today }, { lastTested: 'Counts on the test having been done, and having worked.' }) },
  }]
}

export const safety = (c: Ctx, found: Raised[]): Proposal[] => {
  const has = (rule: string) => found.some((f) => f.ruleId === rule)
  return [
    ...(has('clean-room') ? cleanArea(c) : []), ...(['untested-recovery', 'stale-test', 'test-unknown', 'first-test'].some(has) ? recoveryTest(c) : []), ...(has('detection-unknown') ? detection(c) : []),
    ...(has('mfa-unknown') ? secondFactor(c) : []), ...(has('not-encrypted') ? encryptData(c) : []),
  ]
}
