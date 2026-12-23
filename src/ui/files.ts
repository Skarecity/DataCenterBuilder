import type { Environment } from '@/model/environment'
import { sceneOf } from './derive'

/** On claude.ai the page runs in a frame that cannot print or start a download itself, and offers a way to ask instead. */
interface Host { use(name: 'downloads'): Promise<{ save(file: { filename: string; data: Blob }): Promise<unknown> } | null> }
const host = () => (window as { claude?: Partial<Host> }).claude
export const canPrint = () => !host()?.use

async function hand(name: string, file: Blob): Promise<boolean> {
  const h = host()
  if (h?.use) { try { const d = await h.use('downloads'); if (!d) return false; await d.save({ filename: name, data: file }); return true } catch { return false } }
  const url = URL.createObjectURL(file), a = document.createElement('a')
  a.href = url; a.download = name
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return true
}

/** `copy` is offered beside the file, for places that block downloads. */
export function saveText(name: string, text: string, type = 'application/json', copy = true) {
  const dialog = document.createElement('dialog'), row = document.createElement('div')
  dialog.className = 'save'; row.className = 'tags'
  const h = document.createElement('h2'), p = document.createElement('p')
  h.textContent = `Saving ${name}`; p.textContent = 'Your browser may ask you to confirm.'
  if (copy) {
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Copy the text'
    b.onclick = () => { navigator.clipboard.writeText(text).then(() => { b.textContent = 'Copied' }, () => { b.textContent = 'Copying is blocked too' }) }
    row.append(b)
  }
  const done = document.createElement('button'); done.className = 'btn main'; done.textContent = 'Done'; done.onclick = () => dialog.close()
  row.append(done); dialog.append(h, p, row); dialog.onclose = () => dialog.remove()
  document.body.append(dialog); dialog.showModal()
  void hand(name, new Blob([text], { type })).then((ok) => {
    h.textContent = ok ? `Saved as ${name}` : 'The file was not saved'
    p.textContent = ok ? (copy ? 'If no file arrived, copy the text instead.' : 'It opens in any browser, and prints from there.') : copy ? 'Copy the text instead.' : 'This page is not allowed to save files here. Use “Copy as text” instead.'
  })
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client'
/** `what` keeps today's file and the proposed one apart in the same folder. */
export const saveEnvironment = (env: Environment, what = '') => saveText(`${slug(env.name)}${what && `-${what}`}.json`, JSON.stringify(env, null, 1))
export const saveScene = (env: Environment, what = '') => saveText(`${slug(env.name)}${what && `-${what}`}-scene.json`, JSON.stringify(sceneOf(env)))

const inline = async (url: string) => {
  const blob = await (await fetch(url)).blob()
  return new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(blob) })
}

/** The brief as one file that needs nothing else: styles and machine pictures are inside it. */
export async function savePage(title: string, paper: HTMLElement) {
  const doc = document.implementation.createHTMLDocument(title), meta = doc.createElement('meta'), style = doc.createElement('style')
  meta.setAttribute('charset', 'utf-8'); doc.head.prepend(meta); doc.documentElement.lang = 'en'
  const rules = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules] } catch { return [] } }).filter((r) => !(r instanceof CSSFontFaceRule)).map((r) => r.cssText)
  const copy = doc.importNode(paper, true)
  // Each picture once, as a class, however many machines share it.
  const faces = new Map<string, HTMLElement[]>()
  for (const el of copy.querySelectorAll<HTMLElement>('[style*="background-image"]')) { const url = el.style.backgroundImage.slice(5, -2); faces.set(url, [...(faces.get(url) ?? []), el]) }
  await Promise.all([...faces].map(async ([url, els], i) => {
    const data = await inline(url).catch(() => '')
    if (data) rules.push(`.face-${i} { background-image: url("${data}") !important; }`)
    for (const el of els) { el.style.backgroundImage = ''; el.classList.add(`face-${i}`) }
  }))
  style.textContent = `${rules.join('\n')}\nhtml, body { height: auto; overflow: auto; } body { padding: 20px 12px; }`
  doc.head.append(style); doc.body.append(copy)
  saveText(`${slug(title)}-brief.html`, `<!doctype html>\n${doc.documentElement.outerHTML}`, 'text/html', false)
}
