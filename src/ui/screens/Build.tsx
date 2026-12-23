import { useEffect, useMemo, useRef, useState } from 'react'
import { catalog } from '@/catalog/browser'
import { aiPrompt, importJson, importText, type ImportResult } from '@/import'
import { emptyEnvironment } from '@/model/edit'
import { SAMPLES } from '@/samples'
import { Editor } from '../Editor'
import { RackElevation } from '../RackElevation'
import { GONE, useClaude, whyNot } from '../claude'
import { useStore } from '../store'
import { saveEnvironment } from '../files'

const s = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

function Review({ r }: { r: ImportResult }) {
  const [tab, setTab] = useState<'read' | 'assumed' | 'unread'>(r.unread.length > r.understood.length ? 'unread' : 'read')
  const cap = 150
  return <div className="review">
    <div className="seg" role="group" aria-label="What to review"><button aria-pressed={tab === 'read'} onClick={() => setTab('read')}>Understood {r.understood.length}</button><button aria-pressed={tab === 'assumed'} onClick={() => setTab('assumed')}>Assumed {r.assumed.length}</button><button aria-pressed={tab === 'unread'} onClick={() => setTab('unread')}>Not used {r.unread.length}</button></div>
    {tab === 'read' && r.understood.length > cap && <p className="soft small">The first {cap} lines are shown.</p>}
    {tab === 'read' && <ul className="readlines">{r.understood.slice(0, cap).map((u, i) => <li key={i}><q>{u.text.trim().slice(0, 160)}</q><span>{u.as}</span></li>)}</ul>}
    {tab === 'assumed' && (r.assumed.length ? <ul className="points">{r.assumed.slice(0, cap).map((a, i) => <li key={i}>{a.text}</li>)}</ul> : <p className="soft">Nothing had to be filled in.</p>)}
    {tab === 'unread' && (r.unread.length ? <><p className="soft small">These lines did not match equipment, software or a connection. If one matters, reword it or add it by hand under Edit.{r.unread.length > cap && ` The first ${cap} are shown.`}</p><ul className="readlines">{r.unread.slice(0, cap).map((u) => <li key={u.line}><q>{u.text.trim().slice(0, 200)}</q><span className="num">line {u.line}</span></li>)}</ul></> : <p className="soft">Every line was used.</p>)}
    {r.questions.length > 0 && <section style={{ display: 'grid', gap: 8 }}><h3>Ask the client</h3><ul className="points">{r.questions.map((q) => <li key={q}>{q}</li>)}</ul></section>}
  </div>
}

function OtherWays({ text, onJson }: { text: string; onJson: (t: string) => void }) {
  const [copied, setCopied] = useState(false), box = useRef<HTMLTextAreaElement>(null)
  const prompt = useMemo(() => aiPrompt(text), [text])
  const copy = async () => { try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch { box.current?.select() } }
  return <details><summary>The notes are too messy to read automatically</summary><div className="stack" style={{ gap: 10 }}><p className="small">Copy these instructions into the AI assistant your company approves for client data. Paste its answer into the box above. Nothing is sent from here.</p><textarea ref={box} className="paste short" readOnly value={prompt} aria-label="Instructions to copy" /><div className="tags"><button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy the instructions'}</button><button className="btn plain" onClick={() => onJson(text)} disabled={!text.trim().startsWith('{') && !text.includes('```')}>Read the pasted answer</button></div></div></details>
}

/** Offered only where the page can ask Claude. The notes leave the browser when the button is pressed, never before. */
function AskClaude({ text, onAnswer }: { text: string; onAnswer: (answer: string) => boolean }) {
  const ask = useClaude(), [at, setAt] = useState<number | null>(null), [error, setError] = useState<string>(), [gone, setGone] = useState(false), call = useRef<AbortController>(undefined)
  useEffect(() => () => call.current?.abort(), [])
  if (!ask || (gone && !error) || !text.trim() || /^\s*(\{|```)/.test(text)) return null
  const start = async () => {
    const mine = (call.current = new AbortController())
    setError(undefined); setAt(0)
    try {
      const { text: answer, truncated } = await ask(aiPrompt(text), { signal: mine.signal, modelTier: 'complex', cache: true, onText: (now) => setAt(now.text.length) })
      if (truncated) setError('The answer was cut short, because there is a lot in these notes. Ask about one site at a time.')
      else if (!onAnswer(answer)) setError('Claude’s answer could not be turned into a data center. Ask again, or say more in the notes about the machines.')
    } catch (e) {
      if (GONE.has((e as { code?: string })?.code ?? '')) setGone(true)
      setError(whyNot(e))
    } finally { if (call.current === mine) setAt(null) }
  }
  return <div className="ask">
    {at !== null ? <><p role="status"><b>{at ? 'Claude is writing down what it found.' : 'Claude is reading the notes.'}</b> <span className="soft">{at ? `${Math.round(at / 1000).toLocaleString('en-US')} thousand characters so far.` : 'A page of notes takes a minute or two.'}</span></p><button className="btn" onClick={() => call.current?.abort()}>Stop</button></>
      : <>{!gone && <><button className="btn" onClick={start}>Let Claude read it</button><p className="small soft">Better for notes written in sentences. This sends the text above to Claude on your own account, so use it only for what you may share. Without it, nothing leaves this browser.</p></>}{error && <p role="alert" className="small">{error}</p>}</>}
  </div>
}

const whole = (json: string) => { try { JSON.parse(json); return true } catch { return false } }

/** Kept on Enter or on leaving the field, so one rename is one step to undo. */
function ClientName({ name, onChange }: { name: string; onChange: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const keep = () => { if (draft?.trim() && draft !== name) onChange(draft.trim()); setDraft(null) }
  return <input className="clientname" aria-label="Client name" value={draft ?? name} onChange={(e) => setDraft(e.target.value)} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setDraft(null) }} />
}

