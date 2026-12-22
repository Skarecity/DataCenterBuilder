import { describe, expect, it } from 'vitest'
import { labelStance, stanceOf, type Stance } from '@/import/notes/stance'

/** The thing being judged is in [brackets]. */
const judge = (marked: string, base?: Stance) => {
  const s = marked.indexOf('['), e = marked.indexOf(']') - 1
  return stanceOf(marked.replace(/[[\]]/g, ''), s, e, base)
}

describe('stance: present, ruled out, planned, gone or in doubt', () => {
  it.each<[string, Stance]>([
    ['Production is an [S924] with 8 cores', 'is'],
    ['They have had the [V5030] since 2017', 'is'],
    ['The [S814] has no warranty', 'is'],
    ['Nothing replicates to the [S814]', 'is'],
    ['The [S814] will be retired next year', 'is'],
    ['The [S924] support ends next year', 'is'],
    ['We need to replace the [V5030] next year', 'is'],
    ['We want to get off the [V5030]', 'is'],
    ['We will replace the [V5030] with a FS5300', 'is'],
    ['Upgrading the [S924] from 7.3 is planned', 'is'],
    ['There is no DR for [JDE]', 'is'],
    ['no monitoring on [AIX]', 'is'],
    ['The [S924] replaced an S824 in 2020', 'is'],
    ['The V7000 was replaced last year by a [FlashSystem 5200]', 'is'],
    ['We replaced the V7000 with a [FlashSystem 5200] last year', 'is'],
    ['MIMIX is used to replicate to the [S814]', 'is'],
    ['We could be down for 4 hours if [JDE] stops', 'is'],
    ['We migrated from HP-UX to [AIX] in 2015', 'is'],
    ['No DR today, but they do have a [TS4300]', 'is'],
    ['no tape, two [Data Domain] boxes', 'is'],
    ['We have not tested [MIMIX] since 2023', 'is'],

    ['There is no [DR]', 'no'],
    ['no HA, [DR] or replication', 'no'],
    ['We do not have a [second VIOS]', 'no'],
    ["They don't [replicate]", 'no'],
    ["We haven't turned on [Safeguarded Copy]", 'no'],
    ['[Safeguarded Copy] is not enabled', 'no'],
    ['[HyperSwap] was never set up', 'no'],
    ['Running without a [generator]', 'no'],
    ['[Replication]: none', 'no'],
    ['Nothing is [immutable]', 'no'],
    ['They are not on [AIX 7.3] yet', 'no'],
    ['HANA has NO [DR]', 'no'],

    ['thinking about [FlashSystem 7300]', 'plan'],
    ['looking at [PowerVS] for DR', 'plan'],
    ['Dana is thinking about a FlashSystem 5300, a second switch and [PowerVS]', 'plan'],
    ['We will replace the V5030 with a [FS5300]', 'plan'],
    ['They want to add a [second HMC]', 'plan'],
    ['An [S1122] is on order', 'plan'],
    ['[FlashSystem 5300] next year', 'plan'],
    ['We might move to [PowerVS]', 'plan'],
    ['plan to upgrade the S924 to an [S1122]', 'plan'],
    ['They need an [immutable copy]', 'plan'],

    ['They used to have a [V7000]', 'was'],
    ['The [V7000] was replaced last year by a FlashSystem 5200', 'was'],
    ['We replaced the [V7000] with a FlashSystem 5200 last year', 'was'],
    ['The S924 replaced an [S824] in 2020', 'was'],
    ['We no longer use [MIMIX]', 'was'],
    ['The [XIV] has been decommissioned', 'was'],
    ['We used to replicate with [MIMIX] but turned it off in 2022', 'was'],
    ['They had a [Data Domain]', 'was'],
    ['ran on a [V7000] until last year', 'was'],

    ['Not sure whether they have a [UPS]', 'maybe'],
    ['Do they have a [generator]?', 'maybe'],
    ['maybe a [second HMC]', 'maybe'],
  ])('%s is "%s"', (text, want) => expect(judge(text)).toBe(want))

  it('takes its starting point from the heading or label above', () => {
    expect(labelStance('Wish list')).toBe('plan')
    expect(labelStance('Gaps')).toBe('no')
    expect(labelStance('Open questions')).toBe('maybe')
    expect(labelStance('DR plan')).toBeNull()
    expect(labelStance('Production - Columbus')).toBeNull()
    expect(judge('[Ansible] for patching', 'plan')).toBe('plan')
    expect(judge('get off the old [V7000]', 'plan')).toBe('is')
  })
})
