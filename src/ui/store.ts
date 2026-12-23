import { create } from 'zustand'
import { Environment } from '@/model/environment'
import type { Fault } from '@/engine/drills'
import type { FlowKind } from '@/engine/flows'
import type { ImportResult } from '@/import'
import type { LensId } from '@/scene/palette'

export type Screen = 'build' | 'explore' | 'follow' | 'break' | 'improve' | 'library' | 'brief'
export type Selection = { kind: 'site' | 'rack' | 'device' | 'partition' | 'workload' | 'link'; id: string }

/** Enough to put back what was open before a change. */
type Step = Pick<State, 'env' | 'text' | 'result' | 'edited'> & { applied?: string[]; kept?: string[] }

export interface State {
  screen: Screen
  text: string
  result: ImportResult | null
  env: Environment | null
  edited: boolean // changed by hand since the notes were read
  past: Step[]
  selection: Selection | null
  opened: string | null
  part: { id: string; component: string; label: string } | null
  side: 'front' | 'rear'
  lens: LensId
  journey: { workloadId: string | null; kind: FlowKind | null; hop: number; playing: boolean; follow: boolean; human: boolean }
  faults: Fault[]
  applied: string[]
  kept: string[] // findings the client decided to live with
  proposed: boolean // looking at the proposed environment rather than today's
  library: string | null
  finding: string | null
  units: 'us' | 'metric'
  presenting: boolean

  go: (screen: Screen) => void
  setText: (text: string) => void
  /** `typed` is the same notes with more in them, so the reading before it is not worth keeping. */
  load: (env: Environment, from: { result?: ImportResult | null; text?: string; typed?: boolean }) => void
  edit: (next: Environment) => void
  undo: () => void
  clear: () => void
  select: (s: Selection | null) => void
  open: (deviceId: string | null) => void
  set: (patch: Partial<State>) => void
  setJourney: (patch: Partial<State['journey']>) => void
  toggleOption: (id: string) => void
  toggleKept: (findingId: string) => void
  lookUp: (id: string) => void
}

const KEY = 'dcb-session'
const fresh = {
  selection: null, opened: null, part: null, faults: [], applied: [], kept: [], proposed: false, finding: null,
  journey: { workloadId: null, kind: null, hop: 0, playing: false, follow: false, human: false },
} satisfies Partial<State>

const step = (s: State, whole: boolean): Step[] => (s.env ? [...s.past.slice(-40), { env: s.env, text: s.text, result: s.result, edited: s.edited, ...(whole && { applied: s.applied, kept: s.kept }) }] : s.past)

export const useStore = create<State>((set) => ({
  screen: 'build', text: '', result: null, env: null, edited: false, past: [], side: 'front', lens: 'all', library: null, units: 'us', presenting: false, ...fresh,
  go: (screen) => set((s) => ({ screen, opened: screen === 'explore' ? s.opened : null, part: null })),
  setText: (text) => set({ text }),
  load: (env, { result = null, text, typed }) => set((s) => ({ env, result, edited: false, past: typed && !s.edited ? s.past : step(s, true), ...(text !== undefined && { text }), ...fresh })),
  edit: (next) => set((s) => ({ env: next, edited: true, past: step(s, false), faults: [], opened: null, part: null })),
  undo: () => set((s) => { const last = s.past.at(-1); return last ? { ...last, past: s.past.slice(0, -1), faults: [], opened: null, part: null } : {} }),
  clear: () => set((s) => ({ env: null, text: '', result: null, edited: false, past: step(s, true), ...fresh })),
  select: (selection) => set((s) => ({ selection, part: null, opened: selection?.kind === 'device' && selection.id === s.opened ? s.opened : null })),
  open: (opened) => set({ opened, part: null, ...(opened ? { selection: { kind: 'device' as const, id: opened } } : {}) }),
  set: (patch) => set(patch),
  setJourney: (patch) => set((s) => ({ journey: { ...s.journey, ...patch } })),
  toggleOption: (id) => set((s) => { const applied = s.applied.includes(id) ? s.applied.filter((x) => x !== id) : [...s.applied, id]; return { applied, proposed: applied.length > 0, opened: null } }),
  toggleKept: (id) => set((s) => ({ kept: s.kept.includes(id) ? s.kept.filter((x) => x !== id) : [...s.kept, id] })),
  lookUp: (library) => set({ library, screen: 'library' }),
}))

/** Survives a refresh, not closing the tab: client data should not linger on a shared laptop. */
export function restoreSession() {
  try {
    const { env, text, applied, kept, units, edited, result } = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Partial<State>
    const read = Environment.safeParse(env) // one saved by an older version may no longer fit
    if (read.success) useStore.setState({ env: read.data, text: text ?? '', applied: applied ?? [], kept: kept ?? [], units: units ?? 'us', edited: edited ?? false, result: result ? { ...result, env: read.data } : null, screen: 'explore' })
  } catch { /* storage may be unavailable; the app works without it */ }
  useStore.subscribe((s, before) => {
    if (s.env === before.env && s.applied === before.applied && s.kept === before.kept && s.units === before.units) return
    try { sessionStorage.setItem(KEY, JSON.stringify({ env: s.env, text: s.text, applied: s.applied, kept: s.kept, units: s.units, edited: s.edited, result: s.result && { ...s.result, env: null } })) } catch { /* same */ }
  })
}
