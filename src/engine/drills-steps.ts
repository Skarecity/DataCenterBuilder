import type { Partition } from '@/model/environment'
import type { RecoveryStep } from './drills-types'
import type { Range } from './flows-types'

/** Typical times for the human and machine work around a recovery. Ranges, because every shop differs. */

const step = (title: string, min: number, max: number, detail?: string): RecoveryStep => ({ title, minutes: { min, max }, basis: 'typical', ...(detail ? { detail } : {}) })

const boot = (part: Partition): Range => (part.osId === 'ibm-i' ? { min: 10, max: 40 } : part.osId === 'ibm-aix' ? { min: 5, max: 20 } : part.osId === 'ibm-zos' ? { min: 10, max: 40 } : { min: 2, max: 10 })

export const STEPS = {
  pause: (to: string) => step('Paths move across', 0.1, 1, `Servers find the volumes on ${to}. Programs wait, but do not stop.`),
  reconnect: (to: string) => step('Connections move across', 0.1, 2, `Applications reconnect to the database on ${to}.`),
  notice: () => step('Software notices the failure', 0.5, 2, 'It waits a moment to be sure, so that a hiccup does not cause a restart.'),
  restart: (part: Partition, on: string) => { const b = boot(part); return step(`${part.name} starts on ${on}`, b.min, b.max, 'The operating system starts as it would after a power cut.') },
  takeOver: (on: string) => step(`${on} takes over`, 2, 15, 'The cluster moves the disks, the address and the application to the standby server.'),
  appStart: () => step('The application comes up', 2, 15, 'The database replays its log first, so nothing that was confirmed is missing.'),
  decide: (automated: boolean) => (automated ? step('Someone confirms the switch', 5, 30) : step('People gather and decide', 30, 120, 'Going over to a copy is a decision, because going back takes work.')),
  activate: (what: string, automated: boolean) => (automated ? step(`${what} is brought into use`, 2, 10) : step(`${what} is brought into use`, 10, 45, 'Replication is stopped and the volumes are opened for writing and mapped to the server.')),
  switchRole: (to: string, automated: boolean) => (automated ? step(`${to} becomes production`, 5, 20) : step(`${to} becomes production`, 15, 60, 'The last changes received are applied, then the copy is opened for users.')),
  check: () => step('Staff check the application', 15, 60, 'Someone who knows the business confirms that the data makes sense.'),
  redirect: (site: string, automated: boolean) => (automated ? step(`Users are sent to ${site}`, 5, 15) : step(`Users are sent to ${site}`, 15, 90, 'Addresses, name lookup and firewall rules have to point to the new place.')),
  media: (km: number | undefined, to: string) => (km ? step(`Cartridges travel to ${to}`, 30 + (km / 90) * 60, 240 + (km / 50) * 60, 'Includes finding them and signing them out.') : step(`Cartridges travel to ${to}`, 60, 1440, 'The distance is not recorded.')),
  prepare: (on: string) => step(`${on} is made ready`, 120, 480, 'Partition, operating system, licence keys and network settings.'),
  findCopy: () => step('The right copy is found', 15, 60, 'It has to be older than the mistake, and as new as possible.'),
  investigate: () => step('Attack is contained and traced', 480, 4320, 'Until you know when the attacker got in, you do not know which copy is clean.'),
  rebuild: () => step('Servers are rebuilt clean', 120, 1440, 'Restoring onto a server the attacker still controls starts the whole thing again.'),
  snapBack: () => step('Volumes go back in time', 5, 30, 'The data never left the array, so its size hardly matters.'),
  testRestored: () => step('Restored data is checked', 30, 180, 'The database opens, and staff find out what has to be entered again.'),
  startAgain: (what: string) => step(`${what} is started again`, 10, 60, 'If it will not start, it has to be rebuilt from its own backup, which takes longer.'),
  firstTime: (sum: number) => step('First-time problems are solved', 0, sum / 2, 'Added because this recovery is not known to have been tested. It is an allowance of up to half the time again, not a measurement.'),
}

export const total = (steps: RecoveryStep[]): Range => ({ min: steps.reduce((n, s) => n + s.minutes.min, 0), max: steps.reduce((n, s) => n + s.minutes.max, 0) })
