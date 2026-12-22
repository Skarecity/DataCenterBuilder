import { create } from 'zustand'
import type { Environment } from '@/model/environment'
import type { Fault } from '@/engine/drills'
import type { FlowKind } from '@/engine/flows'
import type { ImportResult } from '@/import'
import type { LensId } from '@/scene/palette'

export type Screen = 'build' | 'explore' | 'follow' | 'break' | 'improve' | 'library' | 'brief'
export type Selection = { kind: 'site' | 'rack' | 'device' | 'partition' | 'workload' | 'link'; id: string }

export interface State {
  screen: Screen
  text: string
  result: ImportResult | null
  env: Environment | null
  past: Environment[]
  selection: Selection | null
  opened: string | null
  part: { id: string; component: string; label: string } | null
  side: 'front' | 'rear'
  lens: LensId
  journey: { workloadId: string | null; kind: FlowKind | null; hop: number; playing: boolean; follow: boolean; human: boolean }
  faults: Fault[]
  applied: string[]
  proposed: boolean // looking at the proposed environment rather than today's
  library: string | null
  finding: string | null
  units: 'us' | 'metric'
  presenting: boolean

  go: (screen: Screen) => void
  setText: (text: string) => void
  load: (env: Environment, result?: ImportResult | null) => void
  edit: (next: Environment) => void
  undo: () => void
  select: (s: Selection | null) => void
  open: (deviceId: string | null) => void
  set: (patch: Partial<State>) => void
  setJourney: (patch: Partial<State['journey']>) => void
  toggleOption: (id: string) => void
  lookUp: (id: string) => void
}

const KEY = 'dcb-session'
const fresh = {
  selection: null, opened: null, part: null, faults: [], applied: [], proposed: false,
  journey: { workloadId: null, kind: null, hop: 0, playing: false, follow: false, human: false },
} satisfies Partial<State>

export const useStore = create<State>((set) => ({
  screen: 'build', text: '', result: null, env: null, past: [], side: 'front', lens: 'all', library: null, finding: null, units: 'us', presenting: false, ...fresh,
  go: (screen) => set((s) => ({ screen, opened: screen === 'explore' ? s.opened : null, part: null })),
  setText: (text) => set({ text }),
  load: (env, result = null) => set({ env, result, past: [], ...fresh }),
  edit: (next) => set((s) => ({ env: next, past: s.env ? [...s.past.slice(-40), s.env] : s.past, faults: [], opened: null, part: null })),
  undo: () => set((s) => { const env = s.past.at(-1); return env ? { env, past: s.past.slice(0, -1), faults: [], opened: null, part: null } : {} }),
  select: (selection) => set((s) => ({ selection, part: null, opened: selection?.kind === 'device' && selection.id === s.opened ? s.opened : null })),
  open: (opened) => set({ opened, part: null, ...(opened ? { selection: { kind: 'device' as const, id: opened } } : {}) }),
  set: (patch) => set(patch),
  setJourney: (patch) => set((s) => ({ journey: { ...s.journey, ...patch } })),
  toggleOption: (id) => set((s) => { const applied = s.applied.includes(id) ? s.applied.filter((x) => x !== id) : [...s.applied, id]; return { applied, proposed: applied.length > 0, opened: null } }),
  lookUp: (library) => set({ library, screen: 'library' }),
}))

/** Survives a refresh, not closing the tab: client data should not linger on a shared laptop. */
export function restoreSession() {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw) { const { env, text, applied, units } = JSON.parse(raw) as Partial<State>; if (env) useStore.setState({ env, text: text ?? '', applied: applied ?? [], units: units ?? 'us', screen: 'explore' }) }
  } catch { /* storage may be unavailable; the app works without it */ }
  useStore.subscribe((s, before) => {
    if (s.env === before.env && s.applied === before.applied && s.units === before.units) return
    try { sessionStorage.setItem(KEY, JSON.stringify({ env: s.env, text: s.text, applied: s.applied, units: s.units })) } catch { /* same */ }
  })
}
