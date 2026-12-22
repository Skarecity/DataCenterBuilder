/** Invented client. A written summary from the client's own infrastructure manager. */
export const bank = {
  id: 'bank',
  title: 'Fennimarch Bank',
  blurb: 'A bank on IBM Z with DS8000 storage and virtual tape at two sites, and an x86 estate beside it. Pasted as an email from their infrastructure manager.',
  text: `From: Infrastructure manager, Fennimarch Bank
Subject: RE: Overview of our environment before Thursday

Hello,

As promised, here is the short version. Please treat it as a starting point.

Primary data center (Aldergate)
* 1 x IBM z16 (3931-A01), 14 CPs active, 4 TB memory. z/OS 2.5
* LPARs: PRDA and PRDB run production in a Parallel Sysplex, TSTA is test
* Core banking runs on PRDA and PRDB with CICS and Db2
* DS8950F storage, 380 TB usable, about 71% used
* TS7770 virtual tape
* Two SAN256B-7 directors for FICON, 32Gb
* 12 x HPE ProLiant DL380 Gen11 running VMware vSphere 8, around 260 virtual machines, on a Pure Storage FlashArray//X with 200 TB usable
* Core network is a pair of Arista 7050X3, Palo Alto PA-5400 firewalls

Recovery data center (Brackmoor), 62 km away
* 1 x IBM z15 (8561-T01), 4 CPs
* DS8950F storage, 380 TB usable
* TS7770 virtual tape, the two TS7770s replicate to each other as a grid
* 6 x HPE ProLiant DL380 Gen11 running VMware vSphere 8
* Pure Storage FlashArray//X, 200 TB usable
* Two SAN256B-7 directors for FICON there as well

How the copies work
* Metro Mirror between the two DS8950F arrays for everything on the mainframe, managed by GDPS. Failover is automatic
* Safeguarded Copy on the Aldergate DS8950F, every 3 hours, kept 5 days
* The x86 side replicates with Pure ActiveCluster? I need to check that with the server team
* Rubrik backs up the VMs every night and keeps them 60 days
* Two diverse dark fiber routes with DWDM between Aldergate and Brackmoor
* We test disaster recovery every six months. The last test was in September 2026 and took 3 hours

What the regulator asks of us: core banking back within 2 hours, with no lost transactions.

We are considering moving to z17 in 2028. Nothing decided.

Kind regards,

Sent from my phone
`,
}
