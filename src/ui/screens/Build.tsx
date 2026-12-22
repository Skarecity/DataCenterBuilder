import { useEffect, useMemo, useRef, useState } from 'react'
import { catalog } from '@/catalog/browser'
import { aiPrompt, importJson, importText, type ImportResult } from '@/import'
import { emptyEnvironment } from '@/model/edit'
import { SAMPLES } from '@/samples'
import { Editor } from '../Editor'
import { RackElevation } from '../RackElevation'
import { useStore } from '../store'
import { saveEnvironment } from '../files'

const s = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

function Review({ r }: { r: ImportResult }) {
  const [tab, setTab] = useState<'read' | 'assumed' | 'unread'>(r.unread.length > r.understood.length ? 'unread' : 'read')
  const cap = 150
  return <div className="review">
    <div className="seg" role="group" aria-label="What to review"><button aria-pressed={tab === 'read'} onClick={() => setTab('read')}>Understood {r.understood.length}</button><button aria-pressed={tab === 'assumed'} onClick={() => setTab('assumed')}>Assumed {r.assumed.length}</button><button aria-pressed={tab === 'unread'} onClick={() => setTab('unread')}>Not used {r.unread.length}</button></div>
    {tab === 'read' && <ul className="readlines">{r.understood.slice(0, cap).map((u, i) => <li key={i}><q>{u.text.trim().slice(0, 160)}</q><span>{u.as}</span></li>)}</ul>}
    {tab === 'assumed' && (r.assumed.length ? <ul className="points">{r.assumed.slice(0, cap).map((a, i) => <li key={i}>{a.text}</li>)}</ul> : <p className="soft">Nothing had to be filled in.</p>)}
    {tab === 'unread' && (r.unread.length ? <><p className="soft small">These lines did not match equipment, software or a connection. If one matters, reword it or add it by hand under Edit.</p><ul className="readlines">{r.unread.slice(0, cap).map((u) => <li key={u.line}><q>{u.text.trim().slice(0, 200)}</q><span className="num">line {u.line}</span></li>)}</ul></> : <p className="soft">Every line was used.</p>)}
    {r.questions.length > 0 && <section style={{ display: 'grid', gap: 8 }}><h3>Ask the client</h3><ul className="points">{r.questions.map((q) => <li key={q}>{q}</li>)}</ul></section>}
  </div>
}

function OtherWays({ text, onJson }: { text: string; onJson: (t: string) => void }) {
  const [copied, setCopied] = useState(false), box = useRef<HTMLTextAreaElement>(null)
  const prompt = useMemo(() => aiPrompt(text), [text])
  const copy = async () => { try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { box.current?.select() } }
  return <details><summary>The notes are too messy to read automatically</summary><div className="stack" style={{ gap: 10 }}><p className="small">Copy these instructions into the AI assistant your company approves for client data. Paste its answer into the box above. Nothing is sent from here.</p><textarea ref={box} className="paste short" readOnly value={prompt} aria-label="Instructions to copy" /><div className="tags"><button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy the instructions'}</button><button className="btn plain" onClick={() => onJson(text)} disabled={!text.trim().startsWith('{') && !text.includes('```')}>Read the pasted answer</button></div></div></details>
}

export function Build() {
  const { text, setText, env, load, edit, result, set, go } = useStore()
  const [mode, setMode] = useState<'paste' | 'edit'>(env && !text ? 'edit' : 'paste')
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const read = (t: string) => {
    setError(null)
    if (!t.trim()) return
    try { const r = /^\s*(\{|```)/.test(t) ? importJson(t) : importText(t, catalog); load(r.env, r) } catch (e) { setError((e as Error).message) }
  }
  const type = (t: string) => { setText(t); clearTimeout(timer.current); timer.current = setTimeout(() => read(t), 450) }
  useEffect(() => () => clearTimeout(timer.current), [])
  const take = async (f?: File) => { if (!f) return; const t = await f.text(); setText(t); setMode(/^\s*\{/.test(t) ? 'edit' : 'paste'); read(t) }
  return <div className="build">
    <section className="intake">
      <div className="seg" style={{ justifySelf: 'start' }}><button aria-pressed={mode === 'paste'} onClick={() => setMode('paste')}>Paste</button><button aria-pressed={mode === 'edit'} onClick={() => { if (!env) load(emptyEnvironment()); setMode('edit') }}>Edit by hand</button></div>
      {mode === 'paste' ? <>
        <div><h1>Paste what the client has</h1><p className="lead soft" style={{ marginTop: 8 }}>Meeting notes, an asset list, HMC or storage command output, an RVTools export, or all of them together. It stays in this browser.</p></div>
        <label className="visually-hidden" htmlFor="paste">Client inventory</label>
        <textarea id="paste" className="paste" spellCheck={false} value={text} onChange={(e) => type(e.target.value)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (e.dataTransfer.files[0]) { e.preventDefault(); void take(e.dataTransfer.files[0]) } }}
          placeholder={'Production is an S924 with 8 cores running IBM i 7.3, JDE 9.2.\nStorage is a V5030 on two SAN24B switches. Nightly saves go to a TS4300.\nThe DR site in Dayton has an old S814. Nothing replicates to it.'} />
        {error && <p role="alert" className="tag critical" style={{ whiteSpace: 'normal' }}>{error}</p>}
        <div className="tags"><button className="btn" onClick={() => file.current?.click()}>Open a file</button><input ref={file} type="file" hidden accept=".txt,.csv,.json,.log,.tsv,.md" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = '' }} />{text && <button className="btn plain" onClick={() => { setText(''); set({ env: null, result: null }) }}>Clear</button>}</div>
        <section style={{ display: 'grid', gap: 8 }}><h3>Or start from an invented client</h3><div className="samples">{SAMPLES.map((x) => <button key={x.id} className="rowbtn" aria-current={x.text === text} onClick={() => { setText(x.text); read(x.text) }}><b>{x.title}</b><span className="soft small">{x.blurb}</span></button>)}</div></section>
        <OtherWays text={text} onJson={read} />
      </> : env && <Editor env={env} />}
    </section>
    <section className="outcome" aria-live="polite">
      {!env ? <div className="empty"><h2>The racks fill in here as you type</h2><p>Each machine that is recognised appears in its rack. You will see what was understood, what had to be assumed, and which lines were left out.</p></div> : <>
        <header><div><input className="clientname" aria-label="Client name" value={env.name} onChange={(e) => edit({ ...env, name: e.target.value })} /><p className="soft num">{[s(env.sites.length, 'site'), s(env.devices.length, 'machine'), s(env.partitions.length, 'partition or VM', 'partitions and VMs'), s(env.workloads.length, 'application'), s(env.links.length, 'connection'), s(env.protections.length, 'kind of protection', 'kinds of protection')].join(', ')}</p></div>
          <div className="tags"><button className="btn" onClick={() => saveEnvironment(env)}>Save a copy</button><button className="btn main" disabled={!env.devices.length} onClick={() => go('explore')}>Walk through it</button></div></header>
        <RackElevation env={env} onPick={(id) => { useStore.getState().select({ kind: 'device', id }); go('explore') }} />
        {result && mode === 'paste' && <Review key={text.length} r={result} />}
      </>}
    </section>
  </div>
}
