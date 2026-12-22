/** Invented client. HMC and FlashSystem command output with a short covering note. */
export const hospital = {
  id: 'hospital',
  title: 'Marrowgate Regional Hospital',
  blurb: 'A hospital on AIX and Oracle with two sites and storage mirroring, but no copy an attacker could not delete. Pasted as HMC and FlashSystem command output with a short note.',
  text: `Marrowgate Regional Hospital
Industry: healthcare

Sent by their AIX team. Main data center is the Hill campus. DR is the Quayside data center, 28 km away, dark fiber between the two sites.

hscroot@mrg-hmc1:~> lssyscfg -r sys -F name,type_model,serial_num,state
HILL-E950-1,9040-MR9,78MRG10,Operating
HILL-S924-1,9009-42A,78MRG20,Operating
QUAY-E950-1,9040-MR9,78MRG30,Operating

hscroot@mrg-hmc1:~> lssyscfg -r lpar -m HILL-E950-1 -F name,lpar_id,lpar_env,state,os_version
hillvio1,1,vioserver,Running,VIOS 3.1.4.10
hillvio2,2,vioserver,Running,VIOS 3.1.4.10
hildb01,3,aixlinux,Running,AIX 7.2 7200-05-06-2320
hildb02,4,aixlinux,Running,AIX 7.2 7200-05-06-2320
hilapp01,5,aixlinux,Running,AIX 7.2 7200-05-04-2220

hscroot@mrg-hmc1:~> lshwres -r proc -m HILL-E950-1 --level lpar -F lpar_name,curr_proc_mode,curr_proc_units,curr_procs,curr_sharing_mode
hillvio1,shared,1.0,2,uncap
hillvio2,shared,1.0,2,uncap
hildb01,shared,12.0,16,uncap
hildb02,shared,6.0,8,uncap
hilapp01,shared,4.0,8,uncap

hscroot@mrg-hmc1:~> lshwres -r mem -m HILL-E950-1 --level lpar -F lpar_name,curr_mem
hillvio1,16384
hillvio2,16384
hildb01,524288
hildb02,262144
hilapp01,131072

hscroot@mrg-hmc1:~> lssyscfg -r lpar -m HILL-S924-1 -F name,lpar_id,lpar_env,state,os_version
hiltest1,1,aixlinux,Running,AIX 7.2 7200-05-04-2220
hiltest2,2,aixlinux,Running,AIX 7.3 7300-01-02-2320

hscroot@mrg-hmc1:~> lssyscfg -r lpar -m QUAY-E950-1 -F name,lpar_id,lpar_env,state,os_version
quayvio1,1,vioserver,Running,VIOS 3.1.4.10
quayvio2,2,vioserver,Running,VIOS 3.1.4.10
quaydb01,3,aixlinux,Not Activated,Unknown
quayapp01,4,aixlinux,Not Activated,Unknown

IBM_FlashSystem:HILL-FS7200:superuser>lssystem
id 00000204A0A0C0E1
name HILL-FS7200
location local
total_mdisk_capacity 180.0TB
space_in_mdisk_grps 180.0TB
space_allocated_to_vdisks 121.40TB
total_free_space 58.6TB
total_used_capacity 118.20TB
code_level 8.5.0.9 (build 157.12.2305151300000)
product_name IBM FlashSystem 7200

IBM_FlashSystem:HILL-FS7200:superuser>lsvdisk -delim :
id:name:IO_group_id:IO_group_name:status:mdisk_grp_id:mdisk_grp_name:capacity:type:FC_id:FC_name:RC_id:RC_name:vdisk_UID:fc_map_count:copy_count
0:hildb01_data01:0:io_grp0:online:0:Pool0:24.00TB:striped:::0:rel_db01_d1:60050768128081FD70000000000000A0:0:1
1:hildb01_data02:0:io_grp0:online:0:Pool0:24.00TB:striped:::1:rel_db01_d2:60050768128081FD70000000000000A1:0:1
2:hildb01_redo01:0:io_grp0:online:0:Pool0:1.00TB:striped:::2:rel_db01_r1:60050768128081FD70000000000000A2:0:1
3:hildb02_data01:0:io_grp0:online:0:Pool0:16.00TB:striped:::3:rel_db02_d1:60050768128081FD70000000000000A3:0:1
4:hilapp01_bin01:0:io_grp0:online:0:Pool0:4.00TB:striped:::4:rel_app01_b1:60050768128081FD70000000000000A4:0:1
5:hiltest1_data01:0:io_grp0:online:0:Pool0:8.00TB:striped:::::60050768128081FD70000000000000A5:0:1

IBM_FlashSystem:HILL-FS7200:superuser>lspartnership -delim :
id:name:location:partnership:type:cluster_ip:event_log_sequence:link1:link2
00000204A0A0C0E1:HILL-FS7200:local::::::
00000204A0A0C0F2:QUAY-FS7200:remote:fully_configured:fc::::

IBM_FlashSystem:HILL-FS7200:superuser>lsrcrelationship -delim :
id:name:master_cluster_id:master_cluster_name:master_vdisk_id:master_vdisk_name:aux_cluster_id:aux_cluster_name:aux_vdisk_id:aux_vdisk_name:primary:consistency_group_id:consistency_group_name:state:bg_copy_priority:progress:copy_type:cycling_mode:freeze_time
0:rel_db01_d1:00000204A0A0C0E1:HILL-FS7200:0:hildb01_data01:00000204A0A0C0F2:QUAY-FS7200:0:hildb01_data01_q:master:0:cg_clinical:consistent_synchronized:50::metro:none:
1:rel_db01_d2:00000204A0A0C0E1:HILL-FS7200:1:hildb01_data02:00000204A0A0C0F2:QUAY-FS7200:1:hildb01_data02_q:master:0:cg_clinical:consistent_synchronized:50::metro:none:
2:rel_db01_r1:00000204A0A0C0E1:HILL-FS7200:2:hildb01_redo01:00000204A0A0C0F2:QUAY-FS7200:2:hildb01_redo01_q:master:0:cg_clinical:consistent_synchronized:50::metro:none:
3:rel_db02_d1:00000204A0A0C0E1:HILL-FS7200:3:hildb02_data01:00000204A0A0C0F2:QUAY-FS7200:3:hildb02_data01_q:master:0:cg_clinical:consistent_synchronized:50::metro:none:
4:rel_app01_b1:00000204A0A0C0E1:HILL-FS7200:4:hilapp01_bin01:00000204A0A0C0F2:QUAY-FS7200:4:hilapp01_bin01_q:master:0:cg_clinical:consistent_synchronized:50::metro:none:

Notes from the call:
- hildb01 runs Oracle Database 19c for the clinical records system. hildb02 is Oracle for lab and pharmacy. hilapp01 is WebSphere
- Two SAN64B-7 switches at Hill, two SAN64B-6 at Quayside. 32Gb FC
- Failover to Quayside is manual, there is a runbook. Last DR test was March 2025, took 9 hours
- They need clinical records back within 2 hours and cannot lose any data
- Storage Protect backs up to a TS4500 tape library at Hill every night, kept 90 days. Tapes stay in the library
- No Safeguarded Copy, no immutable copies of any kind. Security team raised it after an attack on another hospital
- Both sites have a UPS and a generator
`,
}
