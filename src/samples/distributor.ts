/** Invented client. Meeting notes typed during a first visit. */
export const distributor = {
  id: 'distributor',
  title: 'Quillhaven Wholesale',
  blurb: 'A mid-size distributor running JD Edwards on IBM i, with an ageing array, tape as the only backup, and a second site that is not ready, pasted as meeting notes.',
  text: `Quillhaven Wholesale - discovery meeting, notes
Industry: wholesale distribution, about 420 people, 3 warehouses
Attendees: IT director, IBM i admin, network lead

Production - Columbus
- One Power S914 (9009-41A), 6 cores active of 8, 256GB memory, firmware FW930
- Three LPARs on it:
    PRODI - IBM i 7.3 TR9, JD Edwards EnterpriseOne 9.2 database and batch, 3 cores, 160GB
    DEVI - IBM i 7.3, development, 1 core, 48GB
    VIOS1 - virtual I/O server, only the one
- PRODI is attached with NPIV and has 14TB, DEVI has 5TB
- Storage is a Storwize V5030, 40TB usable, 83% full. Out of IBM maintenance next spring
- Two SAN24B-5 switches, 16Gb FC
- HMC 7063-CR1
- 2x Dell PowerEdge R660 ESXi hosts for the JDE web and logic servers. Windows Server 2019. 32 cores and 512GB each
- The JDE web and logic servers take about 2TB each
- LAN core is a pair of Cisco Catalyst 9500
- FortiGate 600F firewall to the internet
- There is a UPS but no generator

Backup
- TS4300 tape library with 2 LTO-7 drives. BRMS does a full save every night, kept 30 days
- Veeam writes the VMs to the same tape library every night
- Tapes go off site every Friday with a courier
- Nobody has done a full restore test. Never tested

Second site - Dayton warehouse, 115 km away
- There is an old Power S814 (8286-41A) sitting there, 4 cores, 128GB, IBM i 7.3 loaded but nobody has touched it in a year
- One PowerEdge R660 with VMware out there for the warehouse scanners, 16 cores, 128GB
- Nothing replicates to Dayton. They would have to drive the tapes over
- 1Gb MPLS between Columbus and Dayton

What they told us
- If JD Edwards is down, the warehouses stop shipping within an hour. Can be down 4 hours at most, can lose 15 minutes of data
- Thinking about FlashSystem 5300 to replace the V5030, no budget approved yet
- Looked at PowerVS last year, too expensive at the time
- Used to have MIMIX, dropped it in 2021 to save money
- Cyber insurance renewal is in March and they are asking about immutable backups. They do not have any today
`,
}
