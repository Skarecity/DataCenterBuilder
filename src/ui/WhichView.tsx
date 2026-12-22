import { useProposal } from './derive'
import { useStore } from './store'

/** Says which environment is on screen, and changes it. Shown wherever the proposal could be mistaken for today. */
export function WhichView() {
  const { proposed, set } = useStore(), n = useProposal().used.length
  if (!n) return null
  return <div className="seg" role="group" aria-label="Which environment to look at"><button aria-pressed={!proposed} onClick={() => set({ proposed: false })}>Today</button><button aria-pressed={proposed} onClick={() => set({ proposed: true })}>With {n} {n === 1 ? 'change' : 'changes'}</button></div>
}
