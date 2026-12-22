/** Lines that are clearly about people and mail, not equipment. They are dropped without a word; everything else is reported. */

const EQUIPMENT = /\b(?:servers?|storage|san|lan|switch|router|firewall|tape|backups?|dr|lpars?|partitions?|ups|power|disk|array|cloud|cluster|vmware|replicat\w+|database|cores?|[TG]B|hmc|vios)\b|\d\s*(?:[TG]B?|gigs?|cores?|%)(?!\w)/i
const LINES: RegExp[] = [
  /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|team|all|folks)\b[^.:]{0,40}[,!.:-]?$/i,
  /^(?:thanks|thank you|many thanks|thx|cheers|best|kind regards|best regards|warm regards|regards|sincerely|yours|talk soon|speak soon|see you|take care|have a (?:good|great|nice))\b[^:]{0,60}$/i,
  /^(?:from|to|cc|bcc|subject|sent|date|reply-to|importance|attachments?|when|where|attendees|present|participants|on the call|call with|met with|author|prepared by|written by|dial[- ]?in|meeting id|passcode)\s*:/i,
  /^(?:sent from my|get outlook|this (?:e-?mail|message)|confidential\w*|the information (?:in|contained)|if you (?:have received|are not the)|please consider the environment|disclaimer|begin forwarded|-+ ?(?:original|forwarded) message|external email|caution:|click here|unsubscribe|on .{6,60} wrote:)/i,
  /^(?:(?:tel|phone|mobile|cell|office|direct|fax|email|e-mail|web|www|t|m|o|e|p|d)\s*[:.|]?\s*)?(?:\+?[\d(][\d\s().-]{7,}\d(?:\s*(?:x|ext\.?)\s*\d+)?|[\w.+-]+@[\w-]+\.[\w.]+|(?:https?:\/\/|www\.)\S+)(?:\s*[|,/\u2022-]\s*(?:.*))?$/i,
  /^(?:as promised|as (?:discussed|agreed)|here (?:is|are)|here's|please (?:treat|find|see|let|note that this)|let me know|attached|hope (?:this|you)|nothing (?:is )?decided|feel free|happy to|looking forward|i (?:need|have) to (?:check|ask|confirm)|i(?:'ll| will) (?:check|ask|confirm|send|get back)|sorry|any questions|sent by)\b/i,
  /^(?:page \d+(?: of \d+)?|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|(?:mon|tues|wednes|thurs|fri|satur|sun)day,? .{0,30}\d{4}|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{1,2},? \d{4})$/i,
]
/** Openers of chatty lines. They are dropped only when nothing in the line is about equipment. */
const CHAT = /^(?:as |here|please|let me|attached|hope|nothing|feel|happy|looking|i |i'll|sorry|any |sent by)/i
const TITLE = /\b(?:account (?:executive|manager|rep\w*)|sales|director|manager|president|vp|vice president|cio|cto|cfo|ciso|head of|consultant|architect|engineer|specialist|coordinator|assistant|owner|partner|officer|administrator)\b/i

export function isNoise(line: string, afterSignOff: boolean): boolean {
  const t = line.trim().replace(/^[-*\u2022>\s]+/, '')
  if (!/[\p{L}\p{N}]/u.test(t) || /^(?:my |some |quick |rough |raw )?notes?\s*:?$/i.test(t)) return true
  if (LINES.some((re) => re.test(t))) return !CHAT.test(t) || !EQUIPMENT.test(t)
  if (!afterSignOff || EQUIPMENT.test(t)) return false
  // name, job title, company and address under a sign-off
  return t.length < 70 && !/[.!?]$/.test(t) && (TITLE.test(t) || /^[\p{Lu}][\p{L}'.-]+(?:\s+[\p{Lu}][\p{L}'.-]*){0,3}$/u.test(t) || /^\d+\s+[\w\s.,#-]+$/.test(t) || /\|/.test(t) || /,\s*[A-Z]{2}\s*\d{5}/.test(t))
}
export const isSignOff = (line: string) => /^(?:thanks|thank you|many thanks|cheers|best|kind regards|best regards|warm regards|regards|sincerely|yours|--\s*$)/i.test(line.trim())
