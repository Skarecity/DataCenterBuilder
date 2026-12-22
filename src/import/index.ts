import type { Catalog } from '@/catalog/load'
import { Draft } from './draft'
import { emit } from './emit'
import { finish } from './finish'
import { importJson } from './json'
import { readHeadings, readNotes } from './notes'
import { questions } from './questions'
import { NOTES, segment } from './segment'
import { quote, toLines } from './text'
import type { ImportResult } from './types'

export { importJson }
export { aiPrompt } from './prompt'
export type { ImportResult } from './types'

/** Reads whatever a client handed over. Pure: the same text always gives the same picture, and nothing leaves the browser. */
export function importText(text: string, catalog: Catalog): ImportResult {
  if (/"devices"\s*:\s*\[/.test(text) && /"sites"\s*:\s*\[/.test(text)) return importJson(text, catalog) // an assistant's answer, with or without words around it
  const lines = toLines(text), d = new Draft(catalog), { blocks, notes } = segment(lines)
  const { pieces, siteAt } = readHeadings(d, notes)
  for (const b of blocks) b.format.parse(b.lines, d, { cmd: b.cmd, site: siteAt(b.lines[0]!.n) })
  readNotes(d, pieces, notes)
  const main = finish(d), made = emit(d)

  const format: ImportResult['format'] = blocks.map((b) => ({ id: b.format.id, title: b.format.title, lines: [b.lines[0]!.n, b.lines.at(-1)!.n] }))
  const inBlock = new Set(blocks.flatMap((b) => b.lines.map((l) => l.n)))
  let run: [number, number] | undefined
  for (const l of notes) {
    if (!l.text.trim() || inBlock.has(l.n)) continue
    if (run && !format.some((f) => f.lines[0] > run![1] && f.lines[0] < l.n)) run[1] = l.n
    else { run = [l.n, l.n]; format.push({ ...NOTES, lines: run }) }
  }
  format.sort((a, b) => a.lines[0] - b.lines[0])

  const missed = new Map<number, string>()
  for (const u of d.unread) missed.set(u.line, missed.has(u.line) ? `${missed.get(u.line)} ${u.text}` : u.text)
  return { ...made, format, unread: [...missed].map(([line, t]) => ({ line, text: quote(t, 400) })).sort((a, b) => a.line - b.line), questions: questions(d, main) }
}
