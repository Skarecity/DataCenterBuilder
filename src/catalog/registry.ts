/**
 * Ids that code and research both rely on. Research agents fill these in; they may add products,
 * but they may not rename anything here.
 */

/** What an environment can or cannot do. Findings and options speak in these. */
export const CAPABILITIES = {
  // resilience
  'redundant-power': 'Survives loss of one power feed',
  'redundant-fabric': 'Survives loss of one SAN fabric',
  'redundant-io-server': 'Survives loss of one Virtual I/O Server',
  'local-ha': 'Restarts or fails over workloads to another server in the same site',
  'live-mobility': 'Moves running workloads between servers with no outage',
  'active-active-storage': 'Storage stays online when one whole array is lost',
  'active-active-database': 'Two live copies of the database, either can serve',
  'sync-replication': 'Zero data loss copy at a second location',
  'async-replication': 'Near-current copy at a distant location',
  'logical-replication': 'Database-level copy, readable while replicating',
  'dr-orchestration': 'Recovery at the second site is automated and testable',
  'cloud-dr': 'Recovery site is in a cloud',
  // data protection
  'point-in-time-copy': 'Near-instant local copies',
  'immutable-copy': 'Copies that an administrator or attacker cannot alter or delete',
  'offline-copy': 'A copy with no network path to it',
  'offsite-backup': 'Backups held away from production',
  'clean-room-recovery': 'An isolated place to test and restore from a copy',
  'ransomware-detection': 'Notices abnormal writes as they happen',
  'encryption-at-rest': 'Data on media is encrypted',
  'encryption-in-flight': 'Data between systems is encrypted',
  'encryption-in-memory': 'Memory contents are encrypted by hardware',
  'quantum-safe': 'Uses algorithms designed to resist quantum attack',
  'mfa': 'Multi-factor sign-in for administrators',
  // operations
  'automation': 'Repeatable configuration and patching as code',
  'infrastructure-as-code': 'Environments are declared, versioned and rebuilt from code',
  'observability': 'End-to-end tracing and alerting',
  'resource-optimisation': 'Continuous right-sizing of resources',
  'capacity-on-demand': 'Turn on capacity when needed, off when not',
  'shared-capacity-pool': 'Processor capacity shared across servers',
  'concurrent-maintenance': 'Firmware and parts serviced without an outage',
  'compliance-automation': 'Continuous checks against a security baseline',
  // platform
  'containers': 'Runs containerized applications',
  'ai-inference': 'Runs AI inference beside the data',
  'inline-compression': 'Compresses data in hardware with no performance cost',
  'storage-virtualisation': 'Manages other arrays behind one interface',
  'automated-tiering': 'Moves data to the right media by itself',
  'air-gap': 'Physically or logically isolated copy',
} as const
export type CapabilityId = keyof typeof CAPABILITIES

/** Hard numbers the engine reads. */
export const LIMIT_IDS = {
  'sync-rtt-max-ms-hyperswap': 'Maximum round-trip time between sites for HyperSwap or policy-based high availability',
  'sync-rtt-max-ms-metro-mirror': 'Maximum supported round-trip time for Metro Mirror',
  'async-rtt-max-ms-global-mirror': 'Maximum round-trip time for Global Mirror or asynchronous policy-based replication',
  'sync-practical-km': 'Distance beyond which synchronous replication usually hurts write response time',
  'fibre-latency-us-per-km-oneway': 'Light in fiber, one way, per kilometer',
  'fc-32g-om4-m': '32G Fibre Channel over OM4 multimode',
  'fc-64g-om4-m': '64G Fibre Channel over OM4 multimode',
  'fc-16g-om4-m': '16G Fibre Channel over OM4 multimode',
  'fc-lw-10km': 'Longwave single-mode optics reach',
  'db2-mirror-max-m': 'Maximum distance between Db2 Mirror for i nodes',
  'san-isl-hops-max': 'Practical maximum inter-switch hops in a fabric',
  'rack-depth-mm': 'Depth of a standard IBM 42U rack',
  'rack-static-load-kg': 'Maximum loaded weight of a standard IBM 42U rack',
  'rack-air-cooled-kw': 'Heat load beyond which plain air cooling usually needs help',
  'ashrae-inlet-min-c': 'Recommended minimum inlet temperature',
  'ashrae-inlet-max-c': 'Recommended maximum inlet temperature',
  'latency-flash-hit-us': 'Read served from array cache',
  'latency-flash-miss-us': 'Read served from flash modules',
  'latency-san-hop-us': 'One Fibre Channel switch hop',
  'latency-vios-us': 'Overhead added by a Virtual I/O Server on the storage path',
  'latency-memory-ns': 'Processor read from main memory',
  'latency-l3-ns': 'Processor read from L3 cache',
  'latency-lan-hop-us': 'One data center Ethernet switch hop',
  'lto9-native-mbs': 'LTO-9 native transfer rate',
  'lto10-native-mbs': 'LTO-10 native transfer rate',
} as const
export type LimitId = keyof typeof LIMIT_IDS

