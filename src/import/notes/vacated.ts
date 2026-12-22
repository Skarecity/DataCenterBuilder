import { CAPS, NOUN } from './place-words'

/** Places the client no longer uses. A site that is closed must not come back as one because its name is mentioned. */

/** "closed in 2022, ignore." right under a heading. */
export const SHUT = /^\W*(?:(?:this|that)\s+(?:one|site|room)\s+)?(?:(?:was|is|has|been|now|all|already|long)\s+)*(?:closed|shut(?: down)?|empty|vacated|sold|gone|emptied|wound down|no longer (?:used|in use|there|ours)|nothing (?:left|there|here)|moved out|we left)\b/i
const NAME = String.raw`(${CAPS})(?:'s)?(?:,?\s+[A-Z]{2}\b)?(?:\s+(?:${NOUN}))?`
const CLOSED = new RegExp(String.raw`\b${NAME}\s+(?:(?:is|was|were|has been|have been|got|now|since|been|all|already|both)\s+)+(?:closed|shut(?: down)?|empty|vacated|sold(?: off)?|emptied|wound down|given up|no longer (?:used|in use|ours))\b(?!\s+(?:on|at|for|over)\s+(?:the\s+)?(?:weekends?|nights?|holidays?|sundays?|christmas))`, 'g')
const LEFT = new RegExp(String.raw`\b(?:[Mm]oved|[Mm]igrated|[Pp]ulled|[Cc]ame|[Gg]ot|[Rr]elocated|[Cc]losed|[Vv]acated|[Ll]eft|[Ee]mptied|[Ss]hut)\s+(?:(?:down|everything|production|prod|DR|it all|all of it|the servers?|the equipment|the gear|the systems?|the kit|the data ?cent(?:er|re))\s+)?(?:(?:out of|away from|from)\s+)?(?:(?:the|our|their|an?)\s+)?(?:(?:old|former|previous|original)\s+)?${NAME}`, 'g')

export function leftBehind(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(CLOSED)) out.push(m[1]!)
  for (const m of text.matchAll(LEFT)) if (/\b(?:out of|away from|from|closed|vacated|left|emptied|shut)\b/i.test(m[0])) out.push(m[1]!)
  return out.map((x) => x.replace(/^(?:The|Our|Their|Old|Former)\s+/, ''))
}
