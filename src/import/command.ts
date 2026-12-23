/** Prompts and command lines. They are not data, but they say which machine the data came from. */
export interface Command { name: string; line: string; n: number; host?: string; on?: string; fields?: string[]; delim: string; header: boolean; level?: string }

const KNOWN = /^(?:svcinfo\s+|svctask\s+)?(lssyscfg|lshwres|lslic|lshmc|lsconfig|lssystem|lscluster|lsnodecanister|lsnode|lsenclosure|lsmdiskgrp|lsmdisk|lsvdisk|lsdrive|lshost|lsrcrelationship|lsrcconsistgrp|lspartnership|lsvolumegroup\w*|switchshow|zoneshow|cfgshow|chassisshow|fabricshow|version|show\s+\w+|prtconf|oslevel|ioslevel|hostname|lparstat|uname|lspv|lsvg|lsdev|dspptf|wrkhdwrsc|dspsyssts|wrksyssts|wrkptfgrp|dspsoftrsc)\b(?!\s*[,;|\t])/i // "Hostname,Model,Serial" is the heading of a table
const PROMPTS = [
  /^\s*[\w.-]+@([\w.-]+):[^\s>#$]*\s*[>#$]\s*(.*)$/, // hscroot@hmc1:~> , root@ora1:/#
  /^\s*(?:IBM_[\w ]+|\w+):([\w.-]+):[\w.-]+\s*[>#]\s*(.*)$/, // IBM_FlashSystem:NAME:superuser>
  /^\s*([\w.-]+):(?:FID\d+:)?(?:admin|root|user)\s*>\s*(.*)$/, // SAN_A:admin>
  /^\s*([\w.-]+):[/~][^\s>#$]*\s*[>#$]\s*(.*)$/, // ora1:/ #
  /^\s*([A-Za-z][\w.-]*)[>#]\s*(.*)$/, // CORE-SW1#
  /^\s*()[$#]\s+(.*)$/,
]

export function readCommand(text: string, n: number): Command | null {
  let host: string | undefined, rest = text.trim()
  for (const re of PROMPTS) { const m = re.exec(text); if (m) { host = m[1] || undefined; rest = m[2]!.trim(); break } }
  const known = KNOWN.exec(rest.replace(/^hostname\s*;\s*/, ''))
  if (!known && !(host && (!rest || /^[a-z]\w*(?:\s|$)/i.test(rest)))) return null
  if (known && !host && /[.!?]$|\b(?:the|is|and|shows?|output|from)\b/i.test(rest.slice(known[0].length))) return null // "prtconf output from ora1"
  if (!known && host && !/[@:]/.test(text)) return null // "C# developer"
  const fields = /\s-F\s+"?([\w,:;.|]+)"?/.exec(rest)?.[1], delim = /\s-delim\s+(\S)/.exec(rest)?.[1]
  const split = fields?.match(/[^\w]/)?.[0]
  return {
    name: (known?.[1] ?? '').toLowerCase().replace(/\s+/g, ' '), line: rest, n, host, on: /\s-m\s+"?([\w.*-]+)"?/.exec(rest)?.[1], fields: fields && split ? fields.split(split) : fields ? [fields] : undefined,
    delim: delim ?? split ?? ',', header: /--header/.test(rest), level: /\s--level\s+(\w+)/.exec(rest)?.[1],
  }
}