export function Build() {
  const { text, setText, env, load, edit, undo, clear, past, edited, result, go } = useStore()
  const [mode, setMode] = useState<'paste' | 'edit'>(env && !text ? 'edit' : 'paste')
  const claude = useClaude()
  const [error, setError] = useState<string | null>(null), [waiting, setWaiting] = useState(false)
  const file = useRef<HTMLInputElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), pending = useRef<string | null>(null)
  const stop = () => { clearTimeout(timer.current); pending.current = null; setWaiting(false); setError(null) }
  const read = (t: string, from: { text?: string; typed?: boolean; file?: string; answer?: boolean } = {}) => {
    stop()
    if (!t.trim()) return false
    try { const r = from.answer || /^\s*(\{|```)/.test(t) ? importJson(t, catalog) : importText(t, catalog); load(r.env, { result: r, ...from }); return true } catch (e) { setError(from.file ? `${from.file} could not be opened. ${whole(t) ? (e as Error).message : 'It is damaged or incomplete.'}` : (e as Error).message); return false }
  }
  const flush = () => { if (pending.current !== null) read(pending.current, { typed: true }) }
  // Reading again would replace what was changed by hand, so that waits for a yes.
  const type = (t: string) => { stop(); setText(t); if (edited) { setWaiting(!!t.trim()); return } pending.current = t; timer.current = setTimeout(flush, 450) }
  // Leaving straight after a paste still reads it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => { clearTimeout(timer.current); flush() }, [])
  const take = async (f?: File) => { if (!f) return; const t = await f.text(), saved = /^\s*\{/.test(t); if (read(t, { text: saved ? '' : t, file: f.name })) setMode(saved ? 'edit' : 'paste') }
  return <div className="build">
    <section className="intake">
      <div className="seg" style={{ justifySelf: 'start' }}><button aria-pressed={mode === 'paste'} onClick={() => setMode('paste')}>Paste</button><button aria-pressed={mode === 'edit'} onClick={() => { flush(); if (!useStore.getState().env) load(emptyEnvironment(), {}); setMode('edit') }}>Edit by hand</button></div>
      {error && <p role="alert" className="notice critical">{error}</p>}
      {mode === 'paste' ? <>
        <div><h1>Paste what the client has</h1><p className="lead soft" style={{ marginTop: 8 }}>Meeting notes, an asset list, HMC or storage command output, an RVTools export, or all of them together. It stays in this browser{claude ? ' unless you ask Claude to read it' : ''}.</p></div>
        <label className="visually-hidden" htmlFor="paste">Client inventory</label>
        <textarea id="paste" className="paste" spellCheck={false} value={text} onChange={(e) => type(e.target.value)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (e.dataTransfer.files[0]) { e.preventDefault(); void take(e.dataTransfer.files[0]) } }}
          placeholder={'Production is an S924 with 8 cores running IBM i 7.3, JDE 9.2.\nStorage is a V5030 on two SAN24B switches. Nightly saves go to a TS4300.\nThe DR site in Dayton has an old S814. Nothing replicates to it.'} />
        {waiting && edited && <div role="status" className="notice medium"><p>This client has changed since the notes were read, by your hand or by Claude. Reading them again here replaces that. Undo brings it back.</p><button className="btn" onClick={() => read(text)}>Read the notes again</button></div>}
        <AskClaude text={text} onAnswer={(answer) => { const ok = read(answer, { answer: true }); if (ok) useStore.setState({ edited: true }); else setError(null); return ok }} />
        <div className="tags"><button className="btn" onClick={() => file.current?.click()}>Open a file</button><input ref={file} type="file" hidden accept=".txt,.csv,.json,.log,.tsv,.md" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = '' }} />{(text || env) && <button className="btn plain" onClick={() => { stop(); clear() }}>Clear</button>}{past.length > 0 && <button className="btn plain" onClick={() => { stop(); undo() }}>Undo</button>}</div>
        <section style={{ display: 'grid', gap: 8 }}><h3>Or start from an invented client</h3><div className="samples">{SAMPLES.map((x) => <button key={x.id} className="rowbtn" aria-current={x.text === text} onClick={() => read(x.text, { text: x.text })}><b>{x.title}</b><span className="soft small">{x.blurb}</span></button>)}</div></section>
        <OtherWays text={text} onJson={(t) => read(t)} />
      </> : env && <Editor env={env} />}
    </section>
    <section className="outcome" aria-live="polite">
      {!env ? <div className="empty"><h2>The racks fill in here as you type</h2><p>Each machine that is recognized appears in its rack. You will see what was understood, what had to be assumed, and which lines were left out.</p></div> : <>
        <header><div><ClientName name={env.name} onChange={(name) => edit({ ...env, name })} /><p className="soft num">{[s(env.sites.length, 'site'), s(env.devices.length, 'machine'), s(env.partitions.length, 'partition or VM', 'partitions and VMs'), s(env.workloads.length, 'application'), s(env.links.length, 'connection'), s(env.protections.length, 'kind of protection', 'kinds of protection')].join(', ')}</p></div>
          <div className="tags"><button className="btn" onClick={() => saveEnvironment(env)}>Save a copy</button><button className="btn main" disabled={!env.devices.length} onClick={() => go('explore')}>Walk through it</button></div></header>
        <RackElevation env={env} onPick={(id) => { useStore.getState().select({ kind: 'device', id }); go('explore') }} />
        {result && (mode === 'paste' || !edited) && <Review key={text.length} r={result} />}
      </>}
    </section>
  </div>
}
