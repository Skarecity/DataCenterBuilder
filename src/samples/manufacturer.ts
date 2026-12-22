/** Invented client. A spreadsheet export and a page of notes. */
export const manufacturer = {
  id: 'manufacturer',
  title: 'Torvane Castings',
  blurb: 'A manufacturer on SAP HANA and Power10 with OpenShift, recovery in IBM Power Virtual Server, and good habits, pasted as a spreadsheet asset list and notes.',
  text: `Torvane Castings - asset register export, Data Center Leipzig
Asset Tag,Hostname,Category,Manufacturer,Model,Machine Type,Serial Number,Location,Rack,U Position,Cores,Memory (GB),Usable TB,Used TB,OS / Firmware,Role,Notes
TC-0001,TOR-S1024-1,Server,IBM,Power S1024,9105-42A,78TVA01,Leipzig,A01,10,48,4096,,,FW1060,Production,"40 cores active"
TC-0002,TOR-S1024-2,Server,IBM,Power S1024,9105-42A,78TVA02,Leipzig,A02,10,48,4096,,,FW1060,Production,"40 cores active"
TC-0003,TOR-FS9500,Storage,IBM,FlashSystem 9500,4983-AH8,78TVS01,Leipzig,A03,8,,,300,168,8.7.0.3,Production,Safeguarded Copy every 4 hours kept 14 days
TC-0004,TOR-SANA,SAN switch,IBM,SAN64B-7,8960-P64,10TVB01,Leipzig,A03,40,,,,,FOS 9.2.1,Fabric A,
TC-0005,TOR-SANB,SAN switch,IBM,SAN64B-7,8960-P64,10TVB02,Leipzig,A04,40,,,,,FOS 9.2.1,Fabric B,
TC-0006,TOR-HMC1,Management,IBM,HMC 7063-CR2,7063-CR2,78TVH01,Leipzig,A01,40,,,,,V10R3,,
TC-0007,TOR-LANA,Network,Cisco,Nexus 93180YC-FX3,,FDTV0001,Leipzig,A05,42,,,,,10.3,LAN core,
TC-0008,TOR-LANB,Network,Cisco,Nexus 93180YC-FX3,,FDTV0002,Leipzig,A05,41,,,,,10.3,LAN core,
TC-0009,TOR-FW1,Firewall,Palo Alto,PA-5400,,PATV0001,Leipzig,A05,38,,,,,,Edge firewall,
TC-0010,TOR-TS4300,Tape,IBM,TS4300,3555-L3A,78TVT01,Leipzig,A06,1,,,,,,Backup,"LTO-9, 3 drives"

Partitions
Partition,Server,OS,Cores,Memory (GB),Purpose,Application
torvio1a,TOR-S1024-1,VIOS 4.1,2,16,infrastructure,
torvio1b,TOR-S1024-1,VIOS 4.1,2,16,infrastructure,
torvio2a,TOR-S1024-2,VIOS 4.1,2,16,infrastructure,
torvio2b,TOR-S1024-2,VIOS 4.1,2,16,infrastructure,
torhana1,TOR-S1024-1,SLES 15 SP5,20,2048,production,SAP HANA
torhana2,TOR-S1024-2,SLES 15 SP5,20,2048,ha,SAP HANA
tors4app1,TOR-S1024-1,SLES 15 SP5,6,256,production,SAP S/4HANA
tors4app2,TOR-S1024-2,SLES 15 SP5,6,256,production,SAP S/4HANA
torocp1,TOR-S1024-1,Red Hat Enterprise Linux 9.4,4,128,production,OpenShift
torocp2,TOR-S1024-2,Red Hat Enterprise Linux 9.4,4,128,production,OpenShift
torocp3,TOR-S1024-2,Red Hat Enterprise Linux 9.4,4,128,production,OpenShift

Notes
- HANA system replication from torhana1 to torhana2, synchronous, with automatic takeover
- DR is in IBM Power Virtual Server, Frankfurt region. HANA system replication async to PowerVS, about 5 minutes behind
- Storage Defender and Storage Protect handle backups. Nightly to the TS4300, kept 35 days, tapes go off site every week
- Backup copies also go to IBM Cloud Object Storage every night, immutable for 30 days
- torhana1 and torhana2 hold about 1.6 TB of data each, tors4app1 and tors4app2 about 0.5 TB each
- DR test twice a year, last one in October 2026, passed in 95 minutes
- Targets are RPO 15 minutes and RTO 4 hours for SAP
- Ansible builds the LPARs and Terraform builds the PowerVS side
- Instana watches the applications
- The site has dual power feeds, a UPS and a generator
- 10Gb Direct Link to IBM Cloud
`,
}
