import type { Line } from './types'
import { openQuote, splitRow } from './text'

export interface Row { line: Line; get(...names: string[]): string; cells: string[] }
export interface Table { cols: string[]; rows: Row[]; end: number }

const norm = (s: string) => s.replace(/^\uFEFF/, '').trim().toLowerCase()

export function makeRow(cols: string[], line: Line, cells: string[]): Row {
  const at = new Map(cols.map((c, i) => [norm(c), i]).reverse() as [string, number][])
  return { line, cells, get: (...names) => { for (const n of names) { const i = at.get(norm(n)); const v = i === undefined ? '' : cells[i] ?? ''; if (v) return v } return '' } }
}

/** A storage or console listing: a heading line, then one line per object, split by one character or lined up with spaces. */
export function listing(lines: Line[], i: number, fix?: (cells: string[], cols: string[]) => string[]): Table {
  const head = lines[i]!.text
  const delim = [':', ',', '\t', '|', ';'].find((d) => head.split(d).length > 3)
  const cols = delim ? splitRow(head, delim) : head.trim().split(/\s+/)
  const starts = delim ? [] : [...head.matchAll(/\S+/g)].map((m) => m.index)
  const rows: Row[] = []
  let j = i + 1
  for (; j < lines.length; j++) {
    const text = lines[j]!.text
    if (!text.trim() || (rows.length > 0 && text.trim() === head.trim())) break
    let cells: string[]
    if (delim) {
      cells = splitRow(text, delim)
      if (cells.length < Math.min(4, cols.length)) break
      if (fix && cells.length !== cols.length) cells = fix(cells, cols)
    } else {
      if (!/^\s*[0-9A-F]+\s/i.test(text)) break
      const linedUp = starts.every((s) => s === 0 || s > text.length || /\s/.test(text[s - 1] ?? ' '))
      cells = linedUp && text.length > (starts[3] ?? 0) ? starts.map((s, k) => text.slice(s, starts[k + 1]).trim()) : text.trim().split(/\s+/)
    }
    rows.push(makeRow(cols, lines[j]!, cells))
  }
  return { cols, rows, end: j }
}

/** Reads a CSV from its heading, allowing quoted cells that contain line breaks. Stops at a blank line or a line with no delimiter. */
export function csv(lines: Line[], i: number, delim: string, blankOk = false): Table {
  const cols = splitRow(lines[i]!.text.replace(/^\uFEFF/, ''), delim), rows: Row[] = []
  let j = i + 1
  while (j < lines.length) {
    const first = lines[j]!
    let text = first.text
    if (!text.trim()) { if (blankOk && lines[j + 1]?.text.includes(delim) && splitRow(lines[j + 1]!.text, delim).length >= cols.length - 1) { j++; continue } break }
    let k = j
    while (openQuote(text) && k + 1 < lines.length && k - j < 60) text += `\n${lines[++k]!.text}`
    if (openQuote(text)) { text = first.text; k = j } // a stray quote, not a cell that runs on
    const cells = splitRow(text, delim)
    if (cells.length < 2 || (cells.length < cols.length / 2 && cells.filter(Boolean).length < 2)) break
    rows.push(makeRow(cols, first, cells))
    j = k + 1
  }
  return { cols, rows, end: j }
}

/** `name=PROD1,lpar_id=1,"modes=a,b"` as a map. */
export function pairs(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const cell of splitRow(text.trim(), ',')) { const at = cell.indexOf('='); if (at > 0) out.set(cell.slice(0, at).trim(), cell.slice(at + 1).trim()) }
  return out
}
