/** Invented client. Call notes with two RVTools tabs copied out of Excel under them. */
export const freight = {
  id: 'freight',
  title: 'Drumlin Oake Freight',
  blurb: 'A haulage firm on VMware, Dell and Pure Storage, with one IBM i server that sends every invoice and that nobody wants to talk about, pasted as call notes and two RVTools tabs.',
  text: `Drumlin Oake Freight - notes from the call, exports from their VMware team below

- Two sites. Cairn Road is production. Tannery Lane is the recovery site, 28 km away
- Production storage is a Pure Storage FlashArray//X70, 180 TB usable, 64% full
- Tannery Lane has a Dell PowerStore 1200T, 90 TB usable
- VMware Site Recovery Manager with vSphere Replication to Tannery Lane, RPO 15 minutes. Last DR test was in May 2026, for the VMware side only
- Veeam backs up every VM each night to a Dell Data Domain at Cairn Road, kept 30 days
- Two Cisco Nexus 93180YC-FX3 switches at Cairn Road. Storage is on 25Gb iSCSI, no fibre channel anywhere
- 10Gb dark fiber between Cairn Road and Tannery Lane
- Fortinet FortiGate 600F at the edge
- UPS and generator at Cairn Road

Other
- When I asked what the grey box in the corner was, it went quiet. It is an IBM Power S814 running IBM i 7.2. It does rating and invoicing for every shipment
- Internal disks, one LTO-6 tape drive. It has about 900 GB of data on it. Somebody changes the tape on Fridays
- The person who looked after it retired in 2023. It is not in the DR plan
- They have not tested a restore of that server
- They said they are looking at moving it to the cloud "at some point"

RVTools, vHost tab
Host	Datacenter	Cluster	CPU Model	# CPU	# Cores	# Memory	# VMs	ESX Version	Vendor	Model	Service tag
oake-esx01.drumlin.example	Cairn Road	PROD-CL01	Intel(R) Xeon(R) Gold 6430	2	64	1048576	7	VMware ESXi 8.0.3 build-24022510	Dell Inc.	PowerEdge R760	DRMX001
oake-esx02.drumlin.example	Cairn Road	PROD-CL01	Intel(R) Xeon(R) Gold 6430	2	64	1048576	6	VMware ESXi 8.0.3 build-24022510	Dell Inc.	PowerEdge R760	DRMX002
oake-esx03.drumlin.example	Cairn Road	PROD-CL01	Intel(R) Xeon(R) Gold 6430	2	64	1048576	6	VMware ESXi 8.0.3 build-24022510	Dell Inc.	PowerEdge R760	DRMX003
oake-esx11.drumlin.example	Tannery Lane	DR-CL01	Intel(R) Xeon(R) Silver 4410Y	2	24	524288	2	VMware ESXi 8.0.3 build-24022510	Dell Inc.	PowerEdge R660	DRMX011
oake-esx12.drumlin.example	Tannery Lane	DR-CL01	Intel(R) Xeon(R) Silver 4410Y	2	24	524288	1	VMware ESXi 8.0.3 build-24022510	Dell Inc.	PowerEdge R660	DRMX012

RVTools, vInfo tab
VM	Powerstate	Template	CPUs	Memory	Total disk capacity MiB	Annotation	Datacenter	Cluster	Host	Path	OS according to the configuration file
oake-dc01	poweredOn	False	2	8192	102400	Domain controller	Cairn Road	PROD-CL01	oake-esx01.drumlin.example	[PURE-DS01] oake-dc01/oake-dc01.vmx	Microsoft Windows Server 2022 (64-bit)
oake-dc02	poweredOn	False	2	8192	102400	Domain controller	Cairn Road	PROD-CL01	oake-esx02.drumlin.example	[PURE-DS01] oake-dc02/oake-dc02.vmx	Microsoft Windows Server 2022 (64-bit)
tms-app01	poweredOn	False	8	32768	204800	Transport management, application server	Cairn Road	PROD-CL01	oake-esx01.drumlin.example	[PURE-DS01] tms-app01/tms-app01.vmx	Microsoft Windows Server 2022 (64-bit)
tms-app02	poweredOn	False	8	32768	204800	Transport management, application server	Cairn Road	PROD-CL01	oake-esx02.drumlin.example	[PURE-DS01] tms-app02/tms-app02.vmx	Microsoft Windows Server 2022 (64-bit)
tms-sql01	poweredOn	False	16	196608	6291456	Transport management, SQL Server 2019	Cairn Road	PROD-CL01	oake-esx03.drumlin.example	[PURE-DS02] tms-sql01/tms-sql01.vmx	Microsoft Windows Server 2022 (64-bit)
wms-app01	poweredOn	False	8	32768	204800	Warehouse management	Cairn Road	PROD-CL01	oake-esx02.drumlin.example	[PURE-DS01] wms-app01/wms-app01.vmx	Microsoft Windows Server 2019 (64-bit)
wms-sql01	poweredOn	False	12	131072	3145728	Warehouse management, SQL Server 2019	Cairn Road	PROD-CL01	oake-esx01.drumlin.example	[PURE-DS02] wms-sql01/wms-sql01.vmx	Microsoft Windows Server 2019 (64-bit)
oake-file01	poweredOn	False	4	16384	8388608	File shares, depots	Cairn Road	PROD-CL01	oake-esx03.drumlin.example	[PURE-DS03] oake-file01/oake-file01.vmx	Microsoft Windows Server 2019 (64-bit)
edi-gw01	poweredOn	False	4	16384	204800	EDI gateway to carriers	Cairn Road	PROD-CL01	oake-esx01.drumlin.example	[PURE-DS01] edi-gw01/edi-gw01.vmx	Red Hat Enterprise Linux 8 (64-bit)
track-web01	poweredOn	False	4	16384	102400	Customer tracking site	Cairn Road	PROD-CL01	oake-esx02.drumlin.example	[PURE-DS01] track-web01/track-web01.vmx	Red Hat Enterprise Linux 9 (64-bit)
track-web02	poweredOn	False	4	16384	102400	Customer tracking site	Cairn Road	PROD-CL01	oake-esx03.drumlin.example	[PURE-DS01] track-web02/track-web02.vmx	Red Hat Enterprise Linux 9 (64-bit)
oake-vc01	poweredOn	False	4	21504	716800	vCenter	Cairn Road	PROD-CL01	oake-esx03.drumlin.example	[PURE-DS03] oake-vc01/oake-vc01.vmx	VMware Photon OS (64-bit)
oake-veeam01	poweredOn	False	8	32768	512000	Veeam server	Cairn Road	PROD-CL01	oake-esx01.drumlin.example	[PURE-DS03] oake-veeam01/oake-veeam01.vmx	Microsoft Windows Server 2022 (64-bit)
oake-print01	poweredOn	False	2	8192	102400	Label and print queues	Cairn Road	PROD-CL01	oake-esx02.drumlin.example	[PURE-DS03] oake-print01/oake-print01.vmx	Microsoft Windows Server 2016 (64-bit)
tms-test01	poweredOn	False	4	16384	512000	Transport management, test	Cairn Road	PROD-CL01	oake-esx03.drumlin.example	[PURE-DS03] tms-test01/tms-test01.vmx	Microsoft Windows Server 2022 (64-bit)
old-finance01	poweredOff	False	4	16384	512000	Kept for auditors until 2028	Cairn Road	PROD-CL01	oake-esx02.drumlin.example	[PURE-DS03] old-finance01/old-finance01.vmx	Microsoft Windows Server 2016 (64-bit)
tann-dc01	poweredOn	False	2	8192	102400	Domain controller	Tannery Lane	DR-CL01	oake-esx11.drumlin.example	[PSTORE-DS01] tann-dc01/tann-dc01.vmx	Microsoft Windows Server 2022 (64-bit)
tann-vc01	poweredOn	False	4	21504	716800	vCenter	Tannery Lane	DR-CL01	oake-esx12.drumlin.example	[PSTORE-DS01] tann-vc01/tann-vc01.vmx	VMware Photon OS (64-bit)
`,
}
