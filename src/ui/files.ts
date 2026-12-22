import type { Environment } from '@/model/environment'
import { sceneOf } from './derive'

/** Some hosts block downloads from a page, so the text can always be copied instead. */
export function saveText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  const dialog = document.createElement('dialog')
  dialog.className = 'save'
  const h = document.createElement('h2'); h.textContent = `Saved as ${name}`
  const p = document.createElement('p'); p.textContent = 'If no file arrived, this page is not allowed to download. Copy the text instead.'
  const row = document.createElement('div'); row.className = 'tags'
  const copy = document.createElement('button'); copy.className = 'btn'; copy.textContent = 'Copy the text'
  copy.onclick = () => { navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied' }, () => { copy.textContent = 'Copying is blocked too' }) }
  const done = document.createElement('button'); done.className = 'btn main'; done.textContent = 'Done'; done.onclick = () => dialog.close()
  row.append(copy, done); dialog.append(h, p, row); dialog.onclose = () => dialog.remove()
  document.body.append(dialog); dialog.showModal()
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client'
export const saveEnvironment = (env: Environment) => saveText(`${slug(env.name)}.json`, JSON.stringify(env, null, 1))
export const saveScene = (env: Environment) => saveText(`${slug(env.name)}-scene.json`, JSON.stringify(sceneOf(env)))
