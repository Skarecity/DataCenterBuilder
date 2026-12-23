import type { DSite } from '../types'

/** The words that say a place follows, the shape of a place name, and the capitalised words that are never one. */

export type Role = DSite['role']
/** The words in any letter case, inside patterns where the place name must keep its capitals. */
export const anyCase = (src: string) => src.replace(/\\.|[a-z]/gi, (c) => (c.length > 1 ? c : `[${c.toLowerCase()}${c.toUpperCase()}]`))
export const ROLE_WORD = anyCase(String.raw`production|prod|primary|main|disaster recovery|dr|ha|secondary|second|standby|recovery|failover|backup|third|tertiary|branch|remote|other|head ?office|headquarters|hq|local|campus`)
export const NOUN = anyCase(String.raw`data ?cent(?:er|re)s?|data ?rooms?|computer rooms?|server rooms?|machine rooms?|dcs?|sites?|colos?|co-?location(?: (?:site|facility|cage))?|facilit(?:y|ies)|locations?|campus|buildings?|warehouse|plant|office|cage|suite|rooms?`)
export const CAPS = String.raw`(?:(?:St|Ft|Mt)\.|[A-Z][\w'&]*(?:\.[\w'&]+)*)(?:-[A-Z]\w+)*(?:\s+(?:[A-Z][\w'&]*(?:-[A-Z]\w+)*|of(?=\s[A-Z])|\d{1,2}(?=\b(?!\s*-?\s*(?:x|k(?:m|ilomet)\w*|mi(?:n|le)?s?|min(?:ute)?s?|hours?|hrs?|h|days?|weeks?|months?|years?|TB|GB|Gb|G|MW|kW|cores?|racks?|people|users?|staff|of|percent|away|LPARs?|partitions?|servers?|hosts?|VMs?)\b|\s*%))))*`
export const NOT_PLACE = new Set(`each every either any such own the a an we they it our their this that there these those single sole just only another is are has have had runs one two three four five both all no none not and or but with for from to in on at by of as if so yes i he she
power storage server servers network san lan wan lpar lpars vios hmc ibm dell hpe cisco vmware dr ha prod production primary secondary main test dev development backup backups replication recovery plan plans site sites data center centre
datacenter dc hq tape disk array flash cloud os aix linux windows ibmi rpo rto ups it erp current environment infrastructure today everything nothing nightly weekly daily monday tuesday wednesday thursday friday saturday sunday january
february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec q1 q2 q3 q4 old new nobody someone mpls vpn fc eth iscsi nfs partition partitions vm vms system systems box boxes
workload workloads application applications database role owner notes note summary overview compute security tests testing failover standby second disaster virtual physical rack racks room same only still about roughly global metro mirror sync async parallel sysplex hyperswap active passive powerha`.split(/\s+/))

export const roleOf = (w: string): Role | undefined => {
  const t = w.toLowerCase()
  if (/\b(?:dr|disaster|secondary|second|standby|recovery|failover)\b/.test(t)) return 'dr'
  if (/\bbackup\b/.test(t)) return 'backup'
  if (/\bha\b/.test(t)) return 'ha'
  if (/\b(?:branch|remote|third|tertiary)\b/.test(t)) return 'branch'
  if (/\b(?:production|prod|live|primary|main|head ?office|headquarters|hq)\b/.test(t)) return 'production'
  return undefined
}

export const STATES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY AB BC MB NB NS ON QC SK'.split(' '))
/** Where copies go that is not a place: media, services, tools, firms that collect tapes, and departments that are sent a report. */
export const NOT_A_SITE = /^(?:(?:the )?(?:disks?|tapes?|lto|rdx|usb|nas|cifs|smb|nfs|vaults?|object|blob|glacier|wasabi|backblaze|datto|dropbox|box|google|gcp|aws|azure|microsoft|amazon|oracle|sharepoint|onedrive|teams|excel|outlook|github|gitlab|splunk|always|availability|iron mountain|recall|finance|operations|ops|accounting|accounts|legal|audit\w*|marketing|sales|management|engineering|support|payroll|compliance|corporate|personnel|purchasing|procurement|shipping|quality|research)\b|(?:data ?domain|active directory))/i
