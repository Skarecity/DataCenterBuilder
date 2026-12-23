import { Component, createElement, type ReactNode } from 'react'
import { Advised } from './Advised'
import { Brief } from './screens/Brief'
import { Break } from './screens/Break'
import { Build } from './screens/Build'
import { Explore } from './screens/Explore'
import { Follow } from './screens/Follow'
import { Improve } from './screens/Improve'
import { Library } from './screens/Library'
import { useStore, type Screen } from './store'

const SCREENS: [Screen, string, () => ReactNode][] = [['build', 'Build', Build], ['explore', 'Explore', Explore], ['follow', 'Follow the data', Follow], ['break', 'Break it', Break], ['improve', 'Improve', Improve], ['brief', 'Brief', Brief], ['library', 'Library', Library]]

class Guard extends Component<{ children: ReactNode; onReset: () => void }, { error: Error | null }> {
  override state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  override render() {
    const { error } = this.state
    return error ? <div className="empty"><h2>This screen could not be drawn</h2><p>Your environment is safe. The problem was: {error.message}</p><button className="btn main" onClick={() => { this.setState({ error: null }); this.props.onReset() }}>Back to Build</button></div> : this.props.children
  }
}

/** Drawn by claude.ai when the app is opened there. Anywhere else they are empty and take no room. */
const HOST_TOOLS = ['claude-people', 'claude-comment', 'claude-share']

export function App() {
  const { screen, go, env, units, applied, presenting, set } = useStore()
  const usable = (s: Screen) => s === 'build' || s === 'library' || !!env?.devices.length
  const Current = SCREENS.find(([s]) => s === (usable(screen) ? screen : 'build'))![2]
  return <div className="app">
    <header className="topbar">
      <div className="client" title={env?.name}>{env?.name ?? 'Data Center Builder'}</div>
      <nav aria-label="Screens">{SCREENS.map(([s, name]) => <button key={s} aria-current={s === screen ? 'page' : undefined} disabled={!usable(s)} onClick={() => go(s)}>{name}</button>)}</nav>
      <div className="end"><button className="btn compact" onClick={() => set({ units: units === 'us' ? 'metric' : 'us' })} title="Switch units">{units === 'us' ? 'US units' : 'Metric'}</button><button className={presenting ? 'btn compact on' : 'btn compact'} aria-pressed={presenting} onClick={() => set({ presenting: !presenting })}>{presenting ? 'Presenting' : 'Present'}</button>{HOST_TOOLS.map((t) => createElement(t, { key: t }))}</div>
    </header>
    <main><Guard key={screen} onReset={() => go('build')}>{env && usable(screen) && (screen === 'improve' || screen === 'brief' || (applied.length > 0 && screen !== 'build' && screen !== 'library')) ? <Advised env={env}><Current /></Advised> : <Current />}</Guard></main>
  </div>
}