export interface Scope {
  id: string
  title: string
  products: string[]
  concepts: string[]
  limits?: LimitId[]
  formats?: string[]
  focus: string
}

export const SCOPES: Scope[] = [
  {
    id: 'power11',
    title: 'IBM Power11 servers',
    products: ['ibm-power-e1180', 'ibm-power-e1150', 'ibm-power-s1124', 'ibm-power-s1122', 'ibm-power-l1124', 'ibm-power-l1122', 'ibm-power-s1112'],
    concepts: ['power-processor-anatomy', 'smt-threads', 'spare-cores', 'power-cyber-vault', 'concurrent-maintenance-power'],
    limits: ['latency-memory-ns', 'latency-l3-ns'],
    focus: 'Processor modules (sockets, cores, GHz), DDIMM memory maximum and slots, internal NVMe bays, PCIe slot count by generation, OpenCAPI/PowerAXON, power supplies, fans, eBMC or FSP, rack units, millimeters, kilograms, watts. Confirm whether an entry S1112 or any 2026 addition exists; omit if it does not. Which OS levels each supports.',
  },
  {
    id: 'power10',
    title: 'IBM Power10 servers',
    products: ['ibm-power-e1080', 'ibm-power-e1050', 'ibm-power-s1024', 'ibm-power-s1022', 'ibm-power-s1022s', 'ibm-power-s1014', 'ibm-power-s1012', 'ibm-power-l1024', 'ibm-power-l1022'],
    concepts: ['memory-encryption', 'numa-affinity'],
    focus: 'Same depth as Power11. Lifecycle: withdrawal from marketing dates and announced end of service if any. The S1014 4-core and 8-core IBM i software tier position and its memory limits matter to clients.',
  },
  {
    id: 'power-installed-base',
    title: 'POWER9 and older installed base',
    products: ['ibm-power-e980', 'ibm-power-e950', 'ibm-power-s924', 'ibm-power-s922', 'ibm-power-s914', 'ibm-power-e880', 'ibm-power-e870', 'ibm-power-s824', 'ibm-power-s822', 'ibm-power-s814', 'ibm-power7-family'],
    concepts: ['hardware-lifecycle'],
    focus: 'These are what clients actually run today. End of service dates by machine type are the most important facts: search the IBM lifecycle pages and announcement letters for each. Last supported IBM i and AIX levels. What a client on this machine cannot do.',
  },
  {
    id: 'power-io-management',
    title: 'Power I/O, expansion, management and racks',
    products: ['ibm-hmc-7063-cr2', 'ibm-nvme-expansion-ned24', 'ibm-pcie4-expansion-enz0', 'ibm-sas-expansion-exp24sx', 'ibm-spyre-accelerator', 'ibm-rack-7965-s42', 'ibm-rack-7014-t42', 'ibm-fc-adapter-32g', 'ibm-fc-adapter-64g', 'ibm-eth-adapter-25g-100g'],
    concepts: ['hmc-role', 'pcie-lanes'],
    limits: ['rack-depth-mm', 'rack-static-load-kg'],
    focus: 'HMC models in support including virtual HMC, what stops working without one, I/O drawers and why they matter, adapter feature codes and port speeds, IBM racks (dimensions, weights, load) and PDUs.',
  },
  {
    id: 'ibm-z',
    title: 'IBM Z and LinuxONE',
    products: ['ibm-z17', 'ibm-z16', 'ibm-z15', 'ibm-z17-single-frame', 'ibm-z16-a02', 'ibm-linuxone-5', 'ibm-linuxone-4', 'ibm-zos', 'ibm-zvm', 'ibm-zvse-21cs'],
    concepts: ['parallel-sysplex', 'ficon-channel-subsystem', 'gdps', 'z-frames-and-drawers'],
    focus: 'Frames, processor drawers, I/O drawers, specialty engines (zIIP, IFL, ICF), Telum II, FICON Express, coupling links, power and weight per frame. Check whether single-frame or rack-mount z17 models exist. z/OS versions with support dates.',
  },
  {
    id: 'flashsystem-current',
    title: 'IBM FlashSystem current range and SVC',
    products: ['ibm-flashsystem-9600', 'ibm-flashsystem-7600', 'ibm-flashsystem-5600', 'ibm-flashsystem-9500', 'ibm-flashsystem-7300', 'ibm-flashsystem-5300', 'ibm-flashsystem-5045', 'ibm-flashsystem-5015', 'ibm-flashsystem-c200', 'ibm-svc-sv3', 'ibm-flashcore-module'],
    concepts: ['flashcore-module-anatomy', 'node-canister-anatomy', 'data-reduction'],
    limits: ['latency-flash-hit-us', 'latency-flash-miss-us'],
    focus: 'Every current model including any announced in 2026. Canisters, CPUs, cache, drive slots, FlashCore Module generations and sizes, host ports and speeds, effective capacity, power, weight, rack units, machine types. Published latency.',
  },
  {
    id: 'storage-installed-base',
    title: 'DS8000 and older IBM storage',
    products: ['ibm-ds8a50', 'ibm-ds8a10', 'ibm-ds8950f', 'ibm-ds8910f', 'ibm-ds8880', 'ibm-flashsystem-9200', 'ibm-flashsystem-7200', 'ibm-flashsystem-5200', 'ibm-flashsystem-5035', 'ibm-storwize-v7000', 'ibm-storwize-v5000', 'ibm-xiv-a9000', 'ibm-svc-sv2'],
    concepts: ['ds8000-internals'],
    focus: 'Machine types, end of service dates, last software level supported, what they cannot do that current models can. DS8A00 in real depth since IBM Z clients depend on it.',
  },
  {
    id: 'ibm-earlier-generations',
    title: 'Earlier IBM mainframe, DS8000 and tape generations',
    products: ['ibm-z14', 'ibm-z14-zr1', 'ibm-z13', 'ibm-ds8870', 'ibm-ts7760', 'ibm-ts3500', 'ibm-ts3310', 'ibm-ts3100-ts3200', 'ibm-ts7650-protectier'],
    concepts: [],
    focus: 'IBM machines clients still run after IBM stopped selling them. How to recognize one, when support ends or ended, the last z/OS, z/VM or tape drive generation that works on it, floor space, weight and power for the 3D room, and what comes next.',
  },
  {
    id: 'storage-virtualize-functions',
    title: 'Storage Virtualize software functions',
    products: ['ibm-storage-virtualize', 'ibm-storage-insights'],
    concepts: ['flashcopy', 'safeguarded-copy', 'policy-based-replication', 'policy-based-ha', 'hyperswap', 'metro-global-mirror', 'easy-tier', 'flashsystem-grid', 'inline-corruption-detection', 'write-path-cache-mirroring', 'distributed-raid'],
    limits: ['sync-rtt-max-ms-hyperswap', 'sync-rtt-max-ms-metro-mirror', 'async-rtt-max-ms-global-mirror'],
    focus: 'Mechanisms, step by step, in the right order with real limits (snapshot counts, RTT, required code levels, license needs, which models). Say which functions are being replaced or were removed in recent code levels.',
  },
  {
    id: 'tape-backup-resilience',
    title: 'Tape, backup and cyber resilience',
    products: ['ibm-ts4500', 'ibm-ts4300', 'ibm-ts2900', 'ibm-diamondback', 'ibm-ts7770', 'ibm-ts7780', 'ibm-lto-9', 'ibm-lto-10', 'ibm-ts1170', 'ibm-storage-defender', 'ibm-storage-protect', 'ibm-storage-defender-sentinel', 'generic-vtl', 'veeam', 'cohesity', 'rubrik', 'dell-data-domain'],
    concepts: ['backup-321', 'tape-air-gap', 'virtual-tape', 'clean-room-recovery', 'ransomware-timeline', 'incremental-forever'],
    limits: ['lto9-native-mbs', 'lto10-native-mbs'],
    focus: 'Tape library geometry (frames, slots, drives, robotics). What Storage Defender actually contains and how its parts fit, what Sentinel detects. How IBM i and AIX each talk to tape and VTL.',
  },
  {
    id: 'san',
    title: 'Storage networking',
    products: ['ibm-san24n-6', 'ibm-san64b-7', 'ibm-san128b-7', 'ibm-san256b-7', 'ibm-san512b-7', 'ibm-san42b-r7', 'ibm-san24b-6', 'ibm-san32c-6', 'ibm-san48c-6', 'ibm-san64c-6', 'cisco-mds-9700', 'brocade-g630'],
    concepts: ['fc-fabric-login', 'zoning', 'dual-fabric', 'npiv', 'buffer-credits', 'multipathing', 'isl-trunking', 'fc-vs-ip-storage', 'fcip-extension'],
    limits: ['fc-16g-om4-m', 'fc-32g-om4-m', 'fc-64g-om4-m', 'fc-lw-10km', 'san-isl-hops-max', 'latency-san-hop-us'],
    focus: 'IBM b-type and c-type switches with port counts, speeds, rack units, weight, watts. Check for 2026 Gen 8 (128G) products and add them. Zoning best practice, NPIV with VIOS (two WWPNs per virtual adapter and why Live Partition Mobility needs both zoned).',
  },
  {
    id: 'lan-wan-security',
    title: 'LAN, WAN and network security',
    products: ['cisco-nexus-93180yc-fx3', 'cisco-nexus-9336c-fx2', 'cisco-catalyst-9500', 'arista-7050x3', 'juniper-qfx5120', 'cisco-asr-1001-hx', 'palo-alto-pa-5400', 'fortinet-fortigate-600f', 'f5-big-ip-r5000', 'ciena-waveserver', 'generic-wan-router'],
    concepts: ['spine-leaf', 'vlan-trunking', 'link-aggregation-mlag', 'dwdm', 'latency-vs-bandwidth', 'firewall-zones', 'dns-gslb-failover', 'jumbo-frames-mtu', 'out-of-band-management', 'zero-trust-segmentation'],
    limits: ['latency-lan-hop-us', 'fibre-latency-us-per-km-oneway', 'sync-practical-km'],
    focus: 'The networking principles have to be exactly right: layer 2 versus layer 3, how a packet moves, how a DR failover changes addressing, why bandwidth does not fix latency, how to size a replication link from change rate.',
  },
  {
    id: 'powervm',
    title: 'PowerVM virtualization',
    products: ['ibm-powervm', 'ibm-vios', 'ibm-powervc', 'ibm-hmc-software', 'ibm-power-enterprise-pools'],
    concepts: ['lpar', 'shared-processor-pools', 'vios-storage-path', 'dual-vios', 'sea-failover', 'sriov-vnic', 'live-partition-mobility', 'simplified-remote-restart', 'virtual-scsi-vs-npiv', 'capacity-on-demand'],
    limits: ['latency-vios-us'],
    focus: 'Entitlement, virtual processors, uncapped weight, folding. Exact I/O path through VIOS for NPIV and virtual SCSI. VIOS versions with support dates. Power Enterprise Pools 2.0 mechanics.',
  },
  {
    id: 'ibm-i',
    title: 'IBM i',
    products: ['ibm-i', 'ibm-powerha-i', 'ibm-db2-mirror', 'ibm-brms', 'ibm-i-merlin', 'ibm-i-migrate-while-active', 'precisely-assure-mimix', 'maxava-ha', 'rocket-icluster', 'ibm-icc-cloud-storage'],
    concepts: ['single-level-store', 'journaling', 'iasp', 'db2-mirror-how', 'ibm-i-logical-replication', 'ibm-i-geographic-mirroring', 'ibm-i-save-restore', 'ptf-groups', 'ibm-i-software-tiers', 'ibm-i-external-storage'],
    limits: ['db2-mirror-max-m'],
    focus: 'Versions 7.1 to 7.6 with support and extension dates, what each level unlocks and what it loses, and the hardware each needs. IBM i on FlashSystem (volumes, native attach versus VIOS, 4K sectors, number of LUNs). MFA in 7.6. Honest comparison of PowerHA versus logical replication.',
  },
  {
    id: 'aix-oracle',
    title: 'AIX, PowerHA and databases on AIX',
    products: ['ibm-aix', 'ibm-powerha-aix', 'ibm-vmrm-ha', 'ibm-vmrm-dr', 'ibm-powersc', 'oracle-database', 'ibm-db2', 'ibm-spectrum-scale-aix'],
    concepts: ['aix-technology-levels', 'live-kernel-update', 'powerha-cluster', 'glvm', 'vm-recovery-manager-how', 'oracle-data-guard', 'oracle-rac', 'mksysb-nim'],
    focus: 'AIX 7.1, 7.2, 7.3 technology levels with support dates, what 7.3 adds, hardware support by level. When restart-based HA is enough and when a cluster is worth it. Oracle licensing effect of core count described without prices.',
  },
  {
    id: 'linux-containers',
    title: 'Linux, containers and x86 virtualization',
    products: ['red-hat-enterprise-linux', 'suse-sles', 'ubuntu-server', 'red-hat-openshift', 'openshift-virtualization', 'ibm-fusion', 'ibm-fusion-hci', 'kubernetes', 'vmware-vsphere', 'microsoft-hyper-v', 'nutanix-ahv', 'windows-server', 'kvm-on-power'],
    concepts: ['containers-vs-vms', 'kubernetes-control-plane', 'persistent-storage-csi', 'openshift-on-power', 'operators-gitops', 'multi-arch-clusters', 'vsphere-ha-drs'],
    focus: 'Versions and support dates (RHEL 7 to 10, SLES 12 to 16, vSphere 7 to 9, Windows Server 2012 to 2025, OpenShift 4.x). Broadcom licensing change stated factually. What runs on ppc64le and s390x and what does not.',
  },
  {
    id: 'erp-workloads',
    title: 'Business applications',
    products: ['sap-hana', 'sap-s4hana', 'sap-ecc', 'sap-rise-powervs', 'jde-enterpriseone', 'jde-world', 'infor-lx', 'infor-m3', 'infor-xa', 'oracle-ebs', 'epic-ehr', 'meditech', 'core-banking-ibm-i', 'manhattan-wms', 'ibm-mq', 'websphere-application-server', 'custom-rpg-cobol'],
    concepts: ['sap-three-tier', 'hana-in-memory', 'hana-system-replication', 'jde-architecture', 'erp-batch-window', 'core-banking-day', 'three-tier-application'],
    focus: 'How each is actually laid out across servers, what it runs on, end of maintenance dates, what is supported on Power (HANA TDI, vPMEM), typical recovery expectations. JDE World versus EnterpriseOne, Tools release and platform support. State which claims vary by client.',
  },
  {
    id: 'cloud',
    title: 'Cloud and hybrid',
    products: ['ibm-power-virtual-server', 'ibm-power-virtual-server-private-cloud', 'ibm-cloud', 'ibm-cloud-object-storage', 'ibm-cloud-vpc', 'ibm-direct-link', 'ibm-transit-gateway', 'aws', 'azure', 'google-cloud', 'oracle-cloud', 'skytap-on-azure', 'aws-storage-gateway', 'ibm-storage-virtualize-public-cloud'],
    concepts: ['cloud-shared-responsibility', 'cloud-connectivity', 'powervs-anatomy', 'cloud-dr-for-power', 'egress-and-data-gravity', 'object-storage', 'landing-zone'],
    focus: 'Power Virtual Server hardware, storage tiers, OS levels, regions, networking (Power Edge Router, Direct Link, Transit Gateway), DR automation. How IBM i, AIX and SAP clients really use cloud. Latency honesty between app and database across a cloud link. Status of Skytap.',
  },
  {
    id: 'automation-observability-security',
    title: 'Automation, observability and security software',
    products: ['red-hat-ansible', 'hashicorp-terraform', 'hashicorp-vault', 'ibm-instana', 'ibm-turbonomic', 'ibm-concert', 'ibm-guardium', 'ibm-qradar', 'ibm-verify', 'ibm-guardium-quantum-safe', 'splunk', 'crowdstrike-falcon', 'servicenow'],
    concepts: ['ansible-how', 'terraform-how', 'ansible-vs-terraform', 'observability-signals', 'secrets-management', 'patch-pipeline', 'post-quantum-cryptography'],
    focus: 'Name the real Ansible collections (ibm.power_ibmi, ibm.power_aix, ibm.power_vios, ibm.power_hmc, ibm.storage_virtualize and others) and Terraform providers, with what each can do to IBM i, AIX, VIOS, HMC, FlashSystem and PowerVS. Include short correct examples in the concept steps. QRadar ownership status today.',
  },
  {
    id: 'facility',
    title: 'The building: power, cooling, racks, cabling',
    products: ['generic-rack-42u', 'generic-rack-pdu', 'generic-ups', 'generic-crac', 'generic-in-row-cooler', 'generic-rear-door-heat-exchanger', 'generic-generator', 'generic-ats', 'generic-cable-tray', 'generic-patch-panel', 'generic-kvm-console', 'generic-fire-suppression'],
    concepts: ['power-chain', 'n-plus-one-2n', 'hot-cold-aisle', 'heat-to-cooling', 'uptime-tiers', 'structured-cabling', 'floor-loading', 'pue', 'a-b-power-to-the-rack'],
    limits: ['ashrae-inlet-min-c', 'ashrae-inlet-max-c', 'rack-air-cooled-kw'],
    focus: 'How a data center building works from utility feed to server inlet. Real dimensions for the 3D models (racks, PDUs, CRAC units, UPS cabinets, tiles, trays). Uptime Institute tiers stated correctly.',
  },
  {
    id: 'other-compute',
    title: 'Non-IBM servers and converged systems',
    products: ['dell-poweredge-r760', 'dell-poweredge-r660', 'dell-poweredge-r7625', 'hpe-proliant-dl380-gen11', 'hpe-proliant-dl360-gen11', 'hpe-superdome-flex', 'cisco-ucs-c240-m7', 'cisco-ucs-x9508', 'lenovo-sr650-v3', 'lenovo-sr950', 'nutanix-nx', 'dell-vxrail', 'oracle-exadata', 'nvidia-dgx-h200'],
    concepts: ['x86-vs-power', 'hyperconverged', 'gpu-servers'],
    focus: 'Same schema depth as IBM servers, including current generation successors in 2026. Be fair: strengths and limits the vendors and independent sources would recognize. x86-vs-power must be honest about where x86 is the better answer.',
  },
  {
    id: 'x86-installed-base',
    title: 'Older x86 servers and blades still in use',
    products: ['dell-poweredge-r740', 'dell-poweredge-r640', 'dell-poweredge-r750', 'dell-poweredge-r650', 'dell-poweredge-r730', 'dell-poweredge-mx7000', 'hpe-proliant-dl380-gen10', 'hpe-proliant-dl360-gen10', 'hpe-proliant-dl380-gen10-plus', 'hpe-proliant-dl380-gen9', 'hpe-synergy-12000', 'hpe-bladesystem-c7000', 'lenovo-sr650', 'lenovo-sr650-v2', 'cisco-ucs-5108', 'cisco-ucs-c240-m5', 'cisco-ucs-c220-m5', 'cisco-hyperflex'],
    concepts: [],
    focus: 'What clients own today rather than what vendors sell. End of sale, end of support and which operating system and hypervisor levels each can still run (VMware ESXi 7, 8 and 9 and Windows Server 2025 support decide most refresh talks). Processor generation, slots, drives, dimensions, weight and power. Short product notes are fine; dates and compatibility matter most.',
  },
  {
    id: 'network-installed-base',
    title: 'Common network and firewall equipment still in use',
    products: ['cisco-catalyst-9300', 'cisco-catalyst-3850', 'cisco-catalyst-2960x', 'cisco-catalyst-6500', 'cisco-nexus-5600', 'cisco-nexus-7000', 'cisco-isr-4000', 'cisco-asa-5500-x', 'cisco-firepower-2100', 'cisco-meraki-mx', 'fortinet-fortigate-100f', 'fortinet-fortigate-200f', 'palo-alto-pa-3200', 'hpe-aruba-cx-8325', 'dell-powerswitch-s4100'],
    concepts: [],
    focus: 'The switches, routers and firewalls found in mid-size client rooms. Port counts and speeds, single points of failure (one supervisor, one supply), end of sale and end of support, successor. Dimensions for the 3D models. Short product notes are fine; dates and ports matter most.',
  },
  {
    id: 'databases-mainframe-software',
    title: 'Databases and mainframe software',
    products: ['microsoft-sql-server', 'postgresql', 'mysql', 'mariadb', 'mongodb', 'ibm-db2-zos', 'ibm-cics', 'ibm-ims', 'ibm-gdps'],
    concepts: [],
    focus: 'What clients name when they list what they run. Current and older versions with end of support dates, which operating systems and processors each runs on (Power, Z, x86), how each stays available (Always On, streaming replication, data sharing, GDPS variants with their distances and recovery figures), how each is backed up, and what decides its recovery time.',
  },
  {
    id: 'everyday-software',
    title: 'Everyday software around the main systems',
    products: ['vmware-site-recovery-manager', 'zerto', 'commvault', 'veritas-netbackup', 'rocky-linux', 'oracle-linux', 'microsoft-active-directory', 'microsoft-exchange-server', 'windows-file-server', 'jack-henry-symitar', 'infor-infinium', 'epicor-kinetic'],
    concepts: [],
    focus: 'Software that appears in almost every inventory beside the IBM systems. Who owns and sells it now, current names after acquisitions, versions with end of support dates, what it protects or runs on (IBM i, AIX, Linux on Power, VMware, Hyper-V), immutable copies, and what else has to be running before it is any use in a recovery (Active Directory above all).',
  },
  {
    id: 'other-storage',
    title: 'Non-IBM storage',
    products: ['pure-flasharray-x', 'pure-flasharray-c', 'pure-flashblade-s', 'dell-powerstore', 'dell-powermax', 'dell-unity-xt', 'dell-powerscale', 'netapp-aff-a', 'netapp-fas', 'hpe-alletra-mp', 'hpe-primera', 'hitachi-vsp-one', 'hitachi-vsp-5000'],
    concepts: ['array-architectures', 'nas-vs-san-vs-object'],
    focus: 'Rack units, controllers, media, ports, latency claims, replication and immutable snapshot features with their product names (SafeMode, SnapLock, and so on), IBM i support status for each since that decides feasibility.',
  },
  {
    id: 'other-vendors-common',
    title: 'Common non-IBM hardware, software and cloud services',
    products: ['hpe-storeonce', 'hpe-msa-2060', 'hpe-proliant-dl560-gen10', 'hpe-proliant-dl580-gen10', 'lenovo-sr630', 'lenovo-sr850', 'lenovo-sr860', 'cisco-nexus-9300', 'dell-poweredge-r840', 'dell-poweredge-r940', 'dell-powervault-me5', 'dell-powervault-me4', 'dell-sc-series', 'synology-rackstation', 'exagrid', 'oracle-peoplesoft', 'sap-bw4hana', 'oracle-health-millennium', 'intersystems-iris', 'intersystems-cache', 'citrix-virtual-apps-desktops', 'vmware-nsx', 'vmware-vsan', 'proxmox-ve', 'azure-backup', 'azure-site-recovery', 'wasabi'],
    concepts: [],
    focus: 'Products of other makers that turn up constantly in client notes. Enough to recognize them, draw them and say something true: size, weight, power, ports, capacity limits, what they run on, versions with end of support dates. Strengths as plain as limits, no selling.',
  },
  {
    id: 'file-object-ai',
    title: 'File, object and AI data platforms',
    products: ['ibm-storage-scale', 'ibm-storage-scale-system-6000', 'ibm-storage-scale-system-3500', 'ibm-storage-ceph', 'ibm-storage-ceph-ready-nodes', 'ibm-cos-on-prem', 'ibm-watsonx', 'ibm-watsonx-data', 'ibm-cloud-pak-for-data'],
    concepts: ['parallel-file-system', 'erasure-coding', 'rag-content-aware-storage', 'inference-near-data'],
    focus: 'What each is for, how data is laid out across nodes, when a client with Power and FlashSystem would add one, how Spyre and MMA inference fit.',
  },
  {
    id: 'resilience-principles',
    title: 'High availability, disaster recovery and regulation',
    products: [],
    concepts: ['rpo-rto', 'sync-vs-async', 'replication-bandwidth-sizing', 'consistency-groups', 'quorum-split-brain', 'ha-vs-dr-vs-backup', 'dr-runbook-test', 'blast-radius', 'regulation-map', 'cost-of-downtime', 'three-site-topology'],
    focus: 'Definitions people get wrong, the arithmetic, and what regulators actually require (DORA, NIS2, HIPAA, PCI DSS 4, FFIEC, NYDFS) with dates. Where published downtime figures come from and how weak they are.',
  },
  {
    id: 'import-formats',
    title: 'What client inventories look like',
    products: [],
    concepts: [],
    formats: ['hmc-lssyscfg-sys', 'hmc-lssyscfg-lpar', 'hmc-lshwres-proc', 'sv-lssystem', 'sv-lsnodecanister', 'sv-lsmdiskgrp', 'sv-lsvdisk', 'sv-lsrcrelationship', 'sv-lspartnership', 'ibmi-dspptf-wrkhdwrsc', 'ibmi-dspsyssts', 'aix-prtconf', 'aix-oslevel', 'rvtools-vinfo', 'rvtools-vhost', 'brocade-switchshow', 'brocade-zoneshow', 'cisco-show-inventory', 'csv-asset-inventory', 'seller-notes'],
    focus: 'Exact command, real header names and delimiters, a realistic sample of 5 to 25 lines with invented names. The importer is built against these samples, so the format must be exactly what the tool prints.',
  },
]

export const PRODUCT_IDS = SCOPES.flatMap((s) => s.products)
export const CONCEPT_IDS = SCOPES.flatMap((s) => s.concepts)
